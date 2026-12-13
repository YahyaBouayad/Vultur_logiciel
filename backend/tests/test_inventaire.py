"""Tests du module Inventaire & état du stock (FastAPI TestClient + SQLite).

Limites SQLite : `with_for_update()` est ignoré (pas de verrou de ligne), les accès
concurrents ne sont donc pas testés ici.
"""
import datetime
from zoneinfo import ZoneInfo

import pytest

from database import SessionLocal
from models.inventaire import LigneInventaire
from models.produit import Produit
from models.stock_mouvement import StockMouvement
from utils import fuseau

ANNEE = datetime.date.today().year


# ── Aides ───────────────────────────────────────────────────────────────────

def creer_produit(client, auth, ref, stock=10, prix=100, type_produit=None, unite="unité", prix_achat=None, nom=None):
    corps = {"nom": nom or f"Produit {ref}", "reference": ref, "stock": stock, "prix": prix,
             "type_produit": type_produit, "unite": unite}
    if prix_achat is not None:
        corps["prix_achat"] = prix_achat
    r = client.post("/produits", json=corps, headers=auth)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def stock_produit(produit_id):
    with SessionLocal() as db:
        return float(db.get(Produit, produit_id).stock)


def prix_achat_produit(produit_id):
    with SessionLocal() as db:
        p = db.get(Produit, produit_id)
        return float(p.prix_achat) if p.prix_achat is not None else None


def creer_inventaire(client, auth, **corps):
    corps.setdefault("perimetre", "complet")
    return client.post("/inventaires", json=corps, headers=auth)


def ligne_de(detail, produit_id):
    return next(l for l in detail["lignes"] if l["produit_id"] == produit_id)


def sauver(client, auth, inv_id, lignes):
    return client.put(f"/inventaires/{inv_id}/lignes", json=lignes, headers=auth)


def valider(client, auth, inv_id, non_comptes=None):
    corps = {"non_comptes": non_comptes} if non_comptes else None
    return client.post(f"/inventaires/{inv_id}/valider", json=corps, headers=auth)


def mouvement_passe(produit_id, sens, quantite, date):
    """Mouvement inséré directement en base avec une date donnée (UTC naïf)."""
    with SessionLocal() as db:
        db.add(StockMouvement(produit_id=produit_id, type=sens, quantite=quantite, date=date))
        db.commit()


def midi_local_utc(jour):
    """Midi heure locale de l'entreprise le jour donné, en UTC naïf (convention des mouvements)."""
    return fuseau.local_vers_utc_naif(datetime.datetime.combine(jour, datetime.time(12, 0)))


def dater_mouvements(date, **filtres):
    """Antidate les mouvements correspondant aux filtres (ex. produit_id=..., notes=...)."""
    with SessionLocal() as db:
        q = db.query(StockMouvement)
        for champ, valeur in filtres.items():
            q = q.filter(getattr(StockMouvement, champ) == valeur)
        n = 0
        for m in q.all():
            m.date = date
            n += 1
        db.commit()
        return n


def stock_au(client, auth, jour, produit_id):
    """Stock reconstitué d'un produit à la fin du jour (GET /stock/etat?date=)."""
    r = client.get("/stock/etat", params={"date": jour.isoformat()}, headers=auth)
    assert r.status_code == 200, r.text
    return next(l["stock"] for l in r.json()["lignes"] if l["produit_id"] == produit_id)


# ── Création ────────────────────────────────────────────────────────────────

def test_creation_inventaire_complet(client, auth):
    p1 = creer_produit(client, auth, "A", stock=10, prix=50, type_produit="Cosmétique", prix_achat=30)
    p2 = creer_produit(client, auth, "B", stock=3.5, prix=20, unite="kg")
    r = creer_inventaire(client, auth, notes="Fin d'année")
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["numero"] == f"INV-{ANNEE}-001"
    assert d["statut"] == "en_cours" and d["perimetre"] == "complet" and d["notes"] == "Fin d'année"
    assert d["comptage_aveugle"] is False and d["date_validation"] is None
    assert d["nb_lignes"] == 2 and d["nb_comptees"] == 0 and d["nb_ecarts"] == 0
    l1 = ligne_de(d, p1)
    assert l1["stock_theorique"] == 10 and l1["prix_vente"] == 50 and l1["prix_achat"] == 30
    assert l1["quantite_comptee"] is None and l1["ecart"] is None
    assert l1["reference"] == "A" and l1["type_produit"] == "Cosmétique" and l1["unite"] == "unité"
    l2 = ligne_de(d, p2)
    assert l2["stock_theorique"] == 3.5 and l2["prix_achat"] is None and l2["unite"] == "kg"
    # Tri : produits typés d'abord, sans type en dernier
    assert [l["produit_id"] for l in d["lignes"]] == [p1, p2]
    assert d["totaux"]["nb_lignes"] == 2 and d["totaux"]["ecart_net_vente"] == 0

    liste = client.get("/inventaires", headers=auth).json()
    assert len(liste) == 1 and liste[0]["numero"] == d["numero"] and liste[0]["nb_lignes"] == 2


def test_creation_par_type_et_par_selection(client, auth):
    p1 = creer_produit(client, auth, "A", type_produit="Cosmétique")
    p2 = creer_produit(client, auth, "B", type_produit="Cosmétique")
    p3 = creer_produit(client, auth, "C", type_produit="Dispositif médical classé 1")
    p4 = creer_produit(client, auth, "D")

    r = creer_inventaire(client, auth, perimetre="type", type_produit="Cosmétique")
    assert r.status_code == 201, r.text
    assert {l["produit_id"] for l in r.json()["lignes"]} == {p1, p2}
    assert r.json()["type_produit"] == "Cosmétique"

    r = creer_inventaire(client, auth, perimetre="selection", produit_ids=[p3, p4, p3])
    assert r.status_code == 201, r.text
    assert {l["produit_id"] for l in r.json()["lignes"]} == {p3, p4}

    # Périmètre incomplet ou invalide
    assert creer_inventaire(client, auth, perimetre="type").status_code == 400
    assert creer_inventaire(client, auth, perimetre="selection", produit_ids=[]).status_code == 400
    assert creer_inventaire(client, auth, perimetre="type", type_produit="Inexistant").status_code == 400
    assert creer_inventaire(client, auth, perimetre="tout").status_code == 400
    assert creer_inventaire(client, auth, perimetre="selection", produit_ids=[9999]).status_code == 404


def test_creation_refusee_si_produit_deja_en_cours(client, auth):
    p1 = creer_produit(client, auth, "A")
    p2 = creer_produit(client, auth, "B")
    r1 = creer_inventaire(client, auth, perimetre="selection", produit_ids=[p1])
    assert r1.status_code == 201
    r = creer_inventaire(client, auth, perimetre="complet")
    assert r.status_code == 400
    assert "Produit A" in r.json()["detail"] and r1.json()["numero"] in r.json()["detail"]
    # Produit non concerné : autorisé
    assert creer_inventaire(client, auth, perimetre="selection", produit_ids=[p2]).status_code == 201
    # Une fois le premier annulé, le produit est de nouveau disponible
    assert client.post(f"/inventaires/{r1.json()['id']}/annuler", headers=auth).status_code == 200
    assert creer_inventaire(client, auth, perimetre="selection", produit_ids=[p1]).status_code == 201


def test_numerotation_inventaires(client, auth):
    creer_produit(client, auth, "A")
    numeros = []
    for _ in range(3):
        r = creer_inventaire(client, auth)
        assert r.status_code == 201
        numeros.append(r.json()["numero"])
        # Supprimé aussitôt : le numéro n'est pas réattribué
        assert client.delete(f"/inventaires/{r.json()['id']}", headers=auth).status_code == 204
    assert numeros == [f"INV-{ANNEE}-001", f"INV-{ANNEE}-002", f"INV-{ANNEE}-003"]


def test_numerotation_inventaires_repart_a_1_au_changement_d_annee(client, auth, monkeypatch):
    import types
    import routes.inventaires as routes_inv

    creer_produit(client, auth, "A")
    r = creer_inventaire(client, auth)
    assert r.json()["numero"] == f"INV-{ANNEE}-001"
    client.post(f"/inventaires/{r.json()['id']}/annuler", headers=auth)

    class DateAnneeSuivante(datetime.date):
        @classmethod
        def today(cls):
            return cls(ANNEE + 1, 1, 3)

    monkeypatch.setattr(routes_inv, "datetime", types.SimpleNamespace(date=DateAnneeSuivante, datetime=datetime.datetime))
    assert creer_inventaire(client, auth).json()["numero"] == f"INV-{ANNEE + 1}-001"


# ── Comptage aveugle ────────────────────────────────────────────────────────

def test_comptage_aveugle_masque_theorique_et_ecarts(client, auth):
    p1 = creer_produit(client, auth, "A", stock=10, prix_achat=5)
    d = creer_inventaire(client, auth, comptage_aveugle=True).json()
    assert d["comptage_aveugle"] is True
    l = d["lignes"][0]
    assert l["stock_theorique"] is None and l["ecart"] is None
    assert l["ecart_valeur_vente"] is None and l["ecart_valeur_achat"] is None

    d = sauver(client, auth, d["id"], [{"ligne_id": l["id"], "quantite_comptee": 7}]).json()
    l = ligne_de(d, p1)
    assert l["quantite_comptee"] == 7
    assert l["stock_theorique"] is None and l["ecart"] is None and l["ecart_valeur_vente"] is None
    assert d["nb_ecarts"] is None and d["totaux"]["nb_ecarts"] is None
    assert d["totaux"]["gains_vente"] is None and d["totaux"]["pertes_vente"] is None
    assert d["nb_comptees"] == 1
    assert client.get("/inventaires", headers=auth).json()[0]["nb_ecarts"] is None

    # Après validation, tout est visible
    d = valider(client, auth, d["id"]).json()
    l = ligne_de(d, p1)
    assert l["stock_theorique"] == 10 and l["ecart"] == -3
    assert l["ecart_valeur_vente"] == -300 and l["ecart_valeur_achat"] == -15
    assert d["nb_ecarts"] == 1


# ── Sauvegarde des lignes ───────────────────────────────────────────────────

def test_sauvegarde_partielle_des_lignes(client, auth):
    p1 = creer_produit(client, auth, "A", stock=10, prix=100, prix_achat=60)
    p2 = creer_produit(client, auth, "B", stock=5, prix=10)
    d = creer_inventaire(client, auth).json()
    l1, l2 = ligne_de(d, p1), ligne_de(d, p2)

    r = sauver(client, auth, d["id"], [{"ligne_id": l1["id"], "quantite_comptee": 12, "notes": "Carton retrouvé"}])
    assert r.status_code == 200, r.text
    d = r.json()
    l = ligne_de(d, p1)
    assert l["quantite_comptee"] == 12 and l["ecart"] == 2 and l["notes"] == "Carton retrouvé"
    assert l["ecart_valeur_vente"] == 200 and l["ecart_valeur_achat"] == 120
    assert ligne_de(d, p2)["quantite_comptee"] is None
    assert d["nb_comptees"] == 1 and d["nb_ecarts"] == 1

    # Envoi du seul motif : la quantité déjà saisie est conservée
    d = sauver(client, auth, d["id"], [{"ligne_id": l2["id"], "quantite_comptee": 4, "motif": "casse"},
                                       {"ligne_id": l1["id"], "motif": "erreur_saisie"}]).json()
    assert ligne_de(d, p1)["quantite_comptee"] == 12 and ligne_de(d, p1)["motif"] == "erreur_saisie"
    assert ligne_de(d, p2)["motif"] == "casse" and ligne_de(d, p2)["ecart"] == -1
    t = d["totaux"]
    assert t["gains_vente"] == 200 and t["pertes_vente"] == -10 and t["ecart_net_vente"] == 190
    assert t["gains_achat"] == 120 and t["pertes_achat"] == 0 and t["ecart_net_achat"] == 120
    assert t["nb_comptees"] == 2 and t["nb_ecarts"] == 2

    # Remise à « non compté »
    d = sauver(client, auth, d["id"], [{"ligne_id": l2["id"], "quantite_comptee": None}]).json()
    assert ligne_de(d, p2)["quantite_comptee"] is None and ligne_de(d, p2)["ecart"] is None
    assert d["nb_comptees"] == 1


def test_sauvegarde_lignes_validations(client, auth):
    p1 = creer_produit(client, auth, "A")
    p2 = creer_produit(client, auth, "B")
    d1 = creer_inventaire(client, auth, perimetre="selection", produit_ids=[p1]).json()
    d2 = creer_inventaire(client, auth, perimetre="selection", produit_ids=[p2]).json()
    lid1 = d1["lignes"][0]["id"]
    lid2 = d2["lignes"][0]["id"]

    r = sauver(client, auth, d1["id"], [{"ligne_id": lid1, "quantite_comptee": -1}])
    assert r.status_code == 422
    r = sauver(client, auth, d1["id"], [{"ligne_id": lid1, "quantite_comptee": 1, "motif": "vol"}])
    assert r.status_code == 400 and f"Ligne {lid1}" in r.json()["detail"]
    r = sauver(client, auth, d1["id"], [{"ligne_id": lid2, "quantite_comptee": 1}])
    assert r.status_code == 400
    r = sauver(client, auth, d1["id"], [{"ligne_id": 99999, "quantite_comptee": 1}])
    assert r.status_code == 400
    # Rien n'a été enregistré (aucune ligne valide dans ces requêtes refusées)
    assert client.get(f"/inventaires/{d1['id']}", headers=auth).json()["lignes"][0]["quantite_comptee"] is None

    # Inventaire non en cours
    client.post(f"/inventaires/{d1['id']}/annuler", headers=auth)
    r = sauver(client, auth, d1["id"], [{"ligne_id": lid1, "quantite_comptee": 1}])
    assert r.status_code == 400
    assert sauver(client, auth, 99999, []).status_code == 404


# ── Validation ──────────────────────────────────────────────────────────────

def test_validation_refusee_s_il_reste_des_lignes_non_comptees(client, auth):
    p1 = creer_produit(client, auth, "A", stock=10)
    p2 = creer_produit(client, auth, "B", stock=5)
    d = creer_inventaire(client, auth).json()
    sauver(client, auth, d["id"], [{"ligne_id": ligne_de(d, p1)["id"], "quantite_comptee": 8}])

    r = valider(client, auth, d["id"])  # défaut : refuser
    assert r.status_code == 400 and "non comptée" in r.json()["detail"]
    assert valider(client, auth, d["id"], "refuser").status_code == 400
    assert valider(client, auth, d["id"], "n_importe_quoi").status_code == 400
    assert stock_produit(p1) == 10

    # Mode « inchange » : la ligne non comptée est considérée sans écart
    r = valider(client, auth, d["id"], "inchange")
    assert r.status_code == 200, r.text
    v = r.json()
    assert v["statut"] == "validé" and v["date_validation"] is not None
    assert stock_produit(p1) == 8 and stock_produit(p2) == 5
    with SessionLocal() as db:
        mvts = db.query(StockMouvement).filter(StockMouvement.inventaire_id == d["id"]).all()
        assert len(mvts) == 1 and mvts[0].produit_id == p1

    # Inventaire validé : plus de modification, d'annulation, de suppression ni de nouvelle validation
    assert valider(client, auth, d["id"], "inchange").status_code == 400
    assert client.post(f"/inventaires/{d['id']}/annuler", headers=auth).status_code == 400
    assert client.delete(f"/inventaires/{d['id']}", headers=auth).status_code == 400


def test_validation_cree_les_mouvements(client, auth):
    p1 = creer_produit(client, auth, "A", stock=10)
    p2 = creer_produit(client, auth, "B", stock=5)
    p3 = creer_produit(client, auth, "C", stock=7)
    d = creer_inventaire(client, auth).json()
    sauver(client, auth, d["id"], [
        {"ligne_id": ligne_de(d, p1)["id"], "quantite_comptee": 12},                    # +2, motif par défaut
        {"ligne_id": ligne_de(d, p2)["id"], "quantite_comptee": 3, "motif": "casse"},   # −2, motif casse
        {"ligne_id": ligne_de(d, p3)["id"], "quantite_comptee": 7},                     # sans écart
    ])
    r = valider(client, auth, d["id"], "refuser")
    assert r.status_code == 200, r.text
    assert stock_produit(p1) == 12 and stock_produit(p2) == 3 and stock_produit(p3) == 7

    r = client.get("/stock/mouvements", headers=auth)
    mvts = {m["produit_id"]: m for m in r.json() if m["inventaire_id"] == d["id"]}
    assert set(mvts) == {p1, p2}
    assert mvts[p1]["type"] == "entrée" and mvts[p1]["quantite"] == 2 and mvts[p1]["motif"] == "inventaire"
    assert mvts[p2]["type"] == "sortie" and mvts[p2]["quantite"] == 2 and mvts[p2]["motif"] == "casse"
    assert mvts[p1]["notes"] == f"Inventaire {d['numero']}"


def test_mouvement_avant_le_comptage_pas_de_double_comptage(client, auth):
    """Théorique 10 à la création ; un BL sort 3 (stock 7) ; on compte 7 → stock final 7 (et non 4)."""
    p1 = creer_produit(client, auth, "A", stock=10, prix=10)
    d = creer_inventaire(client, auth).json()
    lid = d["lignes"][0]["id"]
    assert d["lignes"][0]["stock_theorique"] == 10

    r = client.post("/clients", json={"nom": "Pharmacie", "type_client": "pharmacie"}, headers=auth)
    assert r.status_code == 201, r.text
    r = client.post("/bons-livraison", json={"client_id": r.json()["id"],
                                             "lignes": [{"produit_id": p1, "quantite": 3, "prix_unitaire": 10}]},
                    headers=auth)
    assert r.status_code == 201, r.text
    bl_id = r.json()["id"]
    for statut in ("validé", "livré"):
        assert client.put(f"/bons-livraison/{bl_id}/statut", json={"statut": statut}, headers=auth).status_code == 200
    assert stock_produit(p1) == 7
    # Ligne non comptée d'un inventaire en cours : le théorique affiché suit le stock courant
    assert client.get(f"/inventaires/{d['id']}", headers=auth).json()["lignes"][0]["stock_theorique"] == 7

    r = sauver(client, auth, d["id"], [{"ligne_id": lid, "quantite_comptee": 7}])
    assert r.status_code == 200, r.text
    l = r.json()["lignes"][0]
    assert l["stock_theorique"] == 7 and l["ecart"] == 0 and l["date_comptage"] is not None
    assert valider(client, auth, d["id"]).status_code == 200
    assert stock_produit(p1) == 7
    with SessionLocal() as db:
        assert db.query(StockMouvement).filter(StockMouvement.inventaire_id == d["id"]).count() == 0


def test_mouvement_apres_le_comptage_conserve(client, auth):
    p1 = creer_produit(client, auth, "A", stock=10)
    d = creer_inventaire(client, auth).json()
    lid = d["lignes"][0]["id"]
    # Comptage à 9 (écart −1 mesuré sur le stock courant 10)...
    l = sauver(client, auth, d["id"], [{"ligne_id": lid, "quantite_comptee": 9}]).json()["lignes"][0]
    assert l["stock_theorique"] == 10 and l["ecart"] == -1
    # ... puis sortie de 3 APRÈS le comptage : elle n'entre pas dans l'écart
    assert client.post("/stock/sortie", json={"produit_id": p1, "quantite": 3}, headers=auth).status_code == 201
    # Renvoyer la même quantité (autosave d'une note) ne relit pas le stock
    l = sauver(client, auth, d["id"], [{"ligne_id": lid, "quantite_comptee": 9, "notes": "ok"}]).json()["lignes"][0]
    assert l["stock_theorique"] == 10 and l["ecart"] == -1
    # Validation : 7 − 1 = 6 = compté (9) − sortie postérieure (3)
    assert valider(client, auth, d["id"]).status_code == 200
    assert stock_produit(p1) == 6


def test_modification_de_la_quantite_relit_le_stock(client, auth):
    p1 = creer_produit(client, auth, "A", stock=10)
    d = creer_inventaire(client, auth).json()
    lid = d["lignes"][0]["id"]
    l = sauver(client, auth, d["id"], [{"ligne_id": lid, "quantite_comptee": 9}]).json()["lignes"][0]
    premiere_date = l["date_comptage"]
    assert premiere_date is not None
    client.post("/stock/entree", json={"produit_id": p1, "quantite": 5}, headers=auth)  # stock 15
    # Recomptage (quantité modifiée) : théorique relu (15) et date mise à jour
    l = sauver(client, auth, d["id"], [{"ligne_id": lid, "quantite_comptee": 14}]).json()["lignes"][0]
    assert l["stock_theorique"] == 15 and l["ecart"] == -1 and l["date_comptage"] >= premiere_date
    # Remise à « non compté » : date effacée
    l = sauver(client, auth, d["id"], [{"ligne_id": lid, "quantite_comptee": None}]).json()["lignes"][0]
    assert l["quantite_comptee"] is None and l["date_comptage"] is None and l["ecart"] is None
    with SessionLocal() as db:
        assert db.get(LigneInventaire, lid).date_comptage is None


def test_comptage_aveugle_theorique_relu_mais_masque(client, auth):
    p1 = creer_produit(client, auth, "A", stock=10)
    d = creer_inventaire(client, auth, comptage_aveugle=True).json()
    lid = d["lignes"][0]["id"]
    client.post("/stock/sortie", json={"produit_id": p1, "quantite": 2}, headers=auth)  # stock 8
    l = sauver(client, auth, d["id"], [{"ligne_id": lid, "quantite_comptee": 8}]).json()["lignes"][0]
    assert l["stock_theorique"] is None and l["ecart"] is None and l["date_comptage"] is not None
    with SessionLocal() as db:
        assert float(db.get(LigneInventaire, lid).stock_theorique) == 8
    v = valider(client, auth, d["id"]).json()
    assert v["lignes"][0]["stock_theorique"] == 8 and v["lignes"][0]["ecart"] == 0
    assert stock_produit(p1) == 8


def test_validation_refusee_si_stock_deviendrait_negatif(client, auth):
    p1 = creer_produit(client, auth, "A", stock=10)
    p2 = creer_produit(client, auth, "B", stock=10)
    d = creer_inventaire(client, auth).json()
    # Comptage à 5 (écart −5), puis sortie de 8 APRÈS le comptage (stock 2) → 2 − 5 = −3 : refus
    sauver(client, auth, d["id"], [{"ligne_id": ligne_de(d, p1)["id"], "quantite_comptee": 5},
                                   {"ligne_id": ligne_de(d, p2)["id"], "quantite_comptee": 11}])
    client.post("/stock/sortie", json={"produit_id": p1, "quantite": 8}, headers=auth)
    r = valider(client, auth, d["id"])
    assert r.status_code == 400 and "négatif" in r.json()["detail"]
    # Transaction annulée : rien d'appliqué
    assert stock_produit(p1) == 2 and stock_produit(p2) == 10
    assert client.get(f"/inventaires/{d['id']}", headers=auth).json()["statut"] == "en_cours"
    with SessionLocal() as db:
        assert db.query(StockMouvement).filter(StockMouvement.inventaire_id == d["id"]).count() == 0


# ── Annulation et suppression ───────────────────────────────────────────────

def test_annulation_et_suppression(client, auth):
    p1 = creer_produit(client, auth, "A", stock=10)
    d = creer_inventaire(client, auth).json()
    sauver(client, auth, d["id"], [{"ligne_id": d["lignes"][0]["id"], "quantite_comptee": 2}])
    r = client.post(f"/inventaires/{d['id']}/annuler", headers=auth)
    assert r.status_code == 200 and r.json()["statut"] == "annulé"
    assert stock_produit(p1) == 10  # aucun mouvement
    assert client.post(f"/inventaires/{d['id']}/annuler", headers=auth).status_code == 400
    assert valider(client, auth, d["id"], "inchange").status_code == 400

    # Suppression d'un inventaire annulé, puis d'un inventaire en cours (lignes supprimées en cascade)
    assert client.delete(f"/inventaires/{d['id']}", headers=auth).status_code == 204
    assert client.get(f"/inventaires/{d['id']}", headers=auth).status_code == 404
    d2 = creer_inventaire(client, auth).json()
    assert client.delete(f"/inventaires/{d2['id']}", headers=auth).status_code == 204
    from models.inventaire import LigneInventaire
    with SessionLocal() as db:
        assert db.query(LigneInventaire).count() == 0
    assert client.get("/inventaires", headers=auth).json() == []
    assert client.delete("/inventaires/99999", headers=auth).status_code == 404


def test_produit_dans_un_inventaire_non_supprimable(client, auth):
    p1 = creer_produit(client, auth, "A")
    d = creer_inventaire(client, auth).json()
    r = client.delete(f"/produits/{p1}", headers=auth)
    assert r.status_code == 400
    assert d["numero"] in r.json()["detail"] and "annulés" in r.json()["detail"]
    # Inventaire annulé : toujours bloquant tant qu'il n'est pas supprimé
    client.post(f"/inventaires/{d['id']}/annuler", headers=auth)
    r = client.delete(f"/produits/{p1}", headers=auth)
    assert r.status_code == 400 and d["numero"] in r.json()["detail"]
    assert client.delete(f"/inventaires/{d['id']}", headers=auth).status_code == 204
    assert client.delete(f"/produits/{p1}", headers=auth).status_code == 204

    # Inventaire validé : historique, bloquant
    p2 = creer_produit(client, auth, "B")
    d2 = creer_inventaire(client, auth).json()
    sauver(client, auth, d2["id"], [{"ligne_id": d2["lignes"][0]["id"], "quantite_comptee": 10}])
    assert valider(client, auth, d2["id"]).status_code == 200
    r = client.delete(f"/produits/{p2}", headers=auth)
    assert r.status_code == 400 and d2["numero"] in r.json()["detail"] and "validé" in r.json()["detail"]


# ── État du stock ───────────────────────────────────────────────────────────

def test_etat_stock_totaux_et_groupes(client, auth):
    creer_produit(client, auth, "C1", nom="Crème", stock=10, prix=50, type_produit="Cosmétique", prix_achat=30)
    creer_produit(client, auth, "C2", nom="Baume", stock=2, prix=20.5, type_produit="Cosmétique")
    creer_produit(client, auth, "D1", nom="Attelle", stock=4, prix=100, type_produit="Dispositif médical classé 1",
                  prix_achat=60)
    creer_produit(client, auth, "M1", nom="Poudre", stock=3.5, prix=10, unite="kg", prix_achat=4.25)

    r = client.get("/stock/etat", headers=auth)
    assert r.status_code == 200, r.text
    e = r.json()
    assert e["date"] == fuseau.date_locale_du_jour().isoformat()  # date LOCALE par défaut
    assert "genere_le" in e
    # Tri : type puis nom, sans type en dernier
    assert [l["reference"] for l in e["lignes"]] == ["C2", "C1", "D1", "M1"]
    baume = e["lignes"][0]
    assert baume["valeur_vente"] == 41 and baume["prix_achat"] is None and baume["valeur_achat"] is None
    creme = e["lignes"][1]
    assert creme["valeur_vente"] == 500 and creme["valeur_achat"] == 300 and creme["unite"] == "unité"
    assert e["lignes"][3]["valeur_achat"] == 14.88  # 3,5 × 4,25 = 14,875 → arrondi

    groupes = {g["type_produit"]: g for g in e["par_type"]}
    assert [g["type_produit"] for g in e["par_type"]] == ["Cosmétique", "Dispositif médical classé 1", "Sans type"]
    assert groupes["Cosmétique"]["nb_produits"] == 2
    assert groupes["Cosmétique"]["quantites_par_unite"] == {"unité": 12}
    assert groupes["Cosmétique"]["valeur_vente"] == 541 and groupes["Cosmétique"]["valeur_achat"] == 300
    assert groupes["Sans type"]["quantites_par_unite"] == {"kg": 3.5}

    t = e["totaux"]
    assert t["nb_produits"] == 4
    assert t["quantites_par_unite"] == {"unité": 16, "kg": 3.5}
    assert t["valeur_vente"] == 976 and t["valeur_achat"] == 554.88
    assert t["nb_sans_prix_achat"] == 1


def test_etat_stock_filtres(client, auth):
    creer_produit(client, auth, "A", stock=0, type_produit="Cosmétique")
    creer_produit(client, auth, "B", stock=3, type_produit="Cosmétique")
    creer_produit(client, auth, "C", stock=50, type_produit="Cosmétique")
    pid_d = creer_produit(client, auth, "D", stock=1)
    client.put(f"/produits/{pid_d}", json={"alerte_ignoree": True}, headers=auth)

    refs = lambda params: [l["reference"] for l in client.get("/stock/etat", params=params, headers=auth).json()["lignes"]]
    assert refs({"type_produit": "Cosmétique"}) == ["A", "B", "C"]
    assert refs({"type_produit": "Sans type"}) == ["D"]
    assert refs({"exclure_zero": "true"}) == ["B", "C", "D"]
    # Alertes : stock ≤ 5 et alerte non ignorée
    assert refs({"alertes_seulement": "true"}) == ["A", "B"]
    assert refs({"alertes_seulement": "true", "exclure_zero": "true"}) == ["B"]
    e = client.get("/stock/etat", params={"type_produit": "Sans type"}, headers=auth).json()
    assert e["totaux"]["nb_produits"] == 1


def test_etat_stock_a_une_date_passee(client, auth):
    p1 = creer_produit(client, auth, "A", stock=0, prix=10, prix_achat=4)
    # Jours LOCAUX (fuseau de l'entreprise) ; mouvements à midi local, stockés en UTC naïf
    aujourdhui = fuseau.date_locale_du_jour()
    il_y_a_10j = aujourdhui - datetime.timedelta(days=10)
    il_y_a_5j = aujourdhui - datetime.timedelta(days=5)
    # Historique : +20 il y a 10 jours, −5 il y a 5 jours, +3 aujourd'hui (via l'API)
    mouvement_passe(p1, "entrée", 20, midi_local_utc(il_y_a_10j))
    mouvement_passe(p1, "sortie", 5, midi_local_utc(il_y_a_5j))
    with SessionLocal() as db:
        db.get(Produit, p1).stock = 15
        db.commit()
    assert client.post("/stock/entree", json={"produit_id": p1, "quantite": 3}, headers=auth).status_code == 201
    assert stock_produit(p1) == 18

    def stock_au(jour):
        r = client.get("/stock/etat", params={"date": jour.isoformat()}, headers=auth)
        assert r.status_code == 200, r.text
        assert r.json()["date"] == jour.isoformat()
        return r.json()["lignes"][0]

    assert stock_au(aujourdhui)["stock"] == 18
    assert stock_au(il_y_a_5j)["stock"] == 15                    # la sortie du jour est incluse (fin de journée)
    assert stock_au(il_y_a_5j - datetime.timedelta(days=1))["stock"] == 20
    assert stock_au(il_y_a_10j)["stock"] == 20
    ligne = stock_au(il_y_a_10j - datetime.timedelta(days=1))
    assert ligne["stock"] == 0 and ligne["valeur_vente"] == 0
    l = stock_au(il_y_a_5j - datetime.timedelta(days=2))
    assert l["valeur_vente"] == 200 and l["valeur_achat"] == 80
    # exclure_zero s'applique au stock reconstitué
    r = client.get("/stock/etat", params={"date": (il_y_a_10j - datetime.timedelta(days=1)).isoformat(),
                                          "exclure_zero": "true"}, headers=auth)
    assert r.json()["lignes"] == [] and r.json()["totaux"]["nb_produits"] == 0


# ── Prix d'achat ────────────────────────────────────────────────────────────

def test_prix_achat_produit_crud(client, auth):
    pid = creer_produit(client, auth, "A", prix_achat=12.3456)
    assert client.get(f"/produits/{pid}", headers=auth).json()["prix_achat"] == 12.3456
    r = client.put(f"/produits/{pid}", json={"prix_achat": 15}, headers=auth)
    assert r.status_code == 200 and r.json()["prix_achat"] == 15
    assert client.put(f"/produits/{pid}", json={"prix_achat": -1}, headers=auth).status_code == 422
    pid2 = creer_produit(client, auth, "B")
    assert client.get(f"/produits/{pid2}", headers=auth).json()["prix_achat"] is None


def _recevoir_bc(client, auth, lignes, tva_incluse=False):
    r = client.post("/fournisseurs", json={"nom": "Labo"}, headers=auth)
    assert r.status_code == 201, r.text
    r = client.post("/bons-commande", json={"fournisseur_id": r.json()["id"], "lignes": lignes,
                                            "tva_incluse": tva_incluse}, headers=auth)
    assert r.status_code == 201, r.text
    bc_id = r.json()["id"]
    for statut in ("envoyé", "reçu"):
        r = client.put(f"/bons-commande/{bc_id}/statut", json={"statut": statut}, headers=auth)
        assert r.status_code == 200, r.text


def test_prix_achat_mis_a_jour_a_la_reception_bc(client, auth):
    p1 = creer_produit(client, auth, "A", stock=0, prix_achat=1)
    p2 = creer_produit(client, auth, "B", stock=0)
    p3 = creer_produit(client, auth, "C", stock=0, prix_achat=7)
    _recevoir_bc(client, auth, [
        {"produit_id": p1, "quantite": 10, "prix_unitaire": 50, "remise": 10},  # 45 HT
        {"produit_id": p2, "quantite": 5, "prix_unitaire": 20},
        {"produit_id": p3, "quantite": 2, "prix_unitaire": 0},                  # gratuit : prix conservé
    ])
    assert prix_achat_produit(p1) == 45 and prix_achat_produit(p2) == 20 and prix_achat_produit(p3) == 7
    assert stock_produit(p1) == 10


def test_prix_achat_bc_tva_incluse_ramene_en_ht(client, auth):
    p1 = creer_produit(client, auth, "A", stock=0)
    # 120 TTC − 10 % = 108 TTC → 90 HT (TVA 20 %)
    _recevoir_bc(client, auth, [{"produit_id": p1, "quantite": 1, "prix_unitaire": 120, "remise": 10}],
                 tva_incluse=True)
    assert prix_achat_produit(p1) == 90


def test_prix_achat_produit_fini_apres_fabrication(client, auth):
    ing = creer_produit(client, auth, "ING", stock=100, prix=10, unite="kg")
    r = client.post("/recettes", json={"nom": "Crème finie", "reference": "FINI", "prix": 80,
                                       "quantite_produite": 4, "lignes": [{"produit_id": ing, "quantite": 2}]},
                    headers=auth)
    assert r.status_code == 201, r.text
    recette = r.json()
    fini = recette["produit_id"]
    r = client.post("/production", json={"recette_id": recette["id"], "nombre_batches": 1}, headers=auth)
    assert r.status_code == 201, r.text
    # Coût : 2 kg × 10 = 20 pour 4 unités → 5 l'unité
    assert r.json()["cout_unitaire"] == 5
    assert prix_achat_produit(fini) == 5


# ── Motif des mouvements manuels ────────────────────────────────────────────

def test_motif_sur_sortie_manuelle(client, auth):
    pid = creer_produit(client, auth, "A", stock=10)
    r = client.post("/stock/sortie", json={"produit_id": pid, "quantite": 2, "motif": "peremption", "notes": "Lot 12"},
                    headers=auth)
    assert r.status_code == 201, r.text
    assert r.json()["motif"] == "peremption" and r.json()["inventaire_id"] is None
    assert stock_produit(pid) == 8

    r = client.post("/stock/sortie", json={"produit_id": pid, "quantite": 1, "motif": "inconnu"}, headers=auth)
    assert r.status_code == 400
    assert stock_produit(pid) == 8

    # Sans motif : comportement inchangé
    r = client.post("/stock/entree", json={"produit_id": pid, "quantite": 1}, headers=auth)
    assert r.status_code == 201 and r.json()["motif"] is None
    hist = client.get(f"/stock/mouvements/{pid}", headers=auth).json()
    assert {m["motif"] for m in hist} == {"peremption", None, "inventaire"}  # + « Stock initial »


@pytest.mark.parametrize("methode,url", [
    ("get", "/inventaires"), ("post", "/inventaires"), ("get", "/inventaires/1"),
    ("put", "/inventaires/1/lignes"), ("post", "/inventaires/1/valider"),
    ("post", "/inventaires/1/annuler"), ("delete", "/inventaires/1"), ("get", "/stock/etat"),
])
def test_routes_inventaire_protegees(client, methode, url):
    r = getattr(client, methode)(url)
    assert r.status_code in (401, 403)


# ── Validation des quantités (NaN, Inf, bornes) ─────────────────────────────

def _put_brut(client, auth, url, corps_json):
    """Corps JSON envoyé tel quel (NaN / Infinity ne sont pas du JSON strict : httpx les refuse)."""
    return client.put(url, content=corps_json, headers={**auth, "Content-Type": "application/json"})


def _post_brut(client, auth, url, corps_json):
    return client.post(url, content=corps_json, headers={**auth, "Content-Type": "application/json"})


@pytest.mark.parametrize("valeur", ["NaN", "Infinity", "-Infinity", "1e309", "-1", "100000001"])
def test_quantite_comptee_invalide_refusee(client, auth, valeur):
    creer_produit(client, auth, "A", stock=10)
    d = creer_inventaire(client, auth).json()
    lid = d["lignes"][0]["id"]
    r = _put_brut(client, auth, f"/inventaires/{d['id']}/lignes", f'[{{"ligne_id": {lid}, "quantite_comptee": {valeur}}}]')
    assert r.status_code in (400, 422), r.text
    assert client.get(f"/inventaires/{d['id']}", headers=auth).json()["lignes"][0]["quantite_comptee"] is None


def test_quantite_comptee_bornes_acceptees(client, auth):
    creer_produit(client, auth, "A", stock=10)
    d = creer_inventaire(client, auth).json()
    lid = d["lignes"][0]["id"]
    for v in (0, 1e8):
        r = sauver(client, auth, d["id"], [{"ligne_id": lid, "quantite_comptee": v}])
        assert r.status_code == 200, r.text
        assert r.json()["lignes"][0]["quantite_comptee"] == v


@pytest.mark.parametrize("valeur", ["NaN", "Infinity", "-Infinity", "1e309", "0", "-2", "100000001"])
@pytest.mark.parametrize("sens", ["entree", "sortie"])
def test_quantite_mouvement_invalide_refusee(client, auth, valeur, sens):
    pid = creer_produit(client, auth, "A", stock=10)
    r = _post_brut(client, auth, f"/stock/{sens}", f'{{"produit_id": {pid}, "quantite": {valeur}}}')
    assert r.status_code in (400, 422), r.text
    assert stock_produit(pid) == 10


# ── Historique des mouvements et reconstitution à une date passée ───────────

def test_annulation_of_conserve_l_historique(client, auth):
    """L'annulation d'un ordre de fabrication garde les mouvements d'origine (détachés de l'ordre)
    et ajoute les mouvements inverses : la reconstitution à une date passée reste juste."""
    aujourdhui = fuseau.date_locale_du_jour()
    j10, j5 = aujourdhui - datetime.timedelta(days=10), aujourdhui - datetime.timedelta(days=5)
    ing = creer_produit(client, auth, "ING", stock=100, prix=10, unite="kg")
    r = client.post("/recettes", json={"nom": "Crème", "reference": "FINI", "prix": 80,
                                       "quantite_produite": 4, "lignes": [{"produit_id": ing, "quantite": 2}]},
                    headers=auth)
    assert r.status_code == 201, r.text
    recette = r.json()
    fini = recette["produit_id"]
    assert dater_mouvements(midi_local_utc(j10), produit_id=ing) == 1  # « Stock initial » de l'ingrédient

    r = client.post("/production", json={"recette_id": recette["id"], "nombre_batches": 1}, headers=auth)
    assert r.status_code == 201, r.text
    ordre_id = r.json()["id"]
    assert dater_mouvements(midi_local_utc(j5), ordre_fabrication_id=ordre_id) == 2
    assert stock_produit(ing) == 98 and stock_produit(fini) == 4

    assert client.delete(f"/production/{ordre_id}", headers=auth).status_code == 204
    assert stock_produit(ing) == 100 and stock_produit(fini) == 0
    assert client.get("/production", headers=auth).json() == []

    with SessionLocal() as db:
        mvts = db.query(StockMouvement).filter(StockMouvement.produit_id.in_([ing, fini])).all()
        # Stock initial + sortie d'origine + entrée inverse (ingrédient) ; entrée d'origine + sortie inverse (fini)
        assert len(mvts) == 5
        assert all(m.ordre_fabrication_id is None for m in mvts)
        assert sum(1 for m in mvts if m.notes and f"Annulation OF #{ordre_id}" in m.notes) == 4

    assert stock_au(client, auth, j10 - datetime.timedelta(days=1), ing) == 0
    assert stock_au(client, auth, j10, ing) == 100
    assert stock_au(client, auth, j5, ing) == 98      # la fabrication a bien eu lieu ce jour-là
    assert stock_au(client, auth, j5, fini) == 4
    assert stock_au(client, auth, aujourdhui, ing) == 100
    assert stock_au(client, auth, aujourdhui, fini) == 0


def test_stock_initial_trace_par_un_mouvement(client, auth):
    hier = fuseau.date_locale_du_jour() - datetime.timedelta(days=1)
    pid = creer_produit(client, auth, "A", stock=12.5)
    pid0 = creer_produit(client, auth, "B", stock=0)
    with SessionLocal() as db:
        mvts = db.query(StockMouvement).filter(StockMouvement.produit_id == pid).all()
        assert len(mvts) == 1
        m = mvts[0]
        assert m.type == "entrée" and float(m.quantite) == 12.5 and m.motif == "inventaire" and m.notes == "Stock initial"
        assert db.query(StockMouvement).filter(StockMouvement.produit_id == pid0).count() == 0
    # Avant la création, le produit n'avait pas de stock
    assert stock_au(client, auth, hier, pid) == 0
    assert stock_au(client, auth, fuseau.date_locale_du_jour(), pid) == 12.5


def test_correction_du_stock_depuis_la_fiche_produit(client, auth):
    aujourdhui = fuseau.date_locale_du_jour()
    j3 = aujourdhui - datetime.timedelta(days=3)
    pid = creer_produit(client, auth, "A", stock=10)
    dater_mouvements(midi_local_utc(j3 - datetime.timedelta(days=1)), produit_id=pid)

    r = client.put(f"/produits/{pid}", json={"stock": 7}, headers=auth)
    assert r.status_code == 200 and r.json()["stock"] == 7
    dater_mouvements(midi_local_utc(j3), produit_id=pid, notes="Correction depuis la fiche produit")
    r = client.put(f"/produits/{pid}", json={"stock": 9.5, "nom": "Renommé"}, headers=auth)
    assert r.status_code == 200 and r.json()["stock"] == 9.5 and r.json()["nom"] == "Renommé"
    # Stock inchangé (ou absent) : pas de mouvement
    assert client.put(f"/produits/{pid}", json={"stock": 9.5}, headers=auth).status_code == 200
    assert client.put(f"/produits/{pid}", json={"alerte_ignoree": True}, headers=auth).status_code == 200

    with SessionLocal() as db:
        corr = (db.query(StockMouvement)
                .filter(StockMouvement.produit_id == pid, StockMouvement.notes == "Correction depuis la fiche produit")
                .order_by(StockMouvement.id).all())
        assert [(m.type, float(m.quantite), m.motif) for m in corr] == [
            ("sortie", 3, "erreur_saisie"), ("entrée", 2.5, "erreur_saisie")]
    assert stock_produit(pid) == 9.5
    assert stock_au(client, auth, j3 - datetime.timedelta(days=2), pid) == 0
    assert stock_au(client, auth, j3 - datetime.timedelta(days=1), pid) == 10
    assert stock_au(client, auth, j3, pid) == 7
    assert stock_au(client, auth, aujourdhui, pid) == 9.5


# ── Fuseau horaire de l'entreprise ──────────────────────────────────────────

def _test_fin_de_jour_locale(client, auth, annee):
    """Mouvement à 23:30 UTC le 31/12 : compté dans le stock du 31/12 seulement si, en heure
    locale, il tombe encore le 31/12. L'offset est lu par zoneinfo (non codé en dur)."""
    tz = fuseau.TZ_ENTREPRISE
    instant = datetime.datetime(annee, 12, 31, 23, 30)  # UTC naïf
    local = instant.replace(tzinfo=datetime.timezone.utc).astimezone(tz)
    pid = creer_produit(client, auth, "A", stock=0)
    mouvement_passe(pid, "entrée", 5, instant)
    with SessionLocal() as db:
        db.get(Produit, pid).stock = 5
        db.commit()
    attendu = 5 if local.date() == datetime.date(annee, 12, 31) else 0
    assert stock_au(client, auth, datetime.date(annee, 12, 31), pid) == attendu
    assert stock_au(client, auth, datetime.date(annee + 1, 1, 1), pid) == 5
    return local


def test_etat_stock_fin_de_jour_en_heure_locale(client, auth):
    """Fuseau par défaut (Africa/Casablanca) sur un 31/12 où il est en avance sur UTC."""
    tz = fuseau.TZ_ENTREPRISE
    annee = next((a for a in range(2024, 2040)
                  if datetime.datetime(a, 12, 31, 23, 30, tzinfo=datetime.timezone.utc).astimezone(tz).utcoffset()
                  > datetime.timedelta(0)), None)
    if annee is None:
        pytest.skip(f"{fuseau.APP_TIMEZONE} n'est jamais en avance sur UTC un 31/12 (2024-2039)")
    local = _test_fin_de_jour_locale(client, auth, annee)
    assert local.date() == datetime.date(annee + 1, 1, 1)  # 00:30 le 01/01 en heure locale : non compté


@pytest.mark.parametrize("zone", ["Africa/Lagos", "Asia/Tokyo", "America/Sao_Paulo", "UTC"])
def test_etat_stock_fin_de_jour_selon_le_fuseau(client, auth, monkeypatch, zone):
    monkeypatch.setattr(fuseau, "TZ_ENTREPRISE", ZoneInfo(zone))
    _test_fin_de_jour_locale(client, auth, 2026)


def test_etat_stock_date_par_defaut_locale(client, auth, monkeypatch):
    monkeypatch.setattr(fuseau, "TZ_ENTREPRISE", ZoneInfo("Pacific/Kiritimati"))  # UTC+14
    attendu = datetime.datetime.now(ZoneInfo("Pacific/Kiritimati")).date().isoformat()
    assert client.get("/stock/etat", headers=auth).json()["date"] == attendu
