from pydantic import BaseModel, Field
from datetime import datetime, date
from typing import Optional, List, Dict


class MouvementCreate(BaseModel):
    produit_id: int
    # > 0, finie (NaN / Inf refusés) et bornée : 422 sinon
    quantite: float = Field(gt=0, le=1e8, allow_inf_nan=False)
    bon_livraison_id: Optional[int] = None
    notes: Optional[str] = None
    motif: Optional[str] = None  # validé contre MOTIFS_STOCK dans la route (400 si inconnu)


class MouvementOut(BaseModel):
    id: int
    produit_id: int
    type: str
    quantite: float
    date: datetime
    bon_livraison_id: Optional[int]
    ordre_fabrication_id: Optional[int] = None
    livraison_hulio_id: Optional[int] = None
    notes: Optional[str]
    motif: Optional[str] = None
    inventaire_id: Optional[int] = None

    class Config:
        from_attributes = True


# ── État du stock (GET /stock/etat) ─────────────────────────────────────────

class EtatStockLigne(BaseModel):
    produit_id: int
    reference: str
    nom: str
    type_produit: Optional[str] = None
    unite: str
    stock: float
    prix_vente: float
    prix_achat: Optional[float] = None
    valeur_vente: float
    valeur_achat: Optional[float] = None  # null si le produit n'a pas de prix d'achat


class EtatStockGroupe(BaseModel):
    type_produit: str  # « Sans type » pour les produits sans type
    nb_produits: int
    quantites_par_unite: Dict[str, float]
    valeur_vente: float
    valeur_achat: float


class EtatStockTotaux(BaseModel):
    nb_produits: int
    quantites_par_unite: Dict[str, float]
    valeur_vente: float
    valeur_achat: float
    nb_sans_prix_achat: int


class EtatStockOut(BaseModel):
    date: date
    genere_le: datetime
    lignes: List[EtatStockLigne]
    par_type: List[EtatStockGroupe]
    totaux: EtatStockTotaux
