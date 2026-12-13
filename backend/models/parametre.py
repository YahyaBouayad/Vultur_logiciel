from sqlalchemy import Column, Integer, String, Text, Boolean, Numeric
from database import Base


class Parametre(Base):
    __tablename__ = "parametres"

    id               = Column(Integer, primary_key=True, default=1)
    compteur_facture = Column(Integer, nullable=False, default=1)
    compteur_avoir   = Column(Integer, nullable=False, default=1, server_default='1')  # prochain n° d'avoir (AV-année-NNNN)
    annee_compteur_avoir = Column(Integer, nullable=True)  # année à laquelle se rapporte compteur_avoir (remise à 1 au changement d'année)
    compteur_inventaire  = Column(Integer, nullable=False, default=1, server_default='1')  # prochain n° d'inventaire (INV-année-NNN)
    annee_compteur_inventaire = Column(Integer, nullable=True)  # année de compteur_inventaire (remise à 1 au changement d'année)

    # Société
    nom       = Column(String, nullable=True)
    adresse   = Column(String, nullable=True)
    ville     = Column(String, nullable=True)
    telephone = Column(String, nullable=True)
    email     = Column(String, nullable=True)
    ice       = Column(String, nullable=True)
    rc        = Column(String, nullable=True)
    # Comptes bancaires (rib ancien ignoré, remplacé par rib_1/2/3)
    rib_1       = Column(String, nullable=True)
    rib_1_label = Column(String, nullable=True)
    rib_2       = Column(String, nullable=True)
    rib_2_label = Column(String, nullable=True)
    rib_3       = Column(String, nullable=True)
    rib_3_label = Column(String, nullable=True)
    rib_actif   = Column(Integer, nullable=False, default=1, server_default='1')

    # Facturation
    tva             = Column(Numeric(5, 2), nullable=False, default=20,    server_default='20')
    delai_paiement  = Column(Integer,       nullable=False, default=30,    server_default='30')
    devise          = Column(String,        nullable=False, default='MAD', server_default="'MAD'")
    prefixe_facture = Column(String,        nullable=False, default='FAC', server_default="'FAC'")

    # Personnalisation PDF
    logo                = Column(Text,    nullable=True)
    signature           = Column(Text,    nullable=True)
    cachet              = Column(Text,    nullable=True)
    couleur_primaire    = Column(String,  nullable=False, default='#0d2c6e', server_default="'#0d2c6e'")
    couleur_accent      = Column(String,  nullable=False, default='#f06020', server_default="'#f06020'")
    conditions_paiement = Column(Text,    nullable=True)
    mentions_legales    = Column(Text,    nullable=True)
    pied_de_page        = Column(Text,    nullable=True)
    afficher_remise     = Column(Boolean, nullable=False, default=True, server_default='true')

    # Affichage Production
    prod_afficher_cout    = Column(Boolean, nullable=False, default=True, server_default='true')
    prod_afficher_batches = Column(Boolean, nullable=False, default=True, server_default='true')
    prod_afficher_stats   = Column(Boolean, nullable=False, default=True, server_default='true')

    # Demandes d'achat
    prefixe_demande          = Column(String,  nullable=False, default='DA',  server_default="'DA'")
    compteur_demande         = Column(Integer, nullable=False, default=1,     server_default='1')
    duree_archivage_demandes = Column(Integer, nullable=False, default=90,    server_default='90')

    # Officine (factures Hulio — format ANAM tiers payant)
    officine_nom        = Column(String, nullable=True)
    officine_adresse    = Column(String, nullable=True)
    officine_ville      = Column(String, nullable=True)
    officine_telephone  = Column(String, nullable=True)
    officine_fax        = Column(String, nullable=True)
    officine_inpe       = Column(String, nullable=True)
    officine_patente    = Column(String, nullable=True)
    officine_rc         = Column(String, nullable=True)
    officine_if         = Column(String, nullable=True)
    officine_cnss       = Column(String, nullable=True)
    officine_pharmacien = Column(String, nullable=True)  # « Dr. … » (facture simplifiée)
    officine_ice        = Column(String, nullable=True)
    officine_rib        = Column(String, nullable=True)
    officine_logo       = Column(Text,   nullable=True)  # logo de la pharmacie (data URL), en-tête des factures Hulio
    tva_hulio              = Column(Numeric(5, 2), nullable=False, default=0,     server_default='0')
    retenue_hulio          = Column(Numeric(5, 2), nullable=False, default=0,     server_default='0')  # % proposé à l'encaissement
    prefixe_facture_hulio  = Column(String,        nullable=False, default='HUL', server_default="'HUL'")
    compteur_facture_hulio = Column(Integer,       nullable=False, default=1,     server_default='1')
