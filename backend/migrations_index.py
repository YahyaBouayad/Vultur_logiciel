"""Index PostgreSQL sur les clés étrangères et les colonnes filtrées/triées.

PostgreSQL n'indexe pas automatiquement les clés étrangères : sans index, chaque
chargement de relation (lignes d'un bon, paiements d'une facture...) et chaque
suppression en cascade parcourt toute la table enfant.

Les noms suivent la convention SQLAlchemy `ix_<table>_<colonne>` : si un index a
déjà été créé par `index=True` dans un modèle, `IF NOT EXISTS` l'ignore, sans doublon.
Appeler après les migrations de colonnes (certaines colonnes sont ajoutées par ALTER TABLE).
"""
import logging
from sqlalchemy import text

logger = logging.getLogger(__name__)

# (table, colonne) — une entrée par index simple
INDEX = [
    # Factures et documents liés
    ("factures", "client_id"),
    ("factures", "statut"),
    ("factures", "bon_livraison_id"),
    ("factures", "type_facture"),
    ("factures", "date_emission"),
    ("paiements", "facture_id"),
    ("avoirs", "facture_id"),
    ("relances", "facture_id"),
    # Bons de livraison
    ("bons_livraison", "client_id"),
    ("bons_livraison", "statut"),
    ("bons_livraison", "date"),
    ("lignes_bon_livraison", "bon_livraison_id"),
    ("lignes_bon_livraison", "produit_id"),
    # Bons de commande
    ("bons_commande", "fournisseur_id"),
    ("bons_commande", "date"),
    ("lignes_bon_commande", "bon_commande_id"),
    ("lignes_bon_commande", "produit_id"),
    # Demandes d'achat
    ("demandes_achat", "fournisseur_id"),
    ("demandes_achat", "statut"),
    ("demandes_achat", "date"),
    ("demandes_achat", "bon_commande_id"),
    ("lignes_demande_achat", "demande_id"),
    ("lignes_demande_achat", "produit_id"),
    # Stock
    ("stock_mouvements", "produit_id"),
    ("stock_mouvements", "date"),
    ("stock_mouvements", "bon_livraison_id"),
    ("stock_mouvements", "ordre_fabrication_id"),
    ("stock_mouvements", "livraison_hulio_id"),
    ("stock_mouvements", "inventaire_id"),
    # Inventaires
    ("inventaires", "statut"),
    ("lignes_inventaire", "inventaire_id"),
    ("lignes_inventaire", "produit_id"),
    # Production
    ("ordres_fabrication", "recette_id"),
    ("ordres_fabrication", "produit_id"),
    ("ordres_fabrication", "date"),
    ("lignes_recette", "recette_id"),
    ("lignes_recette", "produit_id"),
    # Suivi Hulio
    ("traitements_hulio", "client_id"),
    ("traitements_hulio", "produit_id"),
    ("traitements_hulio", "statut"),
    ("livraisons_hulio", "traitement_id"),
    ("livraisons_hulio", "statut"),
    ("livraisons_hulio", "date_prevue"),
    ("factures_hulio", "traitement_id"),
    ("factures_hulio", "produit_id"),
]


def creer_index(conn) -> None:
    """Crée les index manquants (idempotent). `conn` : connexion SQLAlchemy ouverte.

    Chaque index est créé dans un SAVEPOINT : si une table ou une colonne n'existe pas
    (base ancienne, migration pas encore passée), l'erreur est journalisée et les autres
    index sont tout de même créés. La validation (commit) reste à la charge de l'appelant.
    """
    for table, colonne in INDEX:
        nom = f"ix_{table}_{colonne}"
        try:
            with conn.begin_nested():
                conn.execute(text(f'CREATE INDEX IF NOT EXISTS {nom} ON {table} ("{colonne}")'))
        except Exception as exc:  # noqa: BLE001 — un index manquant ne doit pas empêcher le démarrage
            logger.warning("Index %s non créé : %s", nom, exc)
