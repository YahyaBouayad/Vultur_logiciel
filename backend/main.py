import math
import os
from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from database import engine, Base
import models  # noqa: enregistre tous les modèles sur Base
from migrations_index import creer_index
from routes import produits, stock, clients, fournisseurs, bons_livraison, bons_commande, factures, relances, avoirs, paiements, auth, parametres, recettes, production, demandes_achat, hulio, inventaires, recherche

def run_migrations(engine):
    """Crée les tables puis applique les migrations inline (SQL spécifique PostgreSQL).

    Appelée à l'import du module, comme auparavant. Seul PostgreSQL exécute les
    migrations ; les autres dialectes (SQLite pour les tests) n'ont que create_all.
    """
    Base.metadata.create_all(bind=engine)
    if engine.dialect.name != "postgresql":
        return

    # Migrations inline — ajoute les colonnes manquantes sur les tables existantes
    with engine.connect() as _conn:
        _conn.execute(text("""
            CREATE TABLE IF NOT EXISTS parametres (
                id INTEGER PRIMARY KEY,
                compteur_facture INTEGER NOT NULL DEFAULT 1
            )
        """))
        _conn.execute(text("INSERT INTO parametres (id, compteur_facture) VALUES (1, 1) ON CONFLICT (id) DO NOTHING"))
        _conn.execute(text("ALTER TABLE produits ADD COLUMN IF NOT EXISTS alerte_ignoree BOOLEAN NOT NULL DEFAULT FALSE"))
        _conn.execute(text("ALTER TABLE clients ADD COLUMN IF NOT EXISTS type_client VARCHAR"))
        _conn.execute(text("UPDATE clients SET type_client = 'particulier' WHERE particulier = TRUE  AND type_client IS NULL"))
        _conn.execute(text("UPDATE clients SET type_client = 'pharmacie'   WHERE particulier = FALSE AND type_client IS NULL"))
        _conn.execute(text("ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS encaisse BOOLEAN NOT NULL DEFAULT FALSE"))
        _conn.execute(text("ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS mode_encaissement VARCHAR"))
        _conn.execute(text("ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS date_encaissement DATE"))
        _conn.execute(text("ALTER TABLE lignes_bon_commande ADD COLUMN IF NOT EXISTS remise NUMERIC(5,2) NOT NULL DEFAULT 0"))
        _conn.execute(text("ALTER TABLE bons_commande ADD COLUMN IF NOT EXISTS pdf_base64 TEXT"))
        _conn.execute(text("ALTER TABLE bons_commande ADD COLUMN IF NOT EXISTS tva_incluse BOOLEAN NOT NULL DEFAULT FALSE"))
        _conn.execute(text("ALTER TABLE factures ADD COLUMN IF NOT EXISTS tva_incluse BOOLEAN NOT NULL DEFAULT FALSE"))
        # Paramètres société — migration vers stockage BDD
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS nom VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS adresse VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS ville VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS telephone VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS email VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS ice VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS rc VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS tva NUMERIC(5,2) NOT NULL DEFAULT 20"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS delai_paiement INTEGER NOT NULL DEFAULT 30"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS devise VARCHAR NOT NULL DEFAULT 'MAD'"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS prefixe_facture VARCHAR NOT NULL DEFAULT 'FAC'"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS logo TEXT"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS signature TEXT"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS cachet TEXT"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS couleur_primaire VARCHAR NOT NULL DEFAULT '#0d2c6e'"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS couleur_accent VARCHAR NOT NULL DEFAULT '#f06020'"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS conditions_paiement TEXT"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS mentions_legales TEXT"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS pied_de_page TEXT"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS afficher_remise BOOLEAN NOT NULL DEFAULT TRUE"))
        _conn.execute(text("ALTER TABLE stock_mouvements ADD COLUMN IF NOT EXISTS notes VARCHAR"))
        _conn.execute(text("ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS rib VARCHAR"))
        # Comptes bancaires — remplacement de rib unique par rib_1/2/3
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS rib_1 VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS rib_1_label VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS rib_2 VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS rib_2_label VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS rib_3 VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS rib_3_label VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS rib_actif INTEGER NOT NULL DEFAULT 1"))
        # Migrer l'ancien champ rib vers rib_1 seulement si la colonne rib existe
        _conn.execute(text("""
            DO $$
            BEGIN
                IF EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_name = 'parametres' AND column_name = 'rib'
                ) THEN
                    UPDATE parametres SET rib_1 = rib WHERE rib IS NOT NULL AND rib_1 IS NULL;
                END IF;
            END $$;
        """))
        # Production module — nouvelles colonnes et tables
        _conn.execute(text("ALTER TABLE produits ADD COLUMN IF NOT EXISTS unite VARCHAR NOT NULL DEFAULT 'unité'"))
        _conn.execute(text("ALTER TABLE produits ADD COLUMN IF NOT EXISTS type_produit VARCHAR"))
        _conn.execute(text("ALTER TABLE produits ALTER COLUMN stock TYPE NUMERIC(12,3) USING stock::numeric"))
        _conn.execute(text("ALTER TABLE stock_mouvements ALTER COLUMN quantite TYPE NUMERIC(12,3) USING quantite::numeric"))
        _conn.execute(text("""
            CREATE TABLE IF NOT EXISTS recettes (
                id SERIAL PRIMARY KEY,
                produit_id INTEGER NOT NULL UNIQUE REFERENCES produits(id),
                quantite_produite NUMERIC(12,3) NOT NULL,
                notes TEXT
            )
        """))
        _conn.execute(text("""
            CREATE TABLE IF NOT EXISTS ordres_fabrication (
                id SERIAL PRIMARY KEY,
                recette_id INTEGER NOT NULL REFERENCES recettes(id),
                produit_id INTEGER NOT NULL REFERENCES produits(id),
                nombre_batches NUMERIC(12,3) NOT NULL,
                quantite_produite NUMERIC(12,3) NOT NULL,
                date DATE NOT NULL,
                notes TEXT
            )
        """))
        _conn.execute(text("""
            CREATE TABLE IF NOT EXISTS lignes_recette (
                id SERIAL PRIMARY KEY,
                recette_id INTEGER NOT NULL REFERENCES recettes(id) ON DELETE CASCADE,
                produit_id INTEGER NOT NULL REFERENCES produits(id),
                quantite NUMERIC(12,3) NOT NULL
            )
        """))
        _conn.execute(text("ALTER TABLE stock_mouvements ADD COLUMN IF NOT EXISTS ordre_fabrication_id INTEGER REFERENCES ordres_fabrication(id)"))
        _conn.execute(text("ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS quantite_reelle NUMERIC(12,3)"))
        _conn.execute(text("ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS perte NUMERIC(12,3) NOT NULL DEFAULT 0"))
        _conn.execute(text("ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS cout_production NUMERIC(12,2) NOT NULL DEFAULT 0"))
        _conn.execute(text("ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS cout_unitaire NUMERIC(12,4) NOT NULL DEFAULT 0"))
        # Remplir quantite_reelle pour les ordres existants (= quantite_produite, perte = 0)
        _conn.execute(text("UPDATE ordres_fabrication SET quantite_reelle = quantite_produite WHERE quantite_reelle IS NULL"))
        _conn.execute(text("ALTER TABLE ordres_fabrication ALTER COLUMN quantite_reelle SET NOT NULL"))
        # Paramètres d'affichage production
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS prod_afficher_cout BOOLEAN NOT NULL DEFAULT TRUE"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS prod_afficher_batches BOOLEAN NOT NULL DEFAULT TRUE"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS prod_afficher_stats BOOLEAN NOT NULL DEFAULT TRUE"))
        # Demandes d'achat — paramètres
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS prefixe_demande VARCHAR NOT NULL DEFAULT 'DA'"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS compteur_demande INTEGER NOT NULL DEFAULT 1"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS duree_archivage_demandes INTEGER NOT NULL DEFAULT 90"))
        # Demandes d'achat — tables
        _conn.execute(text("""
            CREATE TABLE IF NOT EXISTS demandes_achat (
                id SERIAL PRIMARY KEY,
                numero VARCHAR NOT NULL UNIQUE,
                fournisseur_id INTEGER NOT NULL REFERENCES fournisseurs(id),
                statut VARCHAR NOT NULL DEFAULT 'brouillon',
                date DATE NOT NULL,
                notes TEXT,
                bon_commande_id INTEGER REFERENCES bons_commande(id)
            )
        """))
        _conn.execute(text("ALTER TABLE demandes_achat ADD COLUMN IF NOT EXISTS tva_estimee BOOLEAN NOT NULL DEFAULT FALSE"))
        _conn.execute(text("""
            CREATE TABLE IF NOT EXISTS lignes_demande_achat (
                id SERIAL PRIMARY KEY,
                demande_id INTEGER NOT NULL REFERENCES demandes_achat(id) ON DELETE CASCADE,
                produit_id INTEGER NOT NULL REFERENCES produits(id),
                quantite_demandee NUMERIC(12,3) NOT NULL,
                quantite_confirmee NUMERIC(12,3),
                prix_unitaire NUMERIC(10,2) NOT NULL
            )
        """))
        # Suivi Hulio — tables traitements_hulio / livraisons_hulio créées par create_all
        _conn.execute(text("ALTER TABLE produits ADD COLUMN IF NOT EXISTS suivi_hulio BOOLEAN NOT NULL DEFAULT FALSE"))
        _conn.execute(text("ALTER TABLE stock_mouvements ADD COLUMN IF NOT EXISTS livraison_hulio_id INTEGER REFERENCES livraisons_hulio(id)"))
        # Factures Hulio (format ANAM) — table factures_hulio créée par create_all
        _conn.execute(text("ALTER TABLE factures ALTER COLUMN bon_livraison_id DROP NOT NULL"))
        _conn.execute(text("ALTER TABLE factures ADD COLUMN IF NOT EXISTS type_facture VARCHAR NOT NULL DEFAULT 'standard'"))
        _conn.execute(text("ALTER TABLE produits ADD COLUMN IF NOT EXISTS pbr NUMERIC(10,2)"))
        _conn.execute(text("ALTER TABLE clients ADD COLUMN IF NOT EXISTS nom_assure VARCHAR"))
        _conn.execute(text("ALTER TABLE clients ADD COLUMN IF NOT EXISTS immatriculation VARCHAR"))
        _conn.execute(text("ALTER TABLE clients ADD COLUMN IF NOT EXISTS numero_prise_en_charge VARCHAR"))
        for _col in ("nom", "adresse", "ville", "telephone", "fax", "inpe", "patente", "rc", "if", "cnss", "pharmacien", "ice", "rib"):
            _conn.execute(text(f"ALTER TABLE parametres ADD COLUMN IF NOT EXISTS officine_{_col} VARCHAR"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS officine_logo TEXT"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS tva_hulio NUMERIC(5,2) NOT NULL DEFAULT 0"))
        # Retenue Hulio à l'encaissement (% prélevé, non encaissé) : défaut + trace par paiement
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS retenue_hulio NUMERIC(5,2) NOT NULL DEFAULT 0"))
        _conn.execute(text("ALTER TABLE paiements ADD COLUMN IF NOT EXISTS retenue NUMERIC(12,2) NOT NULL DEFAULT 0"))
        _conn.execute(text("ALTER TABLE paiements ADD COLUMN IF NOT EXISTS taux_retenue NUMERIC(5,2)"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS prefixe_facture_hulio VARCHAR NOT NULL DEFAULT 'HUL'"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS compteur_facture_hulio INTEGER NOT NULL DEFAULT 1"))
        # Avoirs : choix de saisie HT/TTC (montant_ht reste stocké en HT) + compteur de numérotation verrouillé
        _conn.execute(text("ALTER TABLE avoirs ADD COLUMN IF NOT EXISTS saisie_ttc BOOLEAN NOT NULL DEFAULT FALSE"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS compteur_avoir INTEGER NOT NULL DEFAULT 1"))
        # Le compteur repart après le plus grand numéro AV-<année courante>-NNNN déjà en base
        _conn.execute(text("""
            UPDATE parametres SET compteur_avoir = GREATEST(compteur_avoir, COALESCE((
                SELECT MAX(CAST(SUBSTRING(numero FROM '^AV-[0-9]{4}-([0-9]+)$') AS INTEGER))
                FROM avoirs
                WHERE numero LIKE 'AV-' || EXTRACT(YEAR FROM CURRENT_DATE)::int || '-%'
            ), 0) + 1)
            WHERE id = 1
        """))
        # Taux de TVA figé par facture : les factures existantes prennent le taux global actuel
        # (Hulio : NULL, le taux est porté par le détail Hulio)
        _conn.execute(text("ALTER TABLE factures ADD COLUMN IF NOT EXISTS taux_tva NUMERIC(5,2)"))
        _conn.execute(text("""
            UPDATE factures SET taux_tva = (SELECT tva FROM parametres WHERE id = 1)
            WHERE taux_tva IS NULL AND type_facture <> 'hulio'
        """))
        # Avoirs saisis en TTC : montant tapé conservé (évite la perte du centime HT ↔ TTC)
        _conn.execute(text("ALTER TABLE avoirs ADD COLUMN IF NOT EXISTS montant_saisi NUMERIC(12,2)"))
        # Année du compteur d'avoirs : année courante s'il existe déjà un avoir de l'année, sinon NULL
        # (le premier avoir créé fixera l'année et repartira de 1 si besoin)
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS annee_compteur_avoir INTEGER"))
        _conn.execute(text("""
            UPDATE parametres SET annee_compteur_avoir = EXTRACT(YEAR FROM CURRENT_DATE)::int
            WHERE id = 1 AND annee_compteur_avoir IS NULL AND EXISTS (
                SELECT 1 FROM avoirs WHERE numero LIKE 'AV-' || EXTRACT(YEAR FROM CURRENT_DATE)::int || '-%'
            )
        """))
        # Inventaire & état du stock — tables inventaires / lignes_inventaire créées par create_all
        # Prix d'achat HT / coût de revient (mis à jour à la réception d'un BC et en fin de fabrication)
        _conn.execute(text("ALTER TABLE produits ADD COLUMN IF NOT EXISTS prix_achat NUMERIC(12,4)"))
        # Motif des mouvements (casse, péremption, inventaire...) et lien vers l'inventaire d'origine
        _conn.execute(text("ALTER TABLE stock_mouvements ADD COLUMN IF NOT EXISTS motif VARCHAR"))
        _conn.execute(text("ALTER TABLE stock_mouvements ADD COLUMN IF NOT EXISTS inventaire_id INTEGER REFERENCES inventaires(id)"))
        # Compteur de numérotation des inventaires (INV-année-NNN), même logique que les avoirs
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS compteur_inventaire INTEGER NOT NULL DEFAULT 1"))
        _conn.execute(text("ALTER TABLE parametres ADD COLUMN IF NOT EXISTS annee_compteur_inventaire INTEGER"))
        # Horodatage du comptage d'une ligne d'inventaire (stock théorique relu à la saisie)
        _conn.execute(text("ALTER TABLE lignes_inventaire ADD COLUMN IF NOT EXISTS date_comptage TIMESTAMP"))
        # Index de performance (clés étrangères et colonnes filtrées)
        creer_index(_conn)
        _conn.commit()


run_migrations(engine)

app = FastAPI(title="Vultur - Gestion d'entreprise", redirect_slashes=False)


def _json_fini(valeur):
    """Remplace récursivement les flottants non finis (NaN, ±Inf) par leur texte : interdits en JSON."""
    if isinstance(valeur, float) and not math.isfinite(valeur):
        return str(valeur)
    if isinstance(valeur, dict):
        return {k: _json_fini(v) for k, v in valeur.items()}
    if isinstance(valeur, (list, tuple)):
        return [_json_fini(v) for v in valeur]
    return valeur


@app.exception_handler(RequestValidationError)
async def erreur_validation(request: Request, exc: RequestValidationError) -> JSONResponse:
    """Même réponse 422 que le gestionnaire par défaut de FastAPI, mais une valeur saisie NaN / Inf
    (renvoyée dans `input`) ne fait plus échouer la sérialisation de la réponse (erreur 500)."""
    return JSONResponse(status_code=422, content={"detail": _json_fini(jsonable_encoder(exc.errors()))})


# Origines autorisées : variable CORS_ORIGINS (liste séparée par des virgules),
# valeurs locales par défaut si elle est absente.
_cors_origins = [
    o.strip()
    for o in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://localhost:5173").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(produits.router)
app.include_router(stock.router)
app.include_router(clients.router)
app.include_router(fournisseurs.router)
app.include_router(bons_livraison.router)
app.include_router(bons_commande.router)
app.include_router(factures.router)
app.include_router(relances.router)
app.include_router(avoirs.router)
app.include_router(paiements.router)
app.include_router(parametres.router)
app.include_router(recettes.router)
app.include_router(production.router)
app.include_router(demandes_achat.router)
app.include_router(hulio.router)
app.include_router(inventaires.router)
app.include_router(recherche.router)


@app.get("/")
def root():
    return {"message": "API Vultur opérationnelle"}
