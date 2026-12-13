from pydantic import BaseModel
from decimal import Decimal
from typing import Optional
from datetime import date


class AvoirCreate(BaseModel):
    date: date
    montant: Decimal          # montant saisi : HT, ou TTC si saisie_ttc
    saisie_ttc: bool = False  # converti en HT côté serveur avec le taux de TVA de la facture
    motif: str
    notes: Optional[str] = None


class AvoirOut(BaseModel):
    id: int
    facture_id: int
    numero: str
    date: date
    montant_ht: float
    montant_tva: float = 0.0
    montant_ttc: float = 0.0
    taux_tva: float = 0.0     # taux de la facture d'origine (Hulio : son propre taux)
    saisie_ttc: bool = False
    motif: str
    notes: Optional[str]

    class Config:
        from_attributes = True


class AvoirDetailOut(AvoirOut):
    facture_numero: str
    facture_date_emission: Optional[date]
    client_id: Optional[int]
    facture_taux_tva: Optional[float] = None  # TVA propre aux factures Hulio
