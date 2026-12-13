from sqlalchemy import Column, Integer, String, Date, Numeric, Text, ForeignKey, Boolean
from sqlalchemy.orm import relationship
from database import Base
import datetime


class Avoir(Base):
    __tablename__ = "avoirs"

    id         = Column(Integer, primary_key=True, index=True)
    facture_id = Column(Integer, ForeignKey("factures.id", ondelete="CASCADE"), nullable=False)
    numero     = Column(String, unique=True, nullable=False, index=True)
    date       = Column(Date, default=datetime.date.today, nullable=False)
    montant_ht = Column(Numeric(12, 2), nullable=False)  # toujours HT (converti si saisi en TTC)
    saisie_ttc = Column(Boolean, nullable=False, default=False, server_default='false')  # affichage : montant saisi en TTC
    montant_saisi = Column(Numeric(12, 2), nullable=True)  # montant tapé (exact) ; sert de TTC si saisie_ttc
    motif      = Column(String, nullable=False)  # annulation | retour | commercial
    notes      = Column(Text, nullable=True)

    facture = relationship("Facture", back_populates="avoirs")
