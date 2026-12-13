"""Inventaires physiques : création (photo du stock théorique), comptage avec sauvegarde
partielle, validation (application des écarts en mouvements de stock), annulation.

Règles :
- un produit ne peut figurer que dans un seul inventaire « en_cours » à la fois ;
- le stock théorique d'une ligne est figé à la création, puis RELU (stock courant du produit)
  chaque fois que sa quantité comptée est saisie ou modifiée, avec horodatage `date_comptage` :
  l'écart (compté − théorique) mesure donc la différence AU MOMENT DU COMPTAGE ;
- à la validation, cet écart est appliqué en DELTA au stock actuel : nouveau stock = compté +
  mouvements postérieurs au comptage (livraisons, réceptions...). Les mouvements antérieurs
  au comptage sont déjà inclus dans le théorique relu : pas de double comptage ;
- en comptage aveugle, le stock théorique et les écarts ne sont pas renvoyés tant que
  l'inventaire est en cours.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, selectinload
from typing import List, Optional
import datetime
import re
from database import get_db
from models.inventaire import Inventaire, LigneInventaire, PERIMETRES_INVENTAIRE
from models.parametre import Parametre
from models.produit import Produit
from models.stock_mouvement import StockMouvement, MOTIFS_STOCK
from models.utilisateur import Utilisateur
from schemas.inventaire import (
    InventaireCreate, InventaireDetail, InventaireOut, LigneInventaireUpdate, ValidationInventaire,
)
from security import get_current_user
from utils.calculs import arrondi

router = APIRouter(prefix="/inventaires", tags=["Inventaires"])

_RE_NUMERO = re.compile(r"^INV-\d{4}-(\d+)$")
SANS_TYPE = "Sans type"
EPSILON = 0.0005  # tolérance sur les quantités (3 décimales)


# ── Numérotation ────────────────────────────────────────────────────────────

def _generer_numero(db: Session) -> str:
    """Numéro INV-{année}-{NNN} tiré d'un compteur verrouillé (parametres.compteur_inventaire).

    Même logique que les avoirs : `annee_compteur_inventaire` mémorise l'année du compteur
    (remise à 1 au changement d'année), un numéro supprimé n'est jamais réattribué dans
    l'année, et le compteur ne descend jamais sous le plus grand numéro existant de l'année."""
    annee = datetime.date.today().year
    # populate_existing : si Parametre est déjà en session, ses valeurs sont relues sous le verrou
    p = db.query(Parametre).filter(Parametre.id == 1).with_for_update().populate_existing().first()
    if not p:
        p = Parametre(id=1, compteur_facture=1, compteur_avoir=1, compteur_inventaire=1)
        db.add(p)
        db.flush()

    if p.annee_compteur_inventaire != annee:
        p.compteur_inventaire = 1
        p.annee_compteur_inventaire = annee

    numeros_annee = db.query(Inventaire.numero).filter(Inventaire.numero.like(f"INV-{annee}-%")).all()
    max_annee = max((int(m.group(1)) for (n,) in numeros_annee if (m := _RE_NUMERO.match(n))), default=0)

    numero = max(p.compteur_inventaire or 1, max_annee + 1)
    p.compteur_inventaire = numero + 1
    db.flush()
    return f"INV-{annee}-{str(numero).zfill(3)}"


# ── Construction des réponses ───────────────────────────────────────────────

def _ecart(ligne: LigneInventaire) -> Optional[float]:
    """Écart compté − théorique (None si la ligne n'est pas comptée)."""
    if ligne.quantite_comptee is None:
        return None
    return round(float(ligne.quantite_comptee) - float(ligne.stock_theorique), 3)


def _a_un_ecart(ligne: LigneInventaire) -> bool:
    e = _ecart(ligne)
    return e is not None and abs(e) > EPSILON


def _masque(inv: Inventaire) -> bool:
    """Comptage aveugle en cours : stock théorique et écarts ne sont pas communiqués."""
    return bool(inv.comptage_aveugle) and inv.statut == "en_cours"


def _champs_liste(inv: Inventaire) -> dict:
    lignes = inv.lignes
    return {
        "id": inv.id,
        "numero": inv.numero,
        "statut": inv.statut,
        "perimetre": inv.perimetre,
        "type_produit": inv.type_produit,
        "date_creation": inv.date_creation,
        "date_validation": inv.date_validation,
        "comptage_aveugle": bool(inv.comptage_aveugle),
        "notes": inv.notes,
        "nb_lignes": len(lignes),
        "nb_comptees": sum(1 for l in lignes if l.quantite_comptee is not None),
        "nb_ecarts": None if _masque(inv) else sum(1 for l in lignes if _a_un_ecart(l)),
    }


def _build_out(inv: Inventaire) -> InventaireOut:
    return InventaireOut(**_champs_liste(inv))


def _build_detail(inv: Inventaire) -> InventaireDetail:
    masque = _masque(inv)
    en_cours = inv.statut == "en_cours"
    lignes_out = []
    gains_v = pertes_v = gains_a = pertes_a = 0.0
    for l in inv.lignes:
        p = l.produit
        prix_vente = float(l.prix_vente or 0)
        prix_achat = float(l.prix_achat) if l.prix_achat is not None else None
        ecart = _ecart(l)
        # Ligne pas encore comptée d'un inventaire en cours : le théorique affiché est le stock
        # courant (c'est lui qui sera relu à la saisie) ; le bouton « reporter le théorique »
        # et la feuille de comptage s'appuient ainsi sur une valeur à jour
        if en_cours and l.quantite_comptee is None:
            theorique = float(p.stock or 0)
        else:
            theorique = float(l.stock_theorique)
        val_vente = arrondi(ecart * prix_vente) if ecart is not None else None
        val_achat = arrondi(ecart * prix_achat) if ecart is not None and prix_achat is not None else None
        if val_vente is not None:
            if val_vente > 0:
                gains_v += val_vente
            else:
                pertes_v += val_vente
        if val_achat is not None:
            if val_achat > 0:
                gains_a += val_achat
            else:
                pertes_a += val_achat
        lignes_out.append({
            "id": l.id,
            "produit_id": l.produit_id,
            "reference": p.reference,
            "nom": p.nom,
            "type_produit": p.type_produit,
            "unite": p.unite or "unité",
            "stock_theorique": None if masque else theorique,
            "quantite_comptee": float(l.quantite_comptee) if l.quantite_comptee is not None else None,
            "ecart": None if masque else ecart,
            "motif": l.motif,
            "notes": l.notes,
            "date_comptage": l.date_comptage,
            "prix_vente": prix_vente,
            "prix_achat": prix_achat,
            "ecart_valeur_vente": None if masque else val_vente,
            "ecart_valeur_achat": None if masque else val_achat,
        })
    # Tri : type (produits sans type en dernier) puis nom
    lignes_out.sort(key=lambda x: (x["type_produit"] is None, (x["type_produit"] or "").lower(), x["nom"].lower()))

    champs = _champs_liste(inv)
    if masque:
        totaux = {"nb_lignes": champs["nb_lignes"], "nb_comptees": champs["nb_comptees"]}
    else:
        totaux = {
            "nb_lignes": champs["nb_lignes"],
            "nb_comptees": champs["nb_comptees"],
            "nb_ecarts": champs["nb_ecarts"],
            "gains_vente": arrondi(gains_v),
            "pertes_vente": arrondi(pertes_v),
            "ecart_net_vente": arrondi(gains_v + pertes_v),
            "gains_achat": arrondi(gains_a),
            "pertes_achat": arrondi(pertes_a),
            "ecart_net_achat": arrondi(gains_a + pertes_a),
        }
    return InventaireDetail(**champs, lignes=lignes_out, totaux=totaux)


def _charger(db: Session, inventaire_id: int) -> Inventaire:
    """Inventaire avec ses lignes et leurs produits (404 s'il n'existe pas)."""
    inv = (
        db.query(Inventaire)
        .options(selectinload(Inventaire.lignes).selectinload(LigneInventaire.produit))
        .filter(Inventaire.id == inventaire_id)
        .first()
    )
    if not inv:
        raise HTTPException(status_code=404, detail="Inventaire introuvable")
    return inv


def _verrouiller(db: Session, inventaire_id: int) -> Inventaire:
    """Verrou de ligne sur l'inventaire (sans relation jointe) : sérialise sauvegarde des
    lignes, validation et annulation d'un même inventaire."""
    inv = (
        db.query(Inventaire)
        .filter(Inventaire.id == inventaire_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not inv:
        raise HTTPException(status_code=404, detail="Inventaire introuvable")
    return inv


# ── Routes ──────────────────────────────────────────────────────────────────

@router.get("", response_model=List[InventaireOut])
def get_inventaires(db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    inventaires = (
        db.query(Inventaire)
        .options(selectinload(Inventaire.lignes))
        .order_by(Inventaire.date_creation.desc(), Inventaire.id.desc())
        .all()
    )
    return [_build_out(inv) for inv in inventaires]


@router.get("/{inventaire_id}", response_model=InventaireDetail)
def get_inventaire(inventaire_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    return _build_detail(_charger(db, inventaire_id))


@router.post("", response_model=InventaireDetail, status_code=201)
def create_inventaire(data: InventaireCreate, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    if data.perimetre not in PERIMETRES_INVENTAIRE:
        raise HTTPException(status_code=400, detail=f"Périmètre invalide. Valeurs acceptées : {list(PERIMETRES_INVENTAIRE)}")

    # Produits du périmètre
    type_produit = None
    if data.perimetre == "complet":
        ids = [pid for (pid,) in db.query(Produit.id).all()]
    elif data.perimetre == "type":
        if not data.type_produit:
            raise HTTPException(status_code=400, detail="Le type de produit est obligatoire pour ce périmètre")
        type_produit = data.type_produit
        filtre = Produit.type_produit.is_(None) if type_produit == SANS_TYPE else Produit.type_produit == type_produit
        ids = [pid for (pid,) in db.query(Produit.id).filter(filtre).all()]
    else:  # selection
        ids = sorted(set(data.produit_ids or []))
        if not ids:
            raise HTTPException(status_code=400, detail="Sélectionnez au moins un produit")
    if not ids:
        raise HTTPException(status_code=400, detail="Aucun produit dans ce périmètre")

    # Verrou sur les produits (ordre stable : pas d'interblocage) : la photo du stock est
    # cohérente et deux créations simultanées sur les mêmes produits sont sérialisées
    produits = db.query(Produit).filter(Produit.id.in_(ids)).order_by(Produit.id).with_for_update().all()
    if len(produits) != len(ids):
        trouves = {p.id for p in produits}
        manquants = [pid for pid in ids if pid not in trouves]
        raise HTTPException(status_code=404, detail=f"Produit(s) introuvable(s) : {manquants}")

    # Un seul inventaire en cours par produit
    conflits = (
        db.query(Produit.nom, Inventaire.numero)
        .join(LigneInventaire, LigneInventaire.produit_id == Produit.id)
        .join(Inventaire, Inventaire.id == LigneInventaire.inventaire_id)
        .filter(Inventaire.statut == "en_cours", Produit.id.in_(ids))
        .order_by(Produit.nom)
        .all()
    )
    if conflits:
        apercu = ", ".join(f"{nom} ({numero})" for nom, numero in conflits[:5])
        suite = f" et {len(conflits) - 5} autre(s)" if len(conflits) > 5 else ""
        raise HTTPException(
            status_code=400,
            detail=f"Produit(s) déjà dans un inventaire en cours : {apercu}{suite}",
        )

    inv = Inventaire(
        numero=_generer_numero(db),
        statut="en_cours",
        perimetre=data.perimetre,
        type_produit=type_produit,
        comptage_aveugle=data.comptage_aveugle,
        notes=data.notes,
    )
    db.add(inv)
    db.flush()
    for p in produits:
        db.add(LigneInventaire(
            inventaire_id=inv.id,
            produit_id=p.id,
            stock_theorique=p.stock or 0,
            prix_vente=p.prix or 0,
            prix_achat=p.prix_achat,
        ))
    db.commit()
    return _build_detail(_charger(db, inv.id))


@router.put("/{inventaire_id}/lignes", response_model=InventaireDetail)
def update_lignes(
    inventaire_id: int,
    data: List[LigneInventaireUpdate],
    db: Session = Depends(get_db),
    _: Utilisateur = Depends(get_current_user),
):
    """Sauvegarde partielle (autosave) : seuls les champs envoyés sont modifiés.

    Quand la quantité comptée d'une ligne est saisie ou modifiée (valeur non nulle différente
    de la précédente), le stock courant du produit est relu (sous verrou) et recopié dans
    `stock_theorique`, et `date_comptage` est horodaté. Renvoyer la même quantité (autosave
    d'une note, par exemple) ne relit pas le stock : les mouvements survenus depuis le comptage
    restent hors de l'écart. Remise à null → `date_comptage` effacé.
    Les erreurs de ligne (400) citent l'identifiant de la ligne en cause."""
    inv = _verrouiller(db, inventaire_id)
    if inv.statut != "en_cours":
        raise HTTPException(status_code=400, detail="Seul un inventaire en cours peut être modifié")

    ids = {item.ligne_id for item in data}
    lignes = {
        l.id: l
        for l in db.query(LigneInventaire).filter(LigneInventaire.id.in_(ids)).all()
    } if ids else {}

    # Contrôles préalables (aucune écriture si une ligne est invalide)
    a_recompter: list[tuple[LigneInventaire, float]] = []
    for item in data:
        ligne = lignes.get(item.ligne_id)
        if ligne is None or ligne.inventaire_id != inv.id:
            raise HTTPException(status_code=400, detail=f"La ligne {item.ligne_id} n'appartient pas à cet inventaire")
        champs = item.model_fields_set
        if "motif" in champs and item.motif and item.motif not in MOTIFS_STOCK:
            raise HTTPException(
                status_code=400,
                detail=f"Ligne {item.ligne_id} : motif invalide. Valeurs acceptées : {MOTIFS_STOCK}",
            )
        if "quantite_comptee" in champs and item.quantite_comptee is not None:
            nouvelle = round(item.quantite_comptee, 3)
            ancienne = float(ligne.quantite_comptee) if ligne.quantite_comptee is not None else None
            if ancienne is None or abs(nouvelle - ancienne) > EPSILON:
                a_recompter.append((ligne, nouvelle))

    # Stock courant des produits recomptés, lu sous verrou (ordre stable : pas d'interblocage) ;
    # populate_existing : valeurs relues même si le produit est déjà en session
    ids_produits = {l.produit_id for l, _q in a_recompter}
    stocks = {
        p.id: float(p.stock or 0)
        for p in db.query(Produit).filter(Produit.id.in_(ids_produits)).order_by(Produit.id)
        .with_for_update().populate_existing()
    } if ids_produits else {}
    maintenant = datetime.datetime.utcnow()
    for ligne, nouvelle in a_recompter:
        ligne.stock_theorique = stocks.get(ligne.produit_id, float(ligne.stock_theorique))
        ligne.date_comptage = maintenant

    for item in data:
        ligne = lignes[item.ligne_id]
        champs = item.model_fields_set
        if "quantite_comptee" in champs:
            if item.quantite_comptee is None:
                ligne.quantite_comptee = None
                ligne.date_comptage = None
            else:
                ligne.quantite_comptee = round(item.quantite_comptee, 3)
        if "motif" in champs:
            ligne.motif = item.motif or None
        if "notes" in champs:
            ligne.notes = item.notes or None

    db.commit()
    return _build_detail(_charger(db, inv.id))


@router.post("/{inventaire_id}/valider", response_model=InventaireDetail)
def valider_inventaire(
    inventaire_id: int,
    data: Optional[ValidationInventaire] = None,
    db: Session = Depends(get_db),
    _: Utilisateur = Depends(get_current_user),
):
    non_comptes = data.non_comptes if data else "refuser"
    if non_comptes not in ("refuser", "inchange"):
        raise HTTPException(status_code=400, detail="non_comptes doit valoir 'refuser' ou 'inchange'")

    inv = _verrouiller(db, inventaire_id)
    if inv.statut != "en_cours":
        raise HTTPException(status_code=400, detail="Seul un inventaire en cours peut être validé")

    lignes = db.query(LigneInventaire).filter(LigneInventaire.inventaire_id == inv.id).all()
    nb_non_comptees = sum(1 for l in lignes if l.quantite_comptee is None)
    if nb_non_comptees and non_comptes == "refuser":
        raise HTTPException(
            status_code=400,
            detail=f"{nb_non_comptees} ligne(s) non comptée(s). Comptez-les ou validez en les laissant inchangées.",
        )

    # Lignes à écart non nul (les lignes non comptées sont considérées sans écart)
    a_appliquer = [(l, _ecart(l)) for l in lignes if _a_un_ecart(l)]
    ids = {l.produit_id for l, _e in a_appliquer}
    produits = {
        p.id: p
        for p in db.query(Produit).filter(Produit.id.in_(ids)).order_by(Produit.id).with_for_update().populate_existing()
    } if ids else {}

    for ligne, ecart in a_appliquer:
        produit = produits[ligne.produit_id]
        # Delta appliqué au stock ACTUEL : l'écart a été mesuré au moment du comptage (théorique
        # relu à la saisie), donc nouveau stock = compté + mouvements postérieurs au comptage
        nouveau = round(float(produit.stock) + ecart, 3)
        if nouveau < -EPSILON:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Le stock de « {produit.nom} » deviendrait négatif ({nouveau:g} {produit.unite}) : "
                    f"des sorties ont été enregistrées après le comptage. Vérifiez et ressaisissez la quantité comptée."
                ),
            )
        produit.stock = max(nouveau, 0.0)
        db.add(StockMouvement(
            produit_id=produit.id,
            type="entrée" if ecart > 0 else "sortie",
            quantite=abs(ecart),
            motif=ligne.motif or "inventaire",
            inventaire_id=inv.id,
            notes=f"Inventaire {inv.numero}",
        ))

    inv.statut = "validé"
    inv.date_validation = datetime.datetime.utcnow()
    db.commit()
    return _build_detail(_charger(db, inv.id))


@router.post("/{inventaire_id}/annuler", response_model=InventaireDetail)
def annuler_inventaire(inventaire_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    inv = _verrouiller(db, inventaire_id)
    if inv.statut != "en_cours":
        raise HTTPException(status_code=400, detail="Seul un inventaire en cours peut être annulé")
    inv.statut = "annulé"
    db.commit()
    return _build_detail(_charger(db, inv.id))


@router.delete("/{inventaire_id}", status_code=204)
def delete_inventaire(inventaire_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    inv = _verrouiller(db, inventaire_id)
    if inv.statut == "validé":
        raise HTTPException(status_code=400, detail="Un inventaire validé ne peut pas être supprimé")
    db.delete(inv)  # lignes supprimées en cascade
    db.commit()
