from sqlalchemy import Column, Integer, Numeric, String, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from database import Base
import datetime

# Motifs de mouvement (valeurs exactes partagées avec le frontend)
MOTIFS_STOCK = ['inventaire', 'casse', 'peremption', 'perte_vol', 'erreur_saisie', 'don_echantillon', 'autre']


class StockMouvement(Base):
    __tablename__ = "stock_mouvements"

    id                   = Column(Integer, primary_key=True, index=True)
    produit_id           = Column(Integer, ForeignKey("produits.id"), nullable=False)
    type                 = Column(String, nullable=False)  # 'entrée' | 'sortie'
    quantite             = Column(Numeric(12, 3), nullable=False)
    date                 = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    bon_livraison_id     = Column(Integer, ForeignKey("bons_livraison.id"), nullable=True)
    ordre_fabrication_id = Column(Integer, ForeignKey("ordres_fabrication.id"), nullable=True)
    livraison_hulio_id   = Column(Integer, ForeignKey("livraisons_hulio.id"), nullable=True)
    notes                = Column(String, nullable=True)
    motif                = Column(String, nullable=True)  # MOTIFS_STOCK (facultatif)
    inventaire_id        = Column(Integer, ForeignKey("inventaires.id"), nullable=True)  # mouvement issu d'une validation d'inventaire

    produit           = relationship("Produit")
    bon_livraison     = relationship("BonLivraison")
    ordre_fabrication = relationship("OrdreFabrication")
