from sqlalchemy import Column, Integer, String, Numeric, Boolean, DateTime, Text, ForeignKey, UniqueConstraint
from sqlalchemy.orm import relationship
from database import Base
import datetime

STATUTS_INVENTAIRE = ('en_cours', 'validé', 'annulé')
PERIMETRES_INVENTAIRE = ('complet', 'type', 'selection')


class Inventaire(Base):
    """Inventaire physique : photo du stock théorique à la création (relue ligne par ligne au
    moment du comptage), comptage, puis validation qui applique les écarts sous forme de
    mouvements de stock."""
    __tablename__ = "inventaires"

    id               = Column(Integer, primary_key=True, index=True)
    numero           = Column(String, unique=True, nullable=False, index=True)  # INV-{année}-{001}
    date_creation    = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)  # UTC naïf, comme stock_mouvements.date
    date_validation  = Column(DateTime, nullable=True)
    statut           = Column(String, nullable=False, default='en_cours')  # en_cours | validé | annulé
    perimetre        = Column(String, nullable=False)  # complet | type | selection
    type_produit     = Column(String, nullable=True)   # renseigné si perimetre = 'type'
    comptage_aveugle = Column(Boolean, nullable=False, default=False, server_default='false')  # stock théorique masqué pendant le comptage
    notes            = Column(Text, nullable=True)

    lignes = relationship("LigneInventaire", back_populates="inventaire",
                          cascade="all, delete-orphan")  # + ON DELETE CASCADE en base


class LigneInventaire(Base):
    __tablename__ = "lignes_inventaire"
    __table_args__ = (
        UniqueConstraint('inventaire_id', 'produit_id', name='uq_lignes_inventaire_inventaire_produit'),
    )

    id               = Column(Integer, primary_key=True, index=True)
    inventaire_id    = Column(Integer, ForeignKey("inventaires.id", ondelete="CASCADE"), nullable=False)
    produit_id       = Column(Integer, ForeignKey("produits.id"), nullable=False)
    # Stock du produit à la création, puis RELU à chaque saisie / modification de la quantité
    # comptée : l'écart (compté − théorique) est mesuré au moment du comptage
    stock_theorique  = Column(Numeric(12, 3), nullable=False)
    quantite_comptee = Column(Numeric(12, 3), nullable=True)   # NULL = pas encore compté
    date_comptage    = Column(DateTime, nullable=True)         # UTC naïf : saisie de la quantité (NULL si non compté)
    motif            = Column(String, nullable=True)           # motif d'écart (MOTIFS_STOCK)
    notes            = Column(String, nullable=True)
    prix_vente       = Column(Numeric(10, 2), nullable=False)  # figé à la création
    prix_achat       = Column(Numeric(12, 4), nullable=True)   # figé à la création

    inventaire = relationship("Inventaire", back_populates="lignes")
    produit    = relationship("Produit")
