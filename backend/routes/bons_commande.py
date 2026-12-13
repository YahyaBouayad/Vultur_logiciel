from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, selectinload
from typing import List, Optional
import datetime
from database import get_db
from models.bon_commande import BonCommande, LigneBonCommande
from models.produit import Produit
from models.stock_mouvement import StockMouvement
from models.utilisateur import Utilisateur
from schemas.bon_commande import BonCommandeCreate, BonCommandeUpdate, BonCommandeOut, BonCommandePdfOut, StatutCommandeUpdate
from security import get_current_user
from utils.calculs import taux_tva_global, ttc_vers_ht

router = APIRouter(prefix="/bons-commande", tags=["Bons de commande"])

CYCLE = ["brouillon", "envoyé", "reçu"]


def _verifier_produits(db: Session, produit_ids) -> None:
    """Vérifie en une seule requête que tous les produits existent (évite une requête par ligne)."""
    ids = set(produit_ids)
    existants = {pid for (pid,) in db.query(Produit.id).filter(Produit.id.in_(ids))} if ids else set()
    for pid in produit_ids:
        if pid not in existants:
            db.rollback()
            raise HTTPException(status_code=404, detail=f"Produit {pid} introuvable")


@router.get("", response_model=List[BonCommandeOut])
def get_bons(
    date_debut: Optional[datetime.date] = None,
    date_fin: Optional[datetime.date] = None,
    fournisseur_id: Optional[int] = None,
    db: Session = Depends(get_db),
    _: Utilisateur = Depends(get_current_user),
):
    # Lignes chargées en une requête groupée (sinon une requête par bon lors de la sérialisation)
    q = db.query(BonCommande).options(selectinload(BonCommande.lignes))
    if date_debut:      q = q.filter(BonCommande.date >= date_debut)
    if date_fin:        q = q.filter(BonCommande.date <= date_fin)
    if fournisseur_id:  q = q.filter(BonCommande.fournisseur_id == fournisseur_id)
    return q.order_by(BonCommande.date.desc()).all()


@router.get("/{bc_id}", response_model=BonCommandeOut)
def get_bon(bc_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    bc = db.query(BonCommande).filter(BonCommande.id == bc_id).first()
    if not bc:
        raise HTTPException(status_code=404, detail="Bon de commande introuvable")
    return bc


@router.get("/{bc_id}/pdf", response_model=BonCommandePdfOut)
def get_bon_pdf(bc_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    bc = db.query(BonCommande).filter(BonCommande.id == bc_id).first()
    if not bc:
        raise HTTPException(status_code=404, detail="Bon de commande introuvable")
    if not bc.pdf_base64:
        raise HTTPException(status_code=404, detail="Aucun PDF joint à ce bon de commande")
    return {"pdf_base64": bc.pdf_base64}


@router.post("", response_model=BonCommandeOut, status_code=201)
def create_bon(data: BonCommandeCreate, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    if not data.lignes:
        raise HTTPException(status_code=400, detail="Le bon de commande doit contenir au moins une ligne")

    bc = BonCommande(
        fournisseur_id=data.fournisseur_id,
        date=data.date or datetime.date.today(),
        notes=data.notes,
        statut="brouillon",
        pdf_base64=data.pdf_base64,
        tva_incluse=data.tva_incluse,
    )
    db.add(bc)
    db.flush()

    _verifier_produits(db, [l.produit_id for l in data.lignes])
    for ligne_data in data.lignes:
        db.add(LigneBonCommande(
            bon_commande_id=bc.id,
            produit_id=ligne_data.produit_id,
            quantite=ligne_data.quantite,
            prix_unitaire=ligne_data.prix_unitaire,
            remise=ligne_data.remise,
        ))

    db.commit()
    db.refresh(bc)
    return bc


@router.put("/{bc_id}", response_model=BonCommandeOut)
def update_bon(bc_id: int, data: BonCommandeUpdate, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    bc = db.query(BonCommande).filter(BonCommande.id == bc_id).first()
    if not bc:
        raise HTTPException(status_code=404, detail="Bon de commande introuvable")

    if data.fournisseur_id is not None: bc.fournisseur_id = data.fournisseur_id
    if data.date is not None:           bc.date           = data.date
    if data.notes is not None:          bc.notes          = data.notes or None
    # Champ envoyé explicitement : une valeur remplace le PDF, null le supprime
    if "pdf_base64" in data.model_fields_set: bc.pdf_base64 = data.pdf_base64
    if data.tva_incluse is not None:    bc.tva_incluse    = data.tva_incluse

    if data.lignes is not None:
        if not data.lignes:
            raise HTTPException(status_code=400, detail="Le bon doit contenir au moins une ligne")
        db.query(LigneBonCommande).filter(LigneBonCommande.bon_commande_id == bc_id).delete()
        _verifier_produits(db, [l.produit_id for l in data.lignes])
        for ligne_data in data.lignes:
            db.add(LigneBonCommande(
                bon_commande_id=bc_id,
                produit_id=ligne_data.produit_id,
                quantite=ligne_data.quantite,
                prix_unitaire=ligne_data.prix_unitaire,
                remise=ligne_data.remise,
            ))

    db.commit()
    db.refresh(bc)
    return bc


@router.put("/{bc_id}/statut", response_model=BonCommandeOut)
def update_statut(bc_id: int, data: StatutCommandeUpdate, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    bc = db.query(BonCommande).filter(BonCommande.id == bc_id).first()
    if not bc:
        raise HTTPException(status_code=404, detail="Bon de commande introuvable")

    if data.statut not in CYCLE:
        raise HTTPException(status_code=400, detail=f"Statut invalide. Valeurs acceptées : {CYCLE}")

    index_actuel = CYCLE.index(bc.statut)
    index_nouveau = CYCLE.index(data.statut)
    if index_nouveau != index_actuel + 1:
        raise HTTPException(
            status_code=400,
            detail=f"Transition invalide : {bc.statut} → {data.statut}",
        )

    # Incrémenter le stock quand le BC passe à "reçu"
    if data.statut == "reçu":
        # Produits chargés et verrouillés en une seule requête (ordre stable : pas d'interblocage)
        ids = {ligne.produit_id for ligne in bc.lignes}
        produits = {
            p.id: p
            for p in db.query(Produit).filter(Produit.id.in_(ids)).order_by(Produit.id).with_for_update()
        } if ids else {}
        # Prix d'achat HT net de remise ; ramené en HT avec la TVA globale si le BC est saisi TTC.
        # Plusieurs lignes du même produit : moyenne pondérée par les quantités.
        taux = taux_tva_global(db) if bc.tva_incluse else 0.0
        achats: dict[int, list[float]] = {}  # produit_id → [Σ prix × qté, Σ qté]
        for ligne in bc.lignes:
            produit = produits[ligne.produit_id]
            produit.stock += ligne.quantite
            mouvement = StockMouvement(
                produit_id=ligne.produit_id,
                type="entrée",
                quantite=ligne.quantite,
            )
            db.add(mouvement)
            prix_net = float(ligne.prix_unitaire) * (1 - float(ligne.remise or 0) / 100)
            if bc.tva_incluse:
                prix_net = ttc_vers_ht(prix_net, taux)
            cumul = achats.setdefault(ligne.produit_id, [0.0, 0.0])
            cumul[0] += prix_net * float(ligne.quantite)
            cumul[1] += float(ligne.quantite)
        for produit_id, (montant, quantite) in achats.items():
            # Ligne gratuite (prix nul) : le dernier prix d'achat connu est conservé
            if quantite > 0 and montant > 0:
                produits[produit_id].prix_achat = round(montant / quantite, 4)

    bc.statut = data.statut
    db.commit()
    db.refresh(bc)
    return bc


@router.delete("/{bc_id}", status_code=204)
def delete_bon(bc_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    bc = db.query(BonCommande).filter(BonCommande.id == bc_id).first()
    if not bc:
        raise HTTPException(status_code=404, detail="Bon de commande introuvable")
    if bc.statut != "brouillon":
        raise HTTPException(status_code=400, detail="Seul un bon en statut 'brouillon' peut être supprimé")
    db.delete(bc)
    db.commit()
