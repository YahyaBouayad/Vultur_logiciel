from pydantic import BaseModel, Field
from decimal import Decimal
from typing import Optional


class ProduitCreate(BaseModel):
    nom: str
    reference: str
    stock: float = Field(0, allow_inf_nan=False)  # > 0 : tracé par un mouvement « Stock initial »
    prix: Decimal
    alerte_ignoree: bool = False
    unite: str = 'unité'
    type_produit: Optional[str] = None
    prix_achat: Optional[float] = Field(None, ge=0)  # prix d'achat HT / coût de revient


class ProduitUpdate(BaseModel):
    nom: Optional[str] = None
    reference: Optional[str] = None
    stock: Optional[float] = Field(None, allow_inf_nan=False)  # changement tracé par un mouvement d'ajustement
    prix: Optional[Decimal] = None
    alerte_ignoree: Optional[bool] = None
    unite: Optional[str] = None
    type_produit: Optional[str] = None
    suivi_hulio: Optional[bool] = None
    pbr: Optional[Decimal] = None
    prix_achat: Optional[float] = Field(None, ge=0)


class ProduitOut(BaseModel):
    id: int
    nom: str
    reference: str
    stock: float
    prix: Decimal
    alerte_ignoree: bool
    unite: str = 'unité'
    type_produit: Optional[str] = None
    suivi_hulio: bool = False
    pbr: Optional[Decimal] = None
    prix_achat: Optional[float] = None

    class Config:
        from_attributes = True
