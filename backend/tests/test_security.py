"""Tests de security.py : hash bcrypt, compatibilité passlib, jetons JWT."""
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

import security
from security import ALGORITHM, SECRET_KEY, create_token, get_current_user, hash_password, verify_password

from .conftest import MOT_DE_PASSE

# Hash « $2b$12$ » généré hors de l'application (format identique à celui de passlib) pour
# le mot de passe MOT_DE_PASSE : simule un compte créé avant la migration passlib → bcrypt.
HASH_PREEXISTANT = "$2b$12$wdPHH3pVbSSjemSzOwqwY.hqowss3cfg8K7PqCMZiMipizOvGiGa."


# ── Mots de passe ───────────────────────────────────────────────────────────

def test_hash_puis_verification():
    h = hash_password("secret-123")
    assert h.startswith("$2b$")
    assert h != "secret-123"
    assert verify_password("secret-123", h)
    assert not verify_password("secret-124", h)


def test_hash_sale_differemment():
    assert hash_password("abc") != hash_password("abc")


def test_hash_preexistant_2b():
    assert verify_password(MOT_DE_PASSE, HASH_PREEXISTANT)
    assert not verify_password("mauvais", HASH_PREEXISTANT)


def test_hash_mal_forme_ou_vide_refuse_sans_planter():
    assert not verify_password("x", "pas-un-hash")
    assert not verify_password("x", "")
    assert not verify_password("", hash_password("x"))
    assert not verify_password("x", "$2b$12$é")  # caractère non ASCII dans le hash


def test_mot_de_passe_plus_de_72_octets():
    # bcrypt >= 5 lève une erreur au-delà de 72 octets : security.py tronque explicitement
    long_mdp = "é" * 50  # 100 octets en UTF-8
    h = hash_password(long_mdp)
    assert verify_password(long_mdp, h)


# ── Jetons ──────────────────────────────────────────────────────────────────

def _creds(token):
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)


def test_token_valide(db, utilisateur):
    token = create_token({"sub": str(utilisateur)})
    payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    assert payload["sub"] == str(utilisateur)
    assert "exp" in payload
    user = get_current_user(_creds(token), db)
    assert user.id == utilisateur


def _attendre_401(token, db):
    with pytest.raises(HTTPException) as exc:
        get_current_user(_creds(token), db)
    assert exc.value.status_code == 401


def test_token_expire(db, utilisateur):
    token = jwt.encode(
        {"sub": str(utilisateur), "exp": datetime.now(timezone.utc) - timedelta(minutes=1)},
        SECRET_KEY, algorithm=ALGORITHM,
    )
    _attendre_401(token, db)


def test_token_mauvaise_signature(db, utilisateur):
    token = jwt.encode(
        {"sub": str(utilisateur), "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
        "une-autre-cle-secrete-tout-aussi-longue-0123456789", algorithm=ALGORITHM,
    )
    _attendre_401(token, db)


def test_token_sans_sub_ou_sub_invalide(db, utilisateur):
    exp = datetime.now(timezone.utc) + timedelta(hours=1)
    _attendre_401(jwt.encode({"exp": exp}, SECRET_KEY, algorithm=ALGORITHM), db)
    _attendre_401(jwt.encode({"sub": "abc", "exp": exp}, SECRET_KEY, algorithm=ALGORITHM), db)


def test_token_utilisateur_inexistant(db, utilisateur):
    _attendre_401(create_token({"sub": "999999"}), db)


def test_token_illisible(db, utilisateur):
    _attendre_401("ceci.nest.pasunjwt", db)


def test_algorithme_none_refuse(db, utilisateur):
    token = jwt.encode({"sub": str(utilisateur)}, None, algorithm="none")
    _attendre_401(token, db)


# ── Via l'API ───────────────────────────────────────────────────────────────

def test_login_ok_et_me(client, utilisateur):
    r = client.post("/auth/login", json={"email": "test@vultur.ma", "mot_de_passe": MOT_DE_PASSE})
    assert r.status_code == 200
    token = r.json()["access_token"]
    r = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
    assert r.json()["email"] == "test@vultur.ma"


def test_login_mauvais_mot_de_passe(client, utilisateur):
    r = client.post("/auth/login", json={"email": "test@vultur.ma", "mot_de_passe": "faux"})
    assert r.status_code == 401
    r = client.post("/auth/login", json={"email": "inconnu@vultur.ma", "mot_de_passe": "faux"})
    assert r.status_code == 401


def test_login_avec_hash_preexistant(client, db):
    from models.utilisateur import Utilisateur
    db.add(Utilisateur(nom="Ancien", email="ancien@vultur.ma", mot_de_passe=HASH_PREEXISTANT))
    db.commit()
    r = client.post("/auth/login", json={"email": "ancien@vultur.ma", "mot_de_passe": MOT_DE_PASSE})
    assert r.status_code == 200


def test_api_token_expire_401(client, utilisateur):
    token = jwt.encode(
        {"sub": str(utilisateur), "exp": datetime.now(timezone.utc) - timedelta(seconds=5)},
        SECRET_KEY, algorithm=ALGORITHM,
    )
    r = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 401


def test_secret_key_definie():
    assert security.SECRET_KEY
