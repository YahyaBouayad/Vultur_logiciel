from sqlalchemy import Column, Integer, String, Date, Text, ForeignKey, Boolean, Numeric
from sqlalchemy.orm import relationship
from database import Base
import datetime


class Facture(Base):
    __tablename__ = "factures"

    id               = Column(Integer, primary_key=True, index=True)
    numero           = Column(String, unique=True, nullable=False, index=True)
    bon_livraison_id = Column(Integer, ForeignKey("bons_livraison.id"), nullable=True)  # NULL pour une facture Hulio
    type_facture     = Column(String, default="standard", nullable=False, server_default="standard")  # standard | hulio
    client_id        = Column(Integer, ForeignKey("clients.id"), nullable=False)
    date_emission    = Column(Date, default=datetime.date.today, nullable=False)
    date_echeance    = Column(Date, nullable=True)
    statut           = Column(String, default="émise", nullable=False)  # émise | payée | annulée
    notes            = Column(Text, nullable=True)
    tva_incluse      = Column(Boolean, default=False, nullable=False, server_default='false')
    taux_tva         = Column(Numeric(5, 2), nullable=True)  # TVA figée à la création (NULL : Hulio, ou ancienne facture → TVA globale)

    bon_livraison = relationship("BonLivraison", back_populates="facture")
    client        = relationship("Client")
    relances      = relationship("Relance", back_populates="facture", cascade="all, delete-orphan", order_by="Relance.date")
    avoirs        = relationship("Avoir",    back_populates="facture", cascade="all, delete-orphan", order_by="Avoir.date")
    paiements     = relationship("Paiement", back_populates="facture", cascade="all, delete-orphan", order_by="Paiement.date")
    hulio         = relationship("FactureHulio", back_populates="facture", uselist=False, cascade="all, delete-orphan", lazy="joined")
