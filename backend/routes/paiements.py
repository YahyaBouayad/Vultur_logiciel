from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, selectinload
from typing import List
from database import get_db
from models.facture import Facture
from models.bon_livraison import BonLivraison
from models.paiement import Paiement
from models.utilisateur import Utilisateur
from schemas.paiement import PaiementCreate, PaiementOut, SuiviFactureOut
from security import get_current_user
from utils.calculs import TOLERANCE, arrondi, montants_facture, recalculer_statut, taux_tva_global

router = APIRouter(tags=["Paiements"])

# Relations nécessaires au calcul des montants (selectinload : une requête par relation,
# sans dupliquer les lignes comme le ferait un joinedload imbriqué)
_OPTIONS_MONTANTS = (
    selectinload(Facture.bon_livraison).selectinload(BonLivraison.lignes),
    selectinload(Facture.paiements),
    selectinload(Facture.avoirs),
)


def _build_suivi(facture, taux_tva: float) -> SuiviFactureOut:
    m = montants_facture(facture, taux_tva)

    if facture.statut == "payée":
        # Quel que soit l'historique des paiements partiels,
        # une facture marquée payée est entièrement encaissée
        montant_paye = m.net_ttc
        solde        = 0.0
    else:
        montant_paye = m.paye
        solde        = m.solde

    return SuiviFactureOut(
        facture_id=facture.id,
        facture_numero=facture.numero,
        client_id=facture.client_id,
        date_emission=facture.date_emission,
        date_echeance=facture.date_echeance,
        statut=facture.statut,
        montant_ht=m.net_ht,
        montant_ttc=m.net_ttc,
        montant_brut_ttc=m.ttc,
        total_avoirs_ttc=m.avoirs_ttc,
        taux_tva=m.taux_tva,
        montant_paye=montant_paye,
        total_retenues=arrondi(sum(float(p.retenue or 0) for p in facture.paiements)),
        solde=solde,
        paiements=[PaiementOut.model_validate(p) for p in facture.paiements],
        type_facture=facture.type_facture,
    )


def _facture_pour_calcul(db: Session, facture_id: int):
    return db.query(Facture).options(*_OPTIONS_MONTANTS).filter(Facture.id == facture_id).first()


@router.get("/suivi-paiements", response_model=List[SuiviFactureOut])
def get_suivi(db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    factures = (
        db.query(Facture)
        .options(*_OPTIONS_MONTANTS)
        .filter(Facture.statut != "annulée")
        .order_by(Facture.date_emission.desc(), Facture.id.desc())
        .all()
    )
    tva = taux_tva_global(db)
    return [_build_suivi(f, tva) for f in factures]


@router.get("/factures/{facture_id}/paiements", response_model=List[PaiementOut])
def get_paiements(facture_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    if not db.query(Facture.id).filter(Facture.id == facture_id).first():
        raise HTTPException(status_code=404, detail="Facture introuvable")
    return db.query(Paiement).filter(Paiement.facture_id == facture_id).order_by(Paiement.date.asc()).all()


@router.post("/factures/{facture_id}/paiements", response_model=PaiementOut, status_code=201)
def create_paiement(facture_id: int, data: PaiementCreate, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    # Verrou sur la facture AVANT le calcul du solde (paiements / avoirs simultanés).
    # Sur la seule colonne id : Facture.hulio (lazy="joined") ferait une jointure externe,
    # côté nullable sur lequel PostgreSQL refuse FOR UPDATE.
    if not db.query(Facture.id).filter(Facture.id == facture_id).with_for_update().first():
        raise HTTPException(status_code=404, detail="Facture introuvable")
    facture = _facture_pour_calcul(db, facture_id)
    if facture.statut == "annulée":
        raise HTTPException(status_code=400, detail="Impossible d'enregistrer un paiement sur une facture annulée")

    tva = taux_tva_global(db)
    m = montants_facture(facture, tva)
    montant = float(data.montant)

    if montant <= 0:
        raise HTTPException(status_code=400, detail="Le montant doit être positif")
    if montant > m.solde + TOLERANCE:
        raise HTTPException(status_code=400, detail=f"Montant ({montant:.2f}) supérieur au solde restant TTC ({m.solde:.2f})")

    # Retenue Hulio : le montant imputé solde la facture, mais seule la part
    # montant × (1 − taux/100) est réellement encaissée
    taux_retenue = float(data.taux_retenue or 0)
    if taux_retenue:
        if facture.type_facture != "hulio":
            raise HTTPException(status_code=400, detail="La retenue n'est possible que sur une facture Hulio")
        if not 0 < taux_retenue < 100:
            raise HTTPException(status_code=400, detail="Le pourcentage retenu doit être compris entre 0 et 100")
    retenue = arrondi(montant * taux_retenue / 100)

    paiement = Paiement(
        facture_id=facture_id,
        date=data.date,
        montant=data.montant,
        mode=data.mode,
        notes=data.notes,
        retenue=retenue,
        taux_retenue=taux_retenue or None,
    )
    db.add(paiement)

    # Marquer payée quand le montant dû TTC (net des avoirs) est soldé. Seulement depuis
    # « émise » : une facture marquée payée à la main n'est pas rouverte par un paiement partiel.
    if facture.statut == "émise":
        recalculer_statut(facture, tva, paiements=list(facture.paiements) + [paiement])

    db.commit()
    db.refresh(paiement)
    return paiement


@router.delete("/paiements/{paiement_id}", status_code=204)
def delete_paiement(paiement_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    p = db.query(Paiement).filter(Paiement.id == paiement_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Paiement introuvable")
    facture = _facture_pour_calcul(db, p.facture_id)
    restants = [r for r in facture.paiements if r.id != p.id]
    db.delete(p)
    # La facture avait au moins ce paiement : elle redevient « émise » s'il reste un solde
    recalculer_statut(facture, taux_tva_global(db), paiements=restants, avait_des_paiements=True)
    db.commit()
