"""Configuration commune des tests.

Les variables d'environnement doivent être définies AVANT tout import de `database`,
`security` ou `main` : database.py crée l'engine depuis DATABASE_URL à l'import, et
security.py exige SECRET_KEY. load_dotenv() ne remplace pas une variable déjà définie,
donc le fichier .env local (PostgreSQL) est ignoré pendant les tests.

Base SQLite dans un fichier temporaire : main.py n'exécute alors que create_all
(les migrations PostgreSQL sont ignorées, cf. run_migrations).
"""
import os
import sys
import tempfile

_TMP_DIR = tempfile.mkdtemp(prefix="vultur_tests_")
_DB_PATH = os.path.join(_TMP_DIR, "test.db").replace("\\", "/")
os.environ["DATABASE_URL"] = f"sqlite:///{_DB_PATH}"
os.environ["SECRET_KEY"] = "cle-secrete-de-test-uniquement-0123456789abcdef"

# Les modules applicatifs s'importent depuis backend/ (imports absolus « from database import ... »)
_BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from database import Base, SessionLocal, engine  # noqa: E402
import main  # noqa: E402  (crée les tables via run_migrations → create_all)
from models.parametre import Parametre  # noqa: E402
from models.utilisateur import Utilisateur  # noqa: E402
from security import hash_password  # noqa: E402

EMAIL = "test@vultur.ma"
MOT_DE_PASSE = "MotDePasse!2024"
# Hash calculé une seule fois (bcrypt coût 12 ≈ 0,25 s) : accélère la création des utilisateurs
_HASH_MDP = hash_password(MOT_DE_PASSE)
TAUX_TVA = 20


@pytest.fixture(autouse=True)
def base_propre():
    """Base vide à chaque test + ligne de paramètres (id=1, TVA 20 %).
    En production, la ligne id=1 est insérée par les migrations PostgreSQL."""
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        db.add(Parametre(id=1, compteur_facture=1, compteur_avoir=1, tva=TAUX_TVA))
        db.commit()
    yield


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def client():
    with TestClient(main.app) as c:
        yield c


@pytest.fixture
def utilisateur():
    """Utilisateur créé directement en base (mot de passe hashé bcrypt)."""
    with SessionLocal() as db:
        u = Utilisateur(nom="Testeur", email=EMAIL, mot_de_passe=_HASH_MDP)
        db.add(u)
        db.commit()
        db.refresh(u)
        return u.id


@pytest.fixture
def auth(client, utilisateur):
    """En-têtes d'authentification obtenus par un vrai login /auth/login."""
    r = client.post("/auth/login", json={"email": EMAIL, "mot_de_passe": MOT_DE_PASSE})
    assert r.status_code == 200, r.text
    token = r.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
