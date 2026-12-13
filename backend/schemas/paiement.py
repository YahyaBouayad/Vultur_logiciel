from pydantic import BaseModel
from decimal import Decimal
from typing import Optional, List
from datetime import date


class PaiementCreate(BaseModel):
    date: date
    montant: Decimal
    mode: str
    notes: Optional[str] = None


class PaiementOut(BaseModel):
    id: int
    facture_id: int
    date: date
    montant: float
    mode: str
    notes: Optional[str]

    class Config:
        from_attributes = True


class SuiviFactureOut(BaseModel):
    facture_id: int
    facture_numero: str
    client_id: int
    date_emission: date
    date_echeance: Optional[date]
    statut: str
    # Montants nets des avoirs. Paiements, solde et statut se calculent en TTC.
    montant_ht: float                # HT − avoirs HT
    montant_ttc: float = 0.0         # TTC − avoirs TTC = montant dû
    montant_brut_ttc: float = 0.0    # TTC de la facture (avant avoirs)
    total_avoirs_ttc: float = 0.0
    taux_tva: float = 0.0
    montant_paye: float
    solde: float                     # montant_ttc − montant_paye (≥ 0)
    paiements: List[PaiementOut]
    type_facture: str = "standard"
