from pydantic import BaseModel, Field
from datetime import datetime
from typing import Optional, List


class InventaireCreate(BaseModel):
    perimetre: str                           # 'complet' | 'type' | 'selection'
    type_produit: Optional[str] = None       # obligatoire si perimetre = 'type'
    produit_ids: Optional[List[int]] = None  # obligatoire si perimetre = 'selection'
    comptage_aveugle: bool = False
    notes: Optional[str] = None


class LigneInventaireUpdate(BaseModel):
    """Sauvegarde partielle : seuls les champs présents dans le corps sont modifiés."""
    ligne_id: int
    # null = remettre « non compté » ; sinon ≥ 0, finie (NaN / Inf refusés) et bornée : 422 sinon
    quantite_comptee: Optional[float] = Field(None, ge=0, le=1e8, allow_inf_nan=False)
    motif: Optional[str] = None
    notes: Optional[str] = None


class ValidationInventaire(BaseModel):
    non_comptes: str = 'refuser'  # 'refuser' (400 s'il reste des lignes non comptées) | 'inchange'


class InventaireOut(BaseModel):
    id: int
    numero: str
    statut: str
    perimetre: str
    type_produit: Optional[str] = None
    date_creation: datetime
    date_validation: Optional[datetime] = None
    comptage_aveugle: bool
    notes: Optional[str] = None
    nb_lignes: int
    nb_comptees: int
    nb_ecarts: Optional[int] = None  # null en comptage aveugle tant que l'inventaire est en cours


class LigneInventaireOut(BaseModel):
    id: int
    produit_id: int
    reference: str
    nom: str
    type_produit: Optional[str] = None
    unite: str
    stock_theorique: Optional[float] = None  # masqués (null) en comptage aveugle pendant le comptage
    quantite_comptee: Optional[float] = None
    ecart: Optional[float] = None
    motif: Optional[str] = None
    notes: Optional[str] = None
    date_comptage: Optional[datetime] = None  # UTC naïf : saisie de la quantité (relecture du stock théorique)
    prix_vente: float
    prix_achat: Optional[float] = None
    ecart_valeur_vente: Optional[float] = None
    ecart_valeur_achat: Optional[float] = None


class TotauxInventaire(BaseModel):
    nb_lignes: int
    nb_comptees: int
    nb_ecarts: Optional[int] = None
    # Gains = Σ écarts valorisés positifs ; pertes = Σ écarts valorisés négatifs (valeur négative) ;
    # écart net = gains + pertes. Tous null en comptage aveugle pendant le comptage.
    gains_vente: Optional[float] = None
    pertes_vente: Optional[float] = None
    ecart_net_vente: Optional[float] = None
    gains_achat: Optional[float] = None
    pertes_achat: Optional[float] = None
    ecart_net_achat: Optional[float] = None


class InventaireDetail(InventaireOut):
    lignes: List[LigneInventaireOut]
    totaux: TotauxInventaire
