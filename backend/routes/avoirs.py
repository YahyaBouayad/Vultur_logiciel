from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload, selectinload
from typing import List
from database import get_db
from models.facture import Facture
from models.avoir import Avoir
from models.bon_livraison import BonLivraison
from models.parametre import Parametre
from models.utilisateur import Utilisateur
from schemas.avoir import AvoirCreate, AvoirOut, AvoirDetailOut
from security import get_current_user
from utils.calculs import (
    TOLERANCE, arrondi, montant_avoir_ht, montant_avoir_ttc, montants_facture,
    recalculer_statut, taux_tva_facture, taux_tva_global,
)
import datetime
import re

router = APIRouter(tags=["Avoirs"])

# Relations nécessaires au calcul des montants d'une facture
_OPTIONS_MONTANTS = (
    selectinload(Facture.bon_livraison).selectinload(BonLivraison.lignes),
    selectinload(Facture.paiements),
    selectinload(Facture.avoirs),
)


def _montants_avoir(a, taux: float) -> dict:
    ht  = float(a.montant_ht)
    ttc = montant_avoir_ttc(a, taux)  # montant saisi exact si l'avoir a été saisi en TTC
    return {
        "montant_ht": ht,
        "montant_tva": arrondi(ttc - ht),
        "montant_ttc": ttc,
        "taux_tva": taux,
        "saisie_ttc": bool(a.saisie_ttc),
    }


def _build_out(a, taux: float) -> AvoirOut:
    return AvoirOut(
        id=a.id,
        facture_id=a.facture_id,
        numero=a.numero,
        date=a.date,
        motif=a.motif,
        notes=a.notes,
        **_montants_avoir(a, taux),
    )


@router.get("/avoirs", response_model=list[AvoirDetailOut])
def get_all_avoirs(db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    avoirs = (
        db.query(Avoir)
        .options(joinedload(Avoir.facture))  # Facture.hulio est chargé en joined par le modèle
        .order_by(Avoir.date.desc(), Avoir.id.desc())
        .all()
    )
    tva = taux_tva_global(db)
    result = []
    for a in avoirs:
        f = a.facture
        taux = taux_tva_facture(f, tva) if f else tva
        result.append(AvoirDetailOut(
            id=a.id,
            facture_id=a.facture_id,
            facture_numero=f.numero if f else "—",
            facture_date_emission=f.date_emission if f else None,
            client_id=f.client_id if f else None,
            # Taux de la facture d'origine (figé à sa création, ou propre taux Hulio)
            facture_taux_tva=taux if f else None,
            numero=a.numero,
            date=a.date,
            motif=a.motif,
            notes=a.notes,
            **_montants_avoir(a, taux),
        ))
    return result


_RE_NUMERO = re.compile(r"^AV-\d{4}-(\d+)$")


def _generer_numero(db: Session) -> str:
    """Numéro AV-{année}-{NNNN} tiré d'un compteur verrouillé (parametres.compteur_avoir).

    `parametres.annee_compteur_avoir` mémorise l'année du compteur : s'il diffère de l'année
    courante, le compteur repart à 1. Un numéro supprimé n'est donc jamais réattribué dans la
    même année (même si tous les avoirs ont été supprimés), et le compteur ne descend jamais
    sous le plus grand numéro existant de l'année (pas de collision avec l'existant)."""
    annee = datetime.date.today().year
    # populate_existing : si Parametre est déjà en session, ses valeurs sont relues sous le verrou
    p = db.query(Parametre).filter(Parametre.id == 1).with_for_update().populate_existing().first()
    if not p:
        p = Parametre(id=1, compteur_facture=1, compteur_avoir=1)
        db.add(p)
        db.flush()

    if p.annee_compteur_avoir != annee:
        p.compteur_avoir = 1
        p.annee_compteur_avoir = annee

    numeros_annee = db.query(Avoir.numero).filter(Avoir.numero.like(f"AV-{annee}-%")).all()
    max_annee = max((int(m.group(1)) for (n,) in numeros_annee if (m := _RE_NUMERO.match(n))), default=0)

    numero = max(p.compteur_avoir or 1, max_annee + 1)
    p.compteur_avoir = numero + 1
    db.flush()
    return f"AV-{annee}-{str(numero).zfill(4)}"


@router.get("/factures/{facture_id}/avoirs", response_model=List[AvoirOut])
def get_avoirs(facture_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    facture = db.query(Facture).filter(Facture.id == facture_id).first()
    if not facture:
        raise HTTPException(status_code=404, detail="Facture introuvable")
    taux = taux_tva_facture(facture, taux_tva_global(db))
    avoirs = db.query(Avoir).filter(Avoir.facture_id == facture_id).order_by(Avoir.date.asc()).all()
    return [_build_out(a, taux) for a in avoirs]


@router.post("/factures/{facture_id}/avoirs", response_model=AvoirOut, status_code=201)
def create_avoir(facture_id: int, data: AvoirCreate, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    # Verrou sur la ligne de la facture AVANT le calcul du plafond : deux avoirs (ou un avoir et
    # un paiement) simultanés ne peuvent pas dépasser ensemble le solde. On verrouille via la
    # seule colonne id : Facture.hulio est en lazy="joined" et PostgreSQL refuse FOR UPDATE sur
    # le côté nullable d'une jointure externe.
    if not db.query(Facture.id).filter(Facture.id == facture_id).with_for_update().first():
        raise HTTPException(status_code=404, detail="Facture introuvable")
    facture = db.query(Facture).options(*_OPTIONS_MONTANTS).filter(Facture.id == facture_id).first()
    if facture.statut == "annulée":
        raise HTTPException(status_code=400, detail="Impossible d'émettre un avoir sur une facture annulée")

    tva = taux_tva_global(db)
    m = montants_facture(facture, tva)
    # Plafond en TTC : l'avoir ne peut pas réduire le montant dû sous ce qui a déjà été encaissé
    restant_ttc = max(0.0, arrondi(m.net_ttc - m.paye))

    if float(data.montant) <= 0:
        raise HTTPException(status_code=400, detail="Le montant de l'avoir doit être positif")
    avoir = Avoir(
        facture_id=facture_id,
        date=data.date,
        montant_ht=montant_avoir_ht(data.montant, data.saisie_ttc, m.taux_tva),
        saisie_ttc=data.saisie_ttc,
        montant_saisi=arrondi(data.montant),
        motif=data.motif,
        notes=data.notes,
    )
    montant_ttc = montant_avoir_ttc(avoir, m.taux_tva)
    if float(avoir.montant_ht) <= 0:
        raise HTTPException(status_code=400, detail="Le montant de l'avoir doit être positif")
    if montant_ttc > restant_ttc + TOLERANCE:
        raise HTTPException(
            status_code=400,
            detail=f"Le montant de l'avoir ({montant_ttc:.2f} TTC) dépasse le solde disponible ({restant_ttc:.2f} TTC)"
        )

    avoir.numero = _generer_numero(db)
    db.add(avoir)
    # Un avoir qui couvre le reste dû d'une facture partiellement payée la solde
    recalculer_statut(facture, tva, avoirs=list(facture.avoirs) + [avoir])
    db.commit()
    db.refresh(avoir)
    return _build_out(avoir, m.taux_tva)


@router.delete("/avoirs/{avoir_id}", status_code=204)
def delete_avoir(avoir_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    avoir = db.query(Avoir).filter(Avoir.id == avoir_id).first()
    if not avoir:
        raise HTTPException(status_code=404, detail="Avoir introuvable")
    facture = db.query(Facture).options(*_OPTIONS_MONTANTS).filter(Facture.id == avoir.facture_id).first()
    restants = [a for a in facture.avoirs if a.id != avoir.id]
    db.delete(avoir)
    # Le montant dû remonte : une facture « payée » redevient « émise » s'il reste un solde
    recalculer_statut(facture, taux_tva_global(db), avoirs=restants)
    db.commit()
