from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List
from database import get_db
from models.produit import Produit
from models.stock_mouvement import StockMouvement
from models.bon_livraison import LigneBonLivraison
from models.bon_commande import LigneBonCommande
from models.recette import Recette, LigneRecette
from models.ordre_fabrication import OrdreFabrication
from models.inventaire import Inventaire, LigneInventaire
from models.utilisateur import Utilisateur
from schemas.produit import ProduitCreate, ProduitUpdate, ProduitOut
from security import get_current_user

router = APIRouter(prefix="/produits", tags=["Produits"])


@router.get("", response_model=List[ProduitOut])
def get_produits(db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    return db.query(Produit).all()


@router.get("/{produit_id}", response_model=ProduitOut)
def get_produit(produit_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    produit = db.query(Produit).filter(Produit.id == produit_id).first()
    if not produit:
        raise HTTPException(status_code=404, detail="Produit introuvable")
    return produit


@router.post("", response_model=ProduitOut, status_code=201)
def create_produit(data: ProduitCreate, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    existant = db.query(Produit).filter(Produit.reference == data.reference).first()
    if existant:
        raise HTTPException(status_code=400, detail="Référence déjà utilisée")
    produit = Produit(**data.model_dump())
    db.add(produit)
    db.flush()
    # Stock initial tracé par un mouvement : la reconstitution du stock à une date passée
    # (GET /stock/etat?date=) redonne 0 avant la création du produit
    stock_initial = round(float(produit.stock or 0), 3)
    if stock_initial > 0:
        db.add(StockMouvement(
            produit_id=produit.id,
            type="entrée",
            quantite=stock_initial,
            motif="inventaire",
            notes="Stock initial",
        ))
    db.commit()
    db.refresh(produit)
    return produit


@router.put("/{produit_id}", response_model=ProduitOut)
def update_produit(produit_id: int, data: ProduitUpdate, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    champs = data.model_dump(exclude_unset=True)
    nouveau_stock = champs.pop("stock", None)  # stock null ignoré (colonne non nullable)
    # Verrou de ligne si le stock change : la différence est calculée sur le stock courant
    q = db.query(Produit).filter(Produit.id == produit_id)
    if nouveau_stock is not None:
        q = q.with_for_update().populate_existing()
    produit = q.first()
    if not produit:
        raise HTTPException(status_code=404, detail="Produit introuvable")
    for champ, valeur in champs.items():
        setattr(produit, champ, valeur)
    if nouveau_stock is not None:
        # Correction manuelle du stock : tracée par un mouvement d'ajustement (entrée ou sortie de
        # la différence), pour que l'historique et la reconstitution à une date passée restent justes
        ancien = float(produit.stock or 0)
        difference = round(float(nouveau_stock) - ancien, 3)
        if abs(difference) >= 0.0005:
            produit.stock = round(float(nouveau_stock), 3)
            db.add(StockMouvement(
                produit_id=produit.id,
                type="entrée" if difference > 0 else "sortie",
                quantite=abs(difference),
                motif="erreur_saisie",
                notes="Correction depuis la fiche produit",
            ))
    db.commit()
    db.refresh(produit)
    return produit


@router.delete("/{produit_id}", status_code=204)
def delete_produit(produit_id: int, db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    produit = db.query(Produit).filter(Produit.id == produit_id).first()
    if not produit:
        raise HTTPException(status_code=404, detail="Produit introuvable")

    if db.query(LigneBonLivraison).filter(LigneBonLivraison.produit_id == produit_id).first():
        raise HTTPException(status_code=400, detail="Impossible de supprimer : ce produit est utilisé dans des bons de livraison.")
    if db.query(LigneBonCommande).filter(LigneBonCommande.produit_id == produit_id).first():
        raise HTTPException(status_code=400, detail="Impossible de supprimer : ce produit est utilisé dans des bons de commande.")
    if db.query(Recette).filter(Recette.produit_id == produit_id).first():
        raise HTTPException(status_code=400, detail="Impossible de supprimer : ce produit est le produit fini d'une recette. Supprimez d'abord la recette.")
    if db.query(LigneRecette).filter(LigneRecette.produit_id == produit_id).first():
        raise HTTPException(status_code=400, detail="Impossible de supprimer : ce produit est utilisé comme ingrédient dans une recette.")
    if db.query(OrdreFabrication).filter(OrdreFabrication.produit_id == produit_id).first():
        raise HTTPException(status_code=400, detail="Impossible de supprimer : ce produit apparaît dans l'historique de fabrication.")

    # Inventaires où figure le produit : un inventaire validé est de l'historique (bloquant) ;
    # un inventaire en cours doit être annulé, et un inventaire annulé supprimé, d'abord
    inventaires = (
        db.query(Inventaire.numero, Inventaire.statut)
        .join(LigneInventaire, LigneInventaire.inventaire_id == Inventaire.id)
        .filter(LigneInventaire.produit_id == produit_id)
        .order_by(Inventaire.id)
        .all()
    )
    if inventaires:
        par_statut: dict[str, list[str]] = {}
        for numero, statut in inventaires:
            par_statut.setdefault(statut, []).append(numero)
        if "validé" in par_statut:
            detail = (
                f"Impossible de supprimer : ce produit figure dans l'inventaire validé "
                f"{', '.join(par_statut['validé'])} (historique du stock, conservé)."
            )
        else:
            numeros = ", ".join(n for n, _s in inventaires)
            detail = (
                f"Impossible de supprimer : ce produit figure dans l'inventaire {numeros}. "
                f"Annulez les inventaires en cours, puis supprimez les inventaires annulés "
                f"(page Inventaire) avant de supprimer le produit."
            )
        raise HTTPException(status_code=400, detail=detail)

    db.query(StockMouvement).filter(StockMouvement.produit_id == produit_id).delete()
    db.delete(produit)
    db.commit()
