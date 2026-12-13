"""Recherche globale (barre de recherche de l'en-tête) — LECTURE SEULE.

GET /recherche?q=... → [{ type, id, titre, sous_titre, url }]

- q de moins de 2 caractères (espaces retirés) → liste vide ;
- au plus 6 résultats par type ;
- noms (clients, fournisseurs, produits) comparés sans tenir compte de la casse ni des
  accents (normalisation côté Python : tables de référence de petite taille, colonnes
  légères seulement) ; numéros de documents comparés avec ILIKE ;
- pertinence simple : correspondance exacte, puis « commence par », puis « contient ».

Aucune écriture en base, aucune règle métier : les montants viennent des calculs partagés.
"""
import datetime
import re
import unicodedata
from typing import List, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

from database import get_db
from routes.demandes_achat import _get_duree as _duree_archivage_demandes
from models.avoir import Avoir
from models.bon_commande import BonCommande
from models.bon_livraison import BonLivraison
from models.client import Client
from models.demande_achat import DemandeAchat
from models.facture import Facture
from models.fournisseur import Fournisseur
from models.inventaire import Inventaire
from models.produit import Produit
from models.utilisateur import Utilisateur
from security import get_current_user
from utils.calculs import montant_ttc_facture, taux_tva_global

router = APIRouter(prefix="/recherche", tags=["Recherche"])

MAX_PAR_TYPE = 6
LONGUEUR_MIN = 2
# Nombre de candidats lus avant tri par pertinence (les documents sont triés ensuite)
_CANDIDATS = 50


class ResultatRecherche(BaseModel):
    type: str
    id: int
    titre: str
    sous_titre: Optional[str] = None
    url: str


# ── Aides ───────────────────────────────────────────────────────────────────

def normaliser(texte) -> str:
    """Minuscules, sans accents, espaces réduits."""
    if texte is None:
        return ""
    t = unicodedata.normalize("NFKD", str(texte))
    t = "".join(c for c in t if not unicodedata.combining(c))
    return " ".join(t.lower().split())


def _chiffres(texte) -> str:
    return re.sub(r"\D", "", str(texte or ""))


def _score(q_norm: str, *valeurs) -> Optional[int]:
    """0 = exact, 1 = commence par, 2 = contient ; None = aucune correspondance."""
    meilleur = None
    for v in valeurs:
        n = normaliser(v)
        if not n:
            continue
        if n == q_norm:
            s = 0
        elif n.startswith(q_norm):
            s = 1
        elif q_norm in n:
            s = 2
        else:
            continue
        if meilleur is None or s < meilleur:
            meilleur = s
    return meilleur


def _contient(colonne, q: str):
    """ILIKE '%q%' avec échappement des jokers saisis par l'utilisateur."""
    return colonne.icontains(q, autoescape=True)


def _numero_id(q: str) -> Optional[int]:
    """« 12 », « #12 », « BL 12 », « BL-12 », « BC12 », « N°12 » → 12."""
    m = re.fullmatch(r"(?:bl|bc|n°|no|n)?\s*[-#°]?\s*(\d{1,9})", q.strip().lower())
    return int(m.group(1)) if m else None


def _montant(v: float) -> str:
    """1234.5 → « 1 234,50 »."""
    return f"{v:,.2f}".replace(",", " ").replace(".", ",")


def _clients_correspondants(db: Session, q_norm: str, q_chiffres: str):
    """[(score, client)] des clients dont le nom / ICE / téléphone correspond."""
    res = []
    for c in db.query(Client.id, Client.nom, Client.ice, Client.telephone, Client.type_client).all():
        s = _score(q_norm, c.nom, c.ice)
        if s is None and len(q_chiffres) >= 4 and q_chiffres in _chiffres(c.telephone):
            s = 2
        if s is not None:
            res.append((s, c))
    res.sort(key=lambda x: (x[0], normaliser(x[1].nom)))
    return res


# ── Recherche par type ──────────────────────────────────────────────────────

def _chercher_clients(clients_trouves) -> List[ResultatRecherche]:
    out = []
    for _, c in clients_trouves[:MAX_PAR_TYPE]:
        details = [x for x in (c.ice and f"ICE {c.ice}", c.telephone) if x]
        if c.type_client == "hulio":
            out.append(ResultatRecherche(
                type="patient", id=c.id, titre=c.nom,
                sous_titre=" · ".join(["Patient Hulio", *details]),
                url=f"/suivi-hulio?patient={c.id}",
            ))
        else:
            out.append(ResultatRecherche(
                type="client", id=c.id, titre=c.nom,
                sous_titre=" · ".join(details) or None,
                url=f"/clients?ouvrir={c.id}",
            ))
    return out


def _chercher_factures(db: Session, q: str, q_norm: str, noms_clients: dict) -> List[ResultatRecherche]:
    ids_clients = list(noms_clients.keys())
    conditions = [_contient(Facture.numero, q)]
    if ids_clients:
        conditions.append(Facture.client_id.in_(ids_clients))
    factures = (
        db.query(Facture)
        .options(selectinload(Facture.bon_livraison).selectinload(BonLivraison.lignes),
                 selectinload(Facture.client))
        .filter(or_(*conditions))
        .order_by(Facture.date_emission.desc(), Facture.id.desc())
        .limit(_CANDIDATS)
        .all()
    )

    def rang(f):
        s = _score(q_norm, f.numero)
        return (s if s is not None else 3,)

    factures.sort(key=rang)  # tri stable : ordre chronologique conservé à pertinence égale
    tva = taux_tva_global(db)
    out = []
    for f in factures[:MAX_PAR_TYPE]:
        nom = f.client.nom if f.client else ""
        ttc = montant_ttc_facture(f, tva)
        sous = " · ".join(x for x in (nom, f"{_montant(ttc)} TTC", "annulée" if f.statut == "annulée" else None) if x)
        out.append(ResultatRecherche(type="facture", id=f.id, titre=f"Facture {f.numero}",
                                     sous_titre=sous, url=f"/factures?ouvrir={f.id}"))
    return out


def _chercher_bls(db: Session, q: str, noms_clients: dict) -> List[ResultatRecherche]:
    num = _numero_id(q)
    exact = db.get(BonLivraison, num) if num is not None else None
    ids_clients = list(noms_clients.keys())
    autres = []
    if ids_clients:
        autres = (
            db.query(BonLivraison)
            .options(selectinload(BonLivraison.client))
            .filter(BonLivraison.client_id.in_(ids_clients))
            .order_by(BonLivraison.date.desc(), BonLivraison.id.desc())
            .limit(MAX_PAR_TYPE)
            .all()
        )
    bls = ([exact] if exact else []) + [b for b in autres if not exact or b.id != exact.id]
    return [
        ResultatRecherche(type="bl", id=b.id, titre=f"BL n° {b.id}",
                          sous_titre=" · ".join(x for x in (b.client.nom if b.client else None, b.statut) if x),
                          url=f"/bons-livraison?ouvrir={b.id}")
        for b in bls[:MAX_PAR_TYPE]
    ]


def _chercher_avoirs(db: Session, q: str, q_norm: str) -> List[ResultatRecherche]:
    avoirs = (
        db.query(Avoir)
        .options(selectinload(Avoir.facture).selectinload(Facture.client))
        .filter(_contient(Avoir.numero, q))
        .order_by(Avoir.date.desc(), Avoir.id.desc())
        .limit(_CANDIDATS)
        .all()
    )
    avoirs.sort(key=lambda a: _score(q_norm, a.numero) if _score(q_norm, a.numero) is not None else 3)
    out = []
    for a in avoirs[:MAX_PAR_TYPE]:
        f = a.facture
        sous = " · ".join(x for x in (f and f.client and f.client.nom, f and f"Facture {f.numero}") if x)
        out.append(ResultatRecherche(type="avoir", id=a.id, titre=f"Avoir {a.numero}",
                                     sous_titre=sous or None, url=f"/avoirs?ouvrir={a.id}"))
    return out


def _chercher_fournisseurs(db: Session, q_norm: str, q_chiffres: str):
    res = []
    for f in db.query(Fournisseur.id, Fournisseur.nom, Fournisseur.ice, Fournisseur.telephone).all():
        s = _score(q_norm, f.nom, f.ice)
        if s is None and len(q_chiffres) >= 4 and q_chiffres in _chiffres(f.telephone):
            s = 2
        if s is not None:
            res.append((s, f))
    res.sort(key=lambda x: (x[0], normaliser(x[1].nom)))
    return res


def _resultats_fournisseurs(trouves) -> List[ResultatRecherche]:
    out = []
    for _, f in trouves[:MAX_PAR_TYPE]:
        details = [x for x in (f.ice and f"ICE {f.ice}", f.telephone) if x]
        out.append(ResultatRecherche(type="fournisseur", id=f.id, titre=f.nom,
                                     sous_titre=" · ".join(details) or None,
                                     url=f"/fournisseurs?ouvrir={f.id}"))
    return out


def _chercher_produits(db: Session, q_norm: str) -> List[ResultatRecherche]:
    res = []
    for p in db.query(Produit.id, Produit.nom, Produit.reference, Produit.stock, Produit.unite).all():
        s_ref = _score(q_norm, p.reference)
        s_nom = _score(q_norm, p.nom)
        if s_ref is None and s_nom is None:
            continue
        # Référence exacte en tête, puis nom exact, puis le reste
        s = min(x for x in (s_ref, s_nom) if x is not None)
        res.append((0 if s_ref == 0 else s + 1, p))
    res.sort(key=lambda x: (x[0], normaliser(x[1].nom)))
    out = []
    for _, p in res[:MAX_PAR_TYPE]:
        stock = float(p.stock or 0)
        stock_txt = f"{stock:g}".replace(".", ",")
        out.append(ResultatRecherche(type="produit", id=p.id, titre=p.nom,
                                     sous_titre=f"Réf. {p.reference} · Stock : {stock_txt} {p.unite or ''}".strip(),
                                     url=f"/produits?ouvrir={p.id}"))
    return out


def _chercher_demandes(db: Session, q: str, q_norm: str) -> List[ResultatRecherche]:
    cutoff = datetime.date.today() - datetime.timedelta(days=_duree_archivage_demandes(db))
    demandes = (
        db.query(DemandeAchat)
        .options(selectinload(DemandeAchat.fournisseur))
        .filter(_contient(DemandeAchat.numero, q))
        # Même périmètre que la liste GET /demandes-achat : validées + non validées récentes
        # (une DA archivée ne pourrait pas être ouverte depuis la page)
        .filter((DemandeAchat.statut == "validée") | (DemandeAchat.date >= cutoff))
        .order_by(DemandeAchat.date.desc(), DemandeAchat.id.desc())
        .limit(_CANDIDATS)
        .all()
    )
    demandes.sort(key=lambda d: _score(q_norm, d.numero) if _score(q_norm, d.numero) is not None else 3)
    return [
        ResultatRecherche(type="demande_achat", id=d.id, titre=f"Demande d'achat {d.numero}",
                          sous_titre=" · ".join(x for x in (d.fournisseur.nom if d.fournisseur else None, d.statut) if x),
                          url=f"/demandes-achat?ouvrir={d.id}")
        for d in demandes[:MAX_PAR_TYPE]
    ]


def _chercher_bons_commande(db: Session, q: str) -> List[ResultatRecherche]:
    num = _numero_id(q)
    if num is None:
        return []
    bc = db.query(BonCommande).options(selectinload(BonCommande.fournisseur)).filter(BonCommande.id == num).first()
    if not bc:
        return []
    return [ResultatRecherche(type="bon_commande", id=bc.id, titre=f"Bon de commande n° {bc.id}",
                              sous_titre=" · ".join(x for x in (bc.fournisseur.nom if bc.fournisseur else None, bc.statut) if x),
                              url=f"/achats?ouvrir={bc.id}")]


def _chercher_inventaires(db: Session, q: str, q_norm: str) -> List[ResultatRecherche]:
    invs = (
        db.query(Inventaire.id, Inventaire.numero, Inventaire.statut, Inventaire.date_creation)
        .filter(_contient(Inventaire.numero, q))
        .order_by(Inventaire.date_creation.desc(), Inventaire.id.desc())
        .limit(_CANDIDATS)
        .all()
    )
    invs.sort(key=lambda i: _score(q_norm, i.numero) if _score(q_norm, i.numero) is not None else 3)
    statuts = {"en_cours": "en cours", "validé": "validé", "annulé": "annulé"}
    return [
        ResultatRecherche(type="inventaire", id=i.id, titre=f"Inventaire {i.numero}",
                          sous_titre=statuts.get(i.statut, i.statut),
                          url=f"/inventaire?ouvrir={i.id}")
        for i in invs[:MAX_PAR_TYPE]
    ]


# ── Route ───────────────────────────────────────────────────────────────────

@router.get("", response_model=List[ResultatRecherche])
def rechercher(q: str = "", db: Session = Depends(get_db), _: Utilisateur = Depends(get_current_user)):
    q = (q or "").strip()[:100]
    q_norm = normaliser(q)
    if len(q_norm) < LONGUEUR_MIN:
        return []
    q_chiffres = _chiffres(q)

    clients_trouves = _clients_correspondants(db, q_norm, q_chiffres)
    noms_clients = {c.id: c.nom for _, c in clients_trouves[:_CANDIDATS]}

    resultats: List[ResultatRecherche] = []
    resultats += _chercher_factures(db, q, q_norm, noms_clients)
    resultats += _chercher_bls(db, q, noms_clients)
    resultats += _chercher_avoirs(db, q, q_norm)
    resultats += _chercher_clients(clients_trouves)
    resultats += _resultats_fournisseurs(_chercher_fournisseurs(db, q_norm, q_chiffres))
    resultats += _chercher_produits(db, q_norm)
    resultats += _chercher_demandes(db, q, q_norm)
    resultats += _chercher_bons_commande(db, q)
    resultats += _chercher_inventaires(db, q, q_norm)
    return resultats
