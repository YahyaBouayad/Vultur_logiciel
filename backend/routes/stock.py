from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session
from typing import List, Optional
import datetime
from database import get_db
from models.produit import Produit
from models.stock_mouvement import StockMouvement, MOTIFS_STOCK
from models.utilisateur import Utilisateur
from schemas.stock import MouvementCreate, MouvementOut, EtatStockOut
from security import get_current_user
from utils.calculs import arrondi
from utils.fuseau import date_locale_du_jour, fin_jour_utc_naif

router = APIRouter(prefix="/stock", tags=["Stock"])

# Seuil d'alerte « stock faible » : même valeur que SEUIL dans frontend/src/pages/Produits.jsx
SEUIL_ALERTE_STOCK = 5
SANS_TYPE = "Sans type"


def _motif_valide(motif: Optional[str]) -> Optional[str]:
    """Normalise le motif (chaîne vide → None) et le valide contre MOTIFS_STOCK (400 sinon)."""
    if motif is None or motif == "":
        return None
    if motif not in MOTIFS_STOCK:
        raise HTTPException(status_code=400, detail=f"Motif invalide. Valeurs acceptées : {MOTIFS_STOCK}")
    return motif


@router.get("/mouvements", response_model=List[MouvementOut])
def get_mouvements(db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    return db.query(StockMouvement).order_by(StockMouvement.date.desc()).all()


@router.get("/mouvements/{produit_id}", response_model=List[MouvementOut])
def get_mouvements_produit(produit_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    return (
        db.query(StockMouvement)
        .filter(StockMouvement.produit_id == produit_id)
        .order_by(StockMouvement.date.desc())
        .all()
    )


@router.get("/etat", response_model=EtatStockOut)
def etat_stock(
    date: Optional[datetime.date] = Query(None, description="Stock reconstitué à la fin de ce jour (YYYY-MM-DD)"),
    type_produit: Optional[str] = Query(None, description="Filtre sur le type (« Sans type » = produits sans type)"),
    exclure_zero: bool = Query(False),
    alertes_seulement: bool = Query(False),
    db: Session = Depends(get_db),
    _: Utilisateur = Depends(get_current_user),
):
    """État du stock valorisé (prix de vente et prix d'achat), actuel ou à une date passée.

    Stock à la fin du jour J = stock actuel − Σ entrées postérieures + Σ sorties postérieures.
    Le jour J s'entend en heure LOCALE de l'entreprise (APP_TIMEZONE, cf. utils/fuseau.py) :
    la fin du jour (J 23:59:59.999999 locale) est convertie en UTC naïf pour être comparée à
    stock_mouvements.date (UTC naïf). Sans `date`, J = date locale du jour.
    Toute variation du champ stock passe par un mouvement (création avec stock initial,
    correction depuis la fiche produit, inventaire...), ce qui rend la reconstitution exacte."""
    genere_le = datetime.datetime.utcnow()  # UTC naïf (affiché en heure locale par le frontend)
    jour = date or date_locale_du_jour()

    q = db.query(Produit)
    if type_produit:
        q = q.filter(Produit.type_produit.is_(None) if type_produit == SANS_TYPE else Produit.type_produit == type_produit)
    produits = q.all()

    # Mouvements postérieurs à la fin du jour demandé, agrégés par produit et par sens
    entrees_apres: dict[int, float] = {}
    sorties_apres: dict[int, float] = {}
    if date is not None:
        fin_jour = fin_jour_utc_naif(jour)
        rows = (
            db.query(StockMouvement.produit_id, StockMouvement.type, func.sum(StockMouvement.quantite))
            .filter(StockMouvement.date > fin_jour)
            .group_by(StockMouvement.produit_id, StockMouvement.type)
            .all()
        )
        for produit_id, sens, total in rows:
            cible = entrees_apres if sens == "entrée" else sorties_apres
            cible[produit_id] = cible.get(produit_id, 0.0) + float(total or 0)

    lignes = []
    for p in produits:
        stock = float(p.stock or 0) - entrees_apres.get(p.id, 0.0) + sorties_apres.get(p.id, 0.0)
        stock = round(stock, 3)
        if exclure_zero and abs(stock) < 0.0005:
            continue
        if alertes_seulement and (p.alerte_ignoree or stock > SEUIL_ALERTE_STOCK):
            continue
        prix_vente = float(p.prix or 0)
        prix_achat = float(p.prix_achat) if p.prix_achat is not None else None
        lignes.append({
            "produit_id": p.id,
            "reference": p.reference,
            "nom": p.nom,
            "type_produit": p.type_produit,
            "unite": p.unite or "unité",
            "stock": stock,
            "prix_vente": prix_vente,
            "prix_achat": prix_achat,
            "valeur_vente": arrondi(stock * prix_vente),
            "valeur_achat": arrondi(stock * prix_achat) if prix_achat is not None else None,
        })

    # Tri : type (produits sans type en dernier) puis nom
    lignes.sort(key=lambda l: (l["type_produit"] is None, (l["type_produit"] or "").lower(), l["nom"].lower()))

    def _cumuler(acc: dict, l: dict) -> None:
        acc["nb_produits"] += 1
        qpu = acc["quantites_par_unite"]
        qpu[l["unite"]] = round(qpu.get(l["unite"], 0.0) + l["stock"], 3)
        acc["valeur_vente"] = arrondi(acc["valeur_vente"] + l["valeur_vente"])
        if l["valeur_achat"] is not None:
            acc["valeur_achat"] = arrondi(acc["valeur_achat"] + l["valeur_achat"])

    groupes: dict[str, dict] = {}
    totaux = {"nb_produits": 0, "quantites_par_unite": {}, "valeur_vente": 0.0, "valeur_achat": 0.0,
              "nb_sans_prix_achat": 0}
    for l in lignes:
        cle = l["type_produit"] or SANS_TYPE
        g = groupes.setdefault(cle, {"type_produit": cle, "nb_produits": 0, "quantites_par_unite": {},
                                     "valeur_vente": 0.0, "valeur_achat": 0.0})
        _cumuler(g, l)
        _cumuler(totaux, l)
        if l["prix_achat"] is None:
            totaux["nb_sans_prix_achat"] += 1

    return {
        "date": jour,
        "genere_le": genere_le.replace(microsecond=0),
        "lignes": lignes,
        "par_type": list(groupes.values()),  # ordre d'insertion = ordre de tri des lignes
        "totaux": totaux,
    }


@router.post("/entree", response_model=MouvementOut, status_code=201)
def entree_stock(data: MouvementCreate, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    motif = _motif_valide(data.motif)
    # Verrou de ligne : évite qu'une mise à jour concurrente du stock soit perdue
    produit = db.query(Produit).filter(Produit.id == data.produit_id).with_for_update().first()
    if not produit:
        raise HTTPException(status_code=404, detail="Produit introuvable")
    if data.quantite <= 0:
        raise HTTPException(status_code=400, detail="La quantité doit être positive")

    produit.stock = float(produit.stock) + data.quantite

    mouvement = StockMouvement(
        produit_id=data.produit_id,
        type="entrée",
        quantite=data.quantite,
        bon_livraison_id=data.bon_livraison_id,
        notes=data.notes,
        motif=motif,
    )
    db.add(mouvement)
    db.commit()
    db.refresh(mouvement)
    return mouvement


@router.post("/sortie", response_model=MouvementOut, status_code=201)
def sortie_stock(data: MouvementCreate, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    motif = _motif_valide(data.motif)
    # Verrou de ligne : évite que deux sorties simultanées passent le contrôle de stock
    produit = db.query(Produit).filter(Produit.id == data.produit_id).with_for_update().first()
    if not produit:
        raise HTTPException(status_code=404, detail="Produit introuvable")
    if data.quantite <= 0:
        raise HTTPException(status_code=400, detail="La quantité doit être positive")
    if float(produit.stock) < data.quantite:
        raise HTTPException(status_code=400, detail=f"Stock insuffisant (disponible : {float(produit.stock)})")

    produit.stock = float(produit.stock) - data.quantite

    mouvement = StockMouvement(
        produit_id=data.produit_id,
        type="sortie",
        quantite=data.quantite,
        bon_livraison_id=data.bon_livraison_id,
        notes=data.notes,
        motif=motif,
    )
    db.add(mouvement)
    db.commit()
    db.refresh(mouvement)
    return mouvement
