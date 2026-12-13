from sqlalchemy import Column, Integer, String, Date, Numeric, Text, ForeignKey
from sqlalchemy.orm import relationship
from database import Base
import datetime


class Paiement(Base):
    __tablename__ = "paiements"

    id         = Column(Integer, primary_key=True, index=True)
    facture_id = Column(Integer, ForeignKey("factures.id", ondelete="CASCADE"), nullable=False)
    date       = Column(Date, default=datetime.date.today, nullable=False)
    # Montant imputé sur la facture (TTC). Pour une facture Hulio, une partie peut être
    # retenue à l'encaissement (commission prélevée) : somme réellement encaissée = montant − retenue.
    montant    = Column(Numeric(12, 2), nullable=False)
    retenue    = Column(Numeric(12, 2), nullable=False, default=0, server_default='0')
    taux_retenue = Column(Numeric(5, 2), nullable=True)  # % appliqué (pour mémoire)
    mode       = Column(String, nullable=False)  # espèces | virement | chèque | carte
    notes      = Column(Text, nullable=True)

    facture = relationship("Facture", back_populates="paiements")
