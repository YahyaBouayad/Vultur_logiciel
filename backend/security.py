from datetime import datetime, timedelta, timezone
import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from database import get_db
from models.utilisateur import Utilisateur
from dotenv import load_dotenv
import os

load_dotenv()

SECRET_KEY = os.getenv("SECRET_KEY")
if not SECRET_KEY:
    # Échec explicite au démarrage plutôt qu'une erreur obscure au premier login
    raise RuntimeError(
        "La variable d'environnement SECRET_KEY est absente ou vide : "
        "définissez-la (fichier .env ou docker-compose) avant de démarrer l'API."
    )

ALGORITHM = "HS256"
TOKEN_EXPIRE_HOURS = 12

# bcrypt ne prend en compte que les 72 premiers octets du mot de passe.
# passlib/bcrypt 4 tronquaient silencieusement ; bcrypt >= 5 lève une erreur.
# On tronque donc explicitement pour rester compatible avec les hash existants.
BCRYPT_MAX_BYTES = 72

bearer_scheme = HTTPBearer()


def _encoder_mot_de_passe(password: str) -> bytes:
    return password.encode("utf-8")[:BCRYPT_MAX_BYTES]


def hash_password(password: str) -> str:
    return bcrypt.hashpw(_encoder_mot_de_passe(password), bcrypt.gensalt()).decode("ascii")


def verify_password(plain: str, hashed: str) -> bool:
    # Compatible avec les hash "$2b$" générés auparavant par passlib
    if not plain or not hashed:
        return False
    try:
        return bcrypt.checkpw(_encoder_mot_de_passe(plain), hashed.encode("ascii"))
    except (ValueError, UnicodeEncodeError):
        # Hash mal formé en base : on refuse sans planter
        return False


def create_token(data: dict) -> str:
    payload = data.copy()
    payload["exp"] = datetime.now(timezone.utc) + timedelta(hours=TOKEN_EXPIRE_HOURS)
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme), db: Session = Depends(get_db)) -> Utilisateur:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Token invalide ou expiré",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        if user_id is None:
            raise credentials_exception
        user_id = int(user_id)
    except (jwt.PyJWTError, ValueError, TypeError):
        raise credentials_exception

    user = db.query(Utilisateur).filter(Utilisateur.id == user_id).first()
    if user is None:
        raise credentials_exception
    return user
