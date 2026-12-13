"""Tests API de bout en bout (FastAPI TestClient + SQLite).

Limites SQLite : `with_for_update()` est ignoré (pas de verrou de ligne), donc les accès
concurrents (numérotation, décrément de stock) ne sont pas testés ici.
"""
import datetime

import pytest

from models.produit import Produit

AUJOURDHUI = datetime.date.today().isoformat()
ANNEE = datetime.date.today().year


# ── Aides ───────────────────────────────────────────────────────────────────

def creer_client(client, auth, nom="Pharmacie Test"):
    r = client.post("/clients", json={"nom": nom, "type_client": "pharmacie"}, headers=auth)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def creer_produit(client, auth, stock=10, prix=100, ref="P-001"):
    r = client.post("/produits", json={"nom": f"Produit {ref}", "reference": ref, "stock": stock, "prix": prix},
                    headers=auth)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def creer_bl(client, auth, client_id, lignes):
    r = client.post("/bons-livraison", json={"client_id": client_id, "lignes": lignes}, headers=auth)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def changer_statut_bl(client, auth, bl_id, statut):
    return client.put(f"/bons-livraison/{bl_id}/statut", json={"statut": statut}, headers=auth)


def livrer(client, auth, bl_id):
    assert changer_statut_bl(client, auth, bl_id, "validé").status_code == 200
    r = changer_statut_bl(client, auth, bl_id, "livré")
    assert r.status_code == 200, r.text


def stock_produit(produit_id):
    from database import SessionLocal
    with SessionLocal() as db:
        return float(db.get(Produit, produit_id).stock)


def facture_livree(client, auth, prix=100, quantite=2, stock=10, tva_incluse=False, ref="P-001"):
    """Client + produit + BL livré + facture. Par défaut : 2 × 100 HT → 200 HT / 240 TTC."""
    cid = creer_client(client, auth)
    pid = creer_produit(client, auth, stock=stock, prix=prix, ref=ref)
    bl_id = creer_bl(client, auth, cid, [{"produit_id": pid, "quantite": quantite, "prix_unitaire": prix}])
    livrer(client, auth, bl_id)
    r = client.post("/factures", json={"bon_livraison_id": bl_id, "tva_incluse": tva_incluse}, headers=auth)
    assert r.status_code == 201, r.text
    return r.json(), pid, bl_id


def payer(client, auth, facture_id, montant):
    return client.post(f"/factures/{facture_id}/paiements",
                       json={"date": AUJOURDHUI, "montant": montant, "mode": "virement"}, headers=auth)


def avoir(client, auth, facture_id, montant, saisie_ttc=False):
    return client.post(f"/factures/{facture_id}/avoirs",
                       json={"date": AUJOURDHUI, "montant": montant, "saisie_ttc": saisie_ttc, "motif": "retour"},
                       headers=auth)


def statut_facture(client, auth, facture_id):
    r = client.get(f"/factures/{facture_id}", headers=auth)
    assert r.status_code == 200
    return r.json()["statut"]


def suivi(client, auth, facture_id):
    r = client.get("/suivi-paiements", headers=auth)
    assert r.status_code == 200, r.text
    return next(s for s in r.json() if s["facture_id"] == facture_id)


# ── Bons de livraison et stock ──────────────────────────────────────────────

def test_cycle_bl_decremente_le_stock(client, auth):
    cid = creer_client(client, auth)
    pid = creer_produit(client, auth, stock=10)
    bl_id = creer_bl(client, auth, cid, [{"produit_id": pid, "quantite": 3, "prix_unitaire": 100}])

    r = client.get(f"/bons-livraison/{bl_id}", headers=auth)
    assert r.json()["statut"] == "brouillon"

    # Transition interdite : brouillon → livré directement
    assert changer_statut_bl(client, auth, bl_id, "livré").status_code == 400

    assert changer_statut_bl(client, auth, bl_id, "validé").status_code == 200
    assert stock_produit(pid) == 10  # pas de mouvement à la validation
    r = changer_statut_bl(client, auth, bl_id, "livré")
    assert r.status_code == 200
    assert r.json()["statut"] == "livré"
    assert stock_produit(pid) == 7

    # Un BL livré ne peut plus être modifié ni supprimé
    assert client.delete(f"/bons-livraison/{bl_id}", headers=auth).status_code == 400


def test_bl_stock_insuffisant(client, auth):
    cid = creer_client(client, auth)
    pid = creer_produit(client, auth, stock=2)
    bl_id = creer_bl(client, auth, cid, [{"produit_id": pid, "quantite": 5, "prix_unitaire": 100}])
    assert changer_statut_bl(client, auth, bl_id, "validé").status_code == 200
    r = changer_statut_bl(client, auth, bl_id, "livré")
    assert r.status_code == 400
    assert "Stock insuffisant" in r.json()["detail"]
    assert stock_produit(pid) == 2
    assert client.get(f"/bons-livraison/{bl_id}", headers=auth).json()["statut"] == "validé"


def test_bl_stock_insuffisant_sur_2e_ligne_rien_n_est_decremente(client, auth):
    cid = creer_client(client, auth)
    p1 = creer_produit(client, auth, stock=10, ref="P-001")
    p2 = creer_produit(client, auth, stock=1, ref="P-002")
    bl_id = creer_bl(client, auth, cid, [
        {"produit_id": p1, "quantite": 4, "prix_unitaire": 10},
        {"produit_id": p2, "quantite": 3, "prix_unitaire": 10},
    ])
    changer_statut_bl(client, auth, bl_id, "validé")
    assert changer_statut_bl(client, auth, bl_id, "livré").status_code == 400
    # La 1re ligne avait été décrémentée en session, mais rien n'est commité
    assert stock_produit(p1) == 10
    assert stock_produit(p2) == 1


# ── Factures et paiements (TTC) ─────────────────────────────────────────────

def test_facture_montants_ttc(client, auth):
    f, _, _ = facture_livree(client, auth)
    assert f["montant_ht"] == 200.0
    assert f["montant_tva"] == 40.0
    assert f["montant_ttc"] == 240.0
    assert f["taux_tva"] == 20.0
    assert f["statut"] == "émise"
    assert f["numero"] == f"FAC-1/{str(ANNEE)[-2:]}"


def test_bl_deja_facture_refuse(client, auth):
    f, _, bl_id = facture_livree(client, auth)
    r = client.post("/factures", json={"bon_livraison_id": bl_id}, headers=auth)
    assert r.status_code == 400


def test_paiement_du_ttc_passe_la_facture_payee(client, auth):
    f, _, _ = facture_livree(client, auth)
    r = payer(client, auth, f["id"], 240)
    assert r.status_code == 201, r.text
    assert statut_facture(client, auth, f["id"]) == "payée"
    s = suivi(client, auth, f["id"])
    assert s["solde"] == 0.0 and s["montant_paye"] == 240.0


def test_paiement_ttc_facture_tva_incluse(client, auth):
    # Prix TTC : 2 × 120 = 240 TTC, 200 HT
    f, _, _ = facture_livree(client, auth, prix=120, tva_incluse=True)
    assert f["montant_ttc"] == 240.0 and f["montant_ht"] == 200.0
    assert payer(client, auth, f["id"], 240).status_code == 201
    assert statut_facture(client, auth, f["id"]) == "payée"


def test_paiement_superieur_au_solde_ttc_refuse(client, auth):
    f, _, _ = facture_livree(client, auth)
    r = payer(client, auth, f["id"], 240.02)  # au-delà de la tolérance de 0,01
    assert r.status_code == 400
    assert payer(client, auth, f["id"], 100).status_code == 201
    r = payer(client, auth, f["id"], 141)  # solde restant : 140
    assert r.status_code == 400
    assert statut_facture(client, auth, f["id"]) == "émise"


def test_paiement_montant_nul_ou_negatif_refuse(client, auth):
    f, _, _ = facture_livree(client, auth)
    assert payer(client, auth, f["id"], 0).status_code == 400
    assert payer(client, auth, f["id"], -10).status_code == 400


def test_paiement_tolerance_un_centime(client, auth):
    # 33,33 × 3 = 99,99 HT → TTC 119,988 → 119,99 affiché
    f, _, _ = facture_livree(client, auth, prix=33.33, quantite=3)
    assert f["montant_ttc"] == 119.99
    assert payer(client, auth, f["id"], 119.99).status_code == 201
    assert statut_facture(client, auth, f["id"]) == "payée"


def test_paiement_partiel_puis_suppression(client, auth):
    f, _, _ = facture_livree(client, auth)
    fid = f["id"]
    r1 = payer(client, auth, fid, 100)
    assert r1.status_code == 201
    assert statut_facture(client, auth, fid) == "émise"
    assert suivi(client, auth, fid)["solde"] == 140.0

    r2 = payer(client, auth, fid, 140)
    assert r2.status_code == 201
    assert statut_facture(client, auth, fid) == "payée"

    # Suppression du dernier paiement : la facture redevient émise
    assert client.delete(f"/paiements/{r2.json()['id']}", headers=auth).status_code == 204
    assert statut_facture(client, auth, fid) == "émise"
    assert suivi(client, auth, fid)["solde"] == 140.0

    # Suppression du paiement partiel : reste émise, solde = TTC complet
    assert client.delete(f"/paiements/{r1.json()['id']}", headers=auth).status_code == 204
    assert statut_facture(client, auth, fid) == "émise"
    s = suivi(client, auth, fid)
    assert s["solde"] == 240.0 and s["montant_paye"] == 0.0 and s["paiements"] == []


def test_paiement_sur_facture_annulee_refuse(client, auth):
    f, _, _ = facture_livree(client, auth)
    assert client.put(f"/factures/{f['id']}/statut", json={"statut": "annulée"}, headers=auth).status_code == 200
    assert payer(client, auth, f["id"], 10).status_code == 400


def test_bl_encaisse_puis_facture_paiement_converti_en_ttc(client, auth):
    # Décision métier : le montant encaissé sur un BL (brut des lignes, 2 × 100 = 200) est TTC.
    # La facture est donc forcée « TVA incluse » même si tva_incluse=False est envoyé :
    # TTC 200 (HT 166,67), le paiement converti de 200 la solde exactement.
    # (Ce test attendait auparavant un paiement de 240 = brut + TVA ; adapté à la décision.)
    cid = creer_client(client, auth)
    pid = creer_produit(client, auth)
    bl_id = creer_bl(client, auth, cid, [{"produit_id": pid, "quantite": 2, "prix_unitaire": 100}])
    livrer(client, auth, bl_id)
    r = client.put(f"/bons-livraison/{bl_id}/encaisser",
                   json={"mode_encaissement": "espèces", "date_encaissement": AUJOURDHUI}, headers=auth)
    assert r.status_code == 200
    r = client.post("/factures", json={"bon_livraison_id": bl_id, "tva_incluse": False}, headers=auth)
    assert r.status_code == 201
    f = r.json()
    assert f["statut"] == "payée"
    assert f["tva_incluse"] is True
    assert f["montant_ttc"] == 200.0 and f["montant_ht"] == 166.67
    s = suivi(client, auth, f["id"])
    assert s["montant_paye"] == 200.0
    assert [p["montant"] for p in s["paiements"]] == [200.0]
    assert s["solde"] == 0.0


# ── Avoirs ──────────────────────────────────────────────────────────────────

def test_avoir_saisi_ht(client, auth):
    f, _, _ = facture_livree(client, auth)
    r = avoir(client, auth, f["id"], 50, saisie_ttc=False)
    assert r.status_code == 201, r.text
    a = r.json()
    assert a["montant_ht"] == 50.0
    assert a["montant_ttc"] == 60.0
    assert a["montant_tva"] == 10.0
    assert a["saisie_ttc"] is False
    assert a["numero"] == f"AV-{ANNEE}-0001"


def test_avoir_saisi_ttc(client, auth):
    f, _, _ = facture_livree(client, auth)
    r = avoir(client, auth, f["id"], 60, saisie_ttc=True)
    assert r.status_code == 201, r.text
    a = r.json()
    assert a["montant_ht"] == 50.0  # stocké en HT
    assert a["montant_ttc"] == 60.0
    assert a["saisie_ttc"] is True

    # Arrondi : 100 TTC → 83,33 HT stocké, 100,00 TTC affiché
    r = avoir(client, auth, f["id"], 100, saisie_ttc=True)
    assert r.status_code == 201
    assert r.json()["montant_ht"] == 83.33
    assert r.json()["montant_ttc"] == 100.0


def test_avoir_plafond_ttc(client, auth):
    f, _, _ = facture_livree(client, auth)  # 240 TTC
    fid = f["id"]
    assert avoir(client, auth, fid, 241, saisie_ttc=True).status_code == 400
    assert avoir(client, auth, fid, 201, saisie_ttc=False).status_code == 400  # 241,20 TTC
    assert avoir(client, auth, fid, 0).status_code == 400

    # Plafond = montant dû − déjà payé : 240 − 200 = 40 TTC
    assert payer(client, auth, fid, 200).status_code == 201
    assert avoir(client, auth, fid, 41, saisie_ttc=True).status_code == 400
    r = avoir(client, auth, fid, 40, saisie_ttc=True)  # exactement le restant
    assert r.status_code == 201, r.text
    assert r.json()["montant_ht"] == 33.33

    # Plus rien de disponible
    assert avoir(client, auth, fid, 1).status_code == 400
    s = suivi(client, auth, fid)
    assert s["solde"] == 0.0


def test_avoir_plafond_atteint_en_ttc_exact(client, auth):
    # Facture 240 TTC : avoir HT 200 (= 240 TTC) accepté, couvre toute la facture
    f, _, _ = facture_livree(client, auth)
    r = avoir(client, auth, f["id"], 200, saisie_ttc=False)
    assert r.status_code == 201, r.text
    s = suivi(client, auth, f["id"])
    assert s["montant_ttc"] == 0.0 and s["solde"] == 0.0
    # Aucun paiement possible ensuite
    assert payer(client, auth, f["id"], 1).status_code == 400


def test_numerotation_avoirs_sans_doublon(client, auth):
    f, _, _ = facture_livree(client, auth, prix=1000, quantite=1)  # 1200 TTC
    fid = f["id"]
    ids, numeros = [], []
    for _ in range(3):
        r = avoir(client, auth, fid, 10)
        assert r.status_code == 201, r.text
        ids.append(r.json()["id"])
        numeros.append(r.json()["numero"])
    assert numeros == [f"AV-{ANNEE}-000{i}" for i in (1, 2, 3)]

    assert client.delete(f"/avoirs/{ids[1]}", headers=auth).status_code == 204

    r = avoir(client, auth, fid, 10)
    assert r.status_code == 201, r.text
    quatrieme = r.json()["numero"]
    assert quatrieme == f"AV-{ANNEE}-0004"  # le n° 2 supprimé n'est pas réattribué

    tous = [a["numero"] for a in client.get("/avoirs", headers=auth).json()]
    assert len(tous) == len(set(tous)) == 3


def test_numerotation_avoirs_apres_suppression_du_dernier(client, auth):
    f, _, _ = facture_livree(client, auth, prix=1000, quantite=1)
    fid = f["id"]
    r1 = avoir(client, auth, fid, 10)
    r2 = avoir(client, auth, fid, 10)
    assert client.delete(f"/avoirs/{r2.json()['id']}", headers=auth).status_code == 204
    r3 = avoir(client, auth, fid, 10)
    assert r3.status_code == 201
    # Compteur verrouillé : le n° 2 supprimé n'est pas réattribué
    assert r3.json()["numero"] == f"AV-{ANNEE}-0003"
    assert r1.json()["numero"] != r3.json()["numero"]


def test_avoir_sur_facture_annulee_refuse(client, auth):
    f, _, _ = facture_livree(client, auth)
    client.put(f"/factures/{f['id']}/statut", json={"statut": "annulée"}, headers=auth)
    assert avoir(client, auth, f["id"], 10).status_code == 400


# ── Suivi des paiements et impayés (TTC) ────────────────────────────────────

def test_suivi_et_impayes_coherents_en_ttc(client, auth):
    f, _, _ = facture_livree(client, auth)  # 200 HT / 240 TTC
    fid = f["id"]
    assert avoir(client, auth, fid, 50).status_code == 201       # 60 TTC
    assert payer(client, auth, fid, 100).status_code == 201

    s = suivi(client, auth, fid)
    assert s["montant_brut_ttc"] == 240.0
    assert s["total_avoirs_ttc"] == 60.0
    assert s["montant_ttc"] == 180.0     # net dû
    assert s["montant_ht"] == 150.0      # net HT
    assert s["montant_paye"] == 100.0
    assert s["solde"] == 80.0
    assert s["taux_tva"] == 20.0

    r = client.get("/factures/impayes", headers=auth)
    assert r.status_code == 200, r.text
    imp = next(i for i in r.json() if i["id"] == fid)
    assert imp["montant_ht"] == 200.0
    assert imp["montant_ttc"] == 240.0
    assert imp["total_avoirs_ttc"] == 60.0
    assert imp["montant_paye"] == 100.0
    assert imp["solde"] == 80.0
    # Cohérence entre les deux écrans
    assert imp["solde"] == s["solde"]
    assert imp["montant_ttc"] - imp["total_avoirs_ttc"] - imp["montant_paye"] == pytest.approx(imp["solde"])

    # Solde réglé : la facture disparaît des impayés
    assert payer(client, auth, fid, 80).status_code == 201
    ids = [i["id"] for i in client.get("/factures/impayes", headers=auth).json()]
    assert fid not in ids
    assert suivi(client, auth, fid)["statut"] == "payée"


def test_impayes_exclut_facture_couverte_par_avoir(client, auth):
    f, _, _ = facture_livree(client, auth)
    assert avoir(client, auth, f["id"], 240, saisie_ttc=True).status_code == 201
    ids = [i["id"] for i in client.get("/factures/impayes", headers=auth).json()]
    assert f["id"] not in ids


def test_suivi_exclut_factures_annulees(client, auth):
    f, _, _ = facture_livree(client, auth)
    client.put(f"/factures/{f['id']}/statut", json={"statut": "annulée"}, headers=auth)
    ids = [s["facture_id"] for s in client.get("/suivi-paiements", headers=auth).json()]
    assert f["id"] not in ids


# ── Annulation de facture ───────────────────────────────────────────────────

def test_annulation_facture_reintegre_le_stock(client, auth):
    f, pid, bl_id = facture_livree(client, auth, quantite=3, stock=10)
    assert stock_produit(pid) == 7
    r = client.put(f"/factures/{f['id']}/statut", json={"statut": "annulée"}, headers=auth)
    assert r.status_code == 200, r.text
    assert r.json()["statut"] == "annulée"
    assert stock_produit(pid) == 10
    bl = client.get(f"/bons-livraison/{bl_id}", headers=auth).json()
    assert bl["statut"] == "validé"
    assert bl["facture_id"] is None  # la facture annulée ne bloque plus le BL

    # Une facture annulée ne peut plus changer de statut
    assert client.put(f"/factures/{f['id']}/statut", json={"statut": "émise"}, headers=auth).status_code == 400

    # Relivrer le BL redécrémente le stock et permet une nouvelle facture
    assert changer_statut_bl(client, auth, bl_id, "livré").status_code == 200
    assert stock_produit(pid) == 7
    assert client.post("/factures", json={"bon_livraison_id": bl_id}, headers=auth).status_code == 201


def test_annulation_refusee_si_paiement(client, auth):
    f, pid, _ = facture_livree(client, auth, quantite=3, stock=10)
    assert payer(client, auth, f["id"], 50).status_code == 201
    r = client.put(f"/factures/{f['id']}/statut", json={"statut": "annulée"}, headers=auth)
    assert r.status_code == 400
    assert stock_produit(pid) == 7


# ── Routes protégées ────────────────────────────────────────────────────────

ROUTES_PROTEGEES = [
    ("get", "/clients"),
    ("get", "/produits"),
    ("get", "/factures"),
    ("get", "/factures/impayes"),
    ("get", "/suivi-paiements"),
    ("get", "/avoirs"),
    ("get", "/bons-livraison"),
    ("get", "/parametres"),
    ("get", "/auth/me"),
    ("post", "/factures/1/paiements"),
    ("delete", "/paiements/1"),
    ("post", "/factures/1/avoirs"),
]


@pytest.mark.parametrize("methode,url", ROUTES_PROTEGEES)
def test_route_protegee_sans_token(client, methode, url):
    r = getattr(client, methode)(url)
    assert r.status_code in (401, 403), f"{methode.upper()} {url} → {r.status_code}"


@pytest.mark.parametrize("methode,url", ROUTES_PROTEGEES)
def test_route_protegee_token_invalide(client, utilisateur, methode, url):
    r = getattr(client, methode)(url, headers={"Authorization": "Bearer jeton.invalide.xyz"})
    assert r.status_code == 401


# ── Cas limites révélés par les tests ───────────────────────────────────────

def test_suppression_avoir_sur_facture_payee_rouvre_le_solde(client, auth):
    """Facture 240 TTC, avoir 40 TTC, paiement 200 → payée. Si l'avoir est supprimé,
    il reste 40 TTC à encaisser : la facture ne doit plus apparaître soldée."""
    f, _, _ = facture_livree(client, auth)
    fid = f["id"]
    a = avoir(client, auth, fid, 40, saisie_ttc=True)
    assert a.status_code == 201
    assert payer(client, auth, fid, 200).status_code == 201
    assert statut_facture(client, auth, fid) == "payée"

    assert client.delete(f"/avoirs/{a.json()['id']}", headers=auth).status_code == 204

    s = suivi(client, auth, fid)
    assert s["montant_ttc"] == 240.0
    assert s["solde"] == pytest.approx(40.0)
    assert s["statut"] == "émise"
    assert fid in [i["id"] for i in client.get("/factures/impayes", headers=auth).json()]


def test_numero_avoir_non_reattribue_apres_suppression_de_tous_les_avoirs(client, auth):
    f, _, _ = facture_livree(client, auth, prix=1000, quantite=1)
    r1 = avoir(client, auth, f["id"], 10)
    assert r1.json()["numero"] == f"AV-{ANNEE}-0001"
    assert client.delete(f"/avoirs/{r1.json()['id']}", headers=auth).status_code == 204
    r2 = avoir(client, auth, f["id"], 10)
    assert r2.status_code == 201
    assert r2.json()["numero"] != f"AV-{ANNEE}-0001"


# ── Recalcul du statut payée / émise ────────────────────────────────────────

def test_avoir_qui_solde_une_facture_partiellement_payee_la_passe_payee(client, auth):
    f, _, _ = facture_livree(client, auth)  # 240 TTC
    fid = f["id"]
    assert payer(client, auth, fid, 200).status_code == 201
    assert statut_facture(client, auth, fid) == "émise"
    assert avoir(client, auth, fid, 40, saisie_ttc=True).status_code == 201  # exactement le reste dû
    assert statut_facture(client, auth, fid) == "payée"
    s = suivi(client, auth, fid)
    assert s["solde"] == 0.0 and s["montant_ttc"] == 200.0 and s["montant_paye"] == 200.0


def test_avoir_sans_paiement_ne_passe_pas_payee(client, auth):
    # Règle : « payée » exige au moins un paiement ; un avoir total laisse la facture émise
    f, _, _ = facture_livree(client, auth)
    assert avoir(client, auth, f["id"], 240, saisie_ttc=True).status_code == 201
    assert statut_facture(client, auth, f["id"]) == "émise"


def test_suppression_avoir_ne_touche_pas_une_facture_payee_a_la_main(client, auth):
    f, _, _ = facture_livree(client, auth)
    fid = f["id"]
    a = avoir(client, auth, fid, 50)
    assert client.put(f"/factures/{fid}/statut", json={"statut": "payée"}, headers=auth).status_code == 200
    assert client.delete(f"/avoirs/{a.json()['id']}", headers=auth).status_code == 204
    assert statut_facture(client, auth, fid) == "payée"  # aucun paiement : marquée payée à la main


def test_changement_tva_incluse_refuse_si_ttc_net_inferieur_aux_paiements(client, auth):
    f, _, _ = facture_livree(client, auth)  # 200 HT → 240 TTC ; TVA incluse → 200 TTC
    fid = f["id"]
    assert payer(client, auth, fid, 210).status_code == 201
    r = client.put(f"/factures/{fid}", json={"tva_incluse": True}, headers=auth)
    assert r.status_code == 400, r.text
    g = client.get(f"/factures/{fid}", headers=auth).json()
    assert g["tva_incluse"] is False and g["montant_ttc"] == 240.0 and g["statut"] == "émise"


def test_changement_tva_incluse_qui_solde_la_facture_la_passe_payee(client, auth):
    f, _, _ = facture_livree(client, auth)
    fid = f["id"]
    assert payer(client, auth, fid, 200).status_code == 201
    r = client.put(f"/factures/{fid}", json={"tva_incluse": True}, headers=auth)
    assert r.status_code == 200, r.text
    assert r.json()["montant_ttc"] == 200.0
    assert r.json()["statut"] == "payée"


def _facture_hulio(client, auth, quantite=3, prix=100):
    """Client Hulio + produit suivi Hulio + traitement avec facture (TVA Hulio 0 % : TTC = qté × PPM)."""
    r = client.post("/clients", json={"nom": "Patient Hulio", "type_client": "hulio"}, headers=auth)
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    pid = creer_produit(client, auth, prix=prix, ref="HUL-1")
    assert client.put(f"/produits/{pid}", json={"suivi_hulio": True}, headers=auth).status_code == 200
    r = client.post("/hulio/traitements", json={
        "client_id": cid, "produit_id": pid, "date_debut": AUJOURDHUI, "nombre_boites": 6,
        "facture_quantite": quantite,
    }, headers=auth)
    assert r.status_code == 201, r.text
    return r.json()["factures"][0]["id"]


def test_modification_hulio_qui_solde_la_facture_la_passe_payee(client, auth):
    fid = _facture_hulio(client, auth, quantite=3, prix=100)  # 300 TTC
    assert payer(client, auth, fid, 200).status_code == 201
    assert statut_facture(client, auth, fid) == "émise"
    r = client.put(f"/hulio/factures/{fid}", json={"quantite": 2}, headers=auth)  # total 200 = déjà payé
    assert r.status_code == 200, r.text
    assert r.json()["statut"] == "payée"
    assert suivi(client, auth, fid)["solde"] == 0.0
    # Sous le déjà-encaissé : refusé
    fid2 = _facture_hulio_supplementaire(client, auth, fid)
    assert payer(client, auth, fid2, 150).status_code == 201
    assert client.put(f"/hulio/factures/{fid2}", json={"quantite": 1}, headers=auth).status_code == 400


def _facture_hulio_supplementaire(client, auth, fid):
    """Deuxième facture (2 boîtes) sur le même traitement que la facture `fid`."""
    from database import SessionLocal
    from models.hulio import FactureHulio
    with SessionLocal() as db:
        tid = db.query(FactureHulio.traitement_id).filter(FactureHulio.facture_id == fid).scalar()
    r = client.post(f"/hulio/traitements/{tid}/factures", json={"quantite": 2}, headers=auth)
    assert r.status_code == 201, r.text
    return max(f["id"] for f in r.json()["factures"])


# ── Taux de TVA figé par facture ────────────────────────────────────────────

def _changer_tva_globale(taux):
    from database import SessionLocal
    from models.parametre import Parametre
    with SessionLocal() as db:
        db.get(Parametre, 1).tva = taux
        db.commit()


def test_changement_tva_parametres_n_affecte_que_les_nouvelles_factures(client, auth):
    f, _, _ = facture_livree(client, auth)  # créée à 20 % : 240 TTC
    fid = f["id"]
    assert avoir(client, auth, fid, 50).status_code == 201  # 60 TTC
    _changer_tva_globale(10)

    g = client.get(f"/factures/{fid}", headers=auth).json()
    assert g["taux_tva"] == 20.0 and g["montant_ttc"] == 240.0
    s = suivi(client, auth, fid)
    assert s["taux_tva"] == 20.0 and s["montant_brut_ttc"] == 240.0
    assert s["total_avoirs_ttc"] == 60.0 and s["solde"] == 180.0
    imp = next(i for i in client.get("/factures/impayes", headers=auth).json() if i["id"] == fid)
    assert imp["montant_ttc"] == 240.0 and imp["solde"] == 180.0
    a = client.get(f"/factures/{fid}/avoirs", headers=auth).json()[0]
    assert a["taux_tva"] == 20.0 and a["montant_ttc"] == 60.0
    tous = client.get("/avoirs", headers=auth).json()
    assert tous[0]["facture_taux_tva"] == 20.0
    # Nouvel avoir converti au taux de la facture (20 %), pas au nouveau taux global
    r = avoir(client, auth, fid, 12, saisie_ttc=True)
    assert r.json()["montant_ht"] == 10.0
    # Paiement plafonné au solde calculé à 20 % : 240 − 72 = 168
    assert payer(client, auth, fid, 168.02).status_code == 400  # au-delà de la tolérance de 0,01
    assert payer(client, auth, fid, 168).status_code == 201
    assert statut_facture(client, auth, fid) == "payée"

    # Une nouvelle facture prend le nouveau taux
    cid = creer_client(client, auth, nom="Autre")
    pid = creer_produit(client, auth, ref="P-002")
    bl_id = creer_bl(client, auth, cid, [{"produit_id": pid, "quantite": 2, "prix_unitaire": 100}])
    livrer(client, auth, bl_id)
    n = client.post("/factures", json={"bon_livraison_id": bl_id}, headers=auth).json()
    assert n["taux_tva"] == 10.0 and n["montant_ttc"] == 220.0


def test_facture_sans_taux_fige_utilise_le_taux_global(client, auth):
    # Facture antérieure à la colonne (taux_tva NULL) : repli sur la TVA des Paramètres
    from database import SessionLocal
    from models.facture import Facture
    f, _, _ = facture_livree(client, auth)
    with SessionLocal() as db:
        db.get(Facture, f["id"]).taux_tva = None
        db.commit()
    _changer_tva_globale(10)
    g = client.get(f"/factures/{f['id']}", headers=auth).json()
    assert g["taux_tva"] == 10.0 and g["montant_ttc"] == 220.0


# ── Précision des avoirs saisis en TTC ──────────────────────────────────────

def test_avoir_saisi_ttc_conserve_le_montant_exact(client, auth):
    f, _, _ = facture_livree(client, auth)  # 240 TTC
    r = avoir(client, auth, f["id"], 100.05, saisie_ttc=True)
    assert r.status_code == 201, r.text
    a = r.json()
    assert a["montant_ht"] == 83.38          # HT arrondi stocké
    assert a["montant_ttc"] == 100.05        # et non 100,06 (83,38 × 1,2)
    assert a["montant_tva"] == pytest.approx(16.67)
    s = suivi(client, auth, f["id"])
    assert s["total_avoirs_ttc"] == 100.05
    assert s["montant_ttc"] == 139.95 and s["solde"] == 139.95


@pytest.mark.parametrize("ttc", [100.05, 100.11])
def test_annulation_totale_par_avoir_ttc_solde_exactement_nul(client, auth, ttc):
    # 100,11 TTC → 83,42 HT → 100,10 TTC recalculé : l'ancien calcul laissait 0,01 de solde
    f, _, _ = facture_livree(client, auth, prix=ttc, quantite=1, tva_incluse=True)
    assert f["montant_ttc"] == ttc
    r = avoir(client, auth, f["id"], ttc, saisie_ttc=True)
    assert r.status_code == 201, r.text
    assert r.json()["montant_ttc"] == ttc
    s = suivi(client, auth, f["id"])
    assert s["total_avoirs_ttc"] == ttc
    assert s["montant_ttc"] == 0.0
    assert s["solde"] == 0.0
    assert f["id"] not in [i["id"] for i in client.get("/factures/impayes", headers=auth).json()]
    assert payer(client, auth, f["id"], 0.02).status_code == 400


def test_plusieurs_petits_avoirs_solde_coherent(client, auth):
    f, _, _ = facture_livree(client, auth)  # 240 TTC
    fid = f["id"]
    montants = [33.35, 33.35, 33.35, 0.05, 100.11]
    for m in montants:
        assert avoir(client, auth, fid, m, saisie_ttc=True).status_code == 201
    assert avoir(client, auth, fid, 7, saisie_ttc=False).status_code == 201  # 8,40 TTC
    liste = client.get(f"/factures/{fid}/avoirs", headers=auth).json()
    somme_api = round(sum(a["montant_ttc"] for a in liste), 2)  # calcul du frontend (Factures.jsx)
    attendu = round(sum(montants) + 8.40, 2)
    assert somme_api == attendu == 208.61
    s = suivi(client, auth, fid)
    assert s["total_avoirs_ttc"] == somme_api
    assert s["montant_ttc"] == round(240 - attendu, 2) == 31.39
    assert s["solde"] == 31.39
    # Le solde affiché peut être réglé exactement
    assert payer(client, auth, fid, 31.39).status_code == 201
    assert statut_facture(client, auth, fid) == "payée"
    assert suivi(client, auth, fid)["solde"] == 0.0


# ── Numérotation des avoirs : changement d'année ────────────────────────────

def test_numerotation_avoirs_repart_a_1_au_changement_d_annee(client, auth, monkeypatch):
    import types
    import routes.avoirs as routes_avoirs

    f, _, _ = facture_livree(client, auth, prix=1000, quantite=1)
    fid = f["id"]
    assert avoir(client, auth, fid, 10).json()["numero"] == f"AV-{ANNEE}-0001"
    assert avoir(client, auth, fid, 10).json()["numero"] == f"AV-{ANNEE}-0002"

    class DateAnneeSuivante(datetime.date):
        @classmethod
        def today(cls):
            return cls(ANNEE + 1, 1, 3)

    monkeypatch.setattr(routes_avoirs, "datetime", types.SimpleNamespace(date=DateAnneeSuivante))
    r1 = avoir(client, auth, fid, 10)
    assert r1.json()["numero"] == f"AV-{ANNEE + 1}-0001"
    r2 = avoir(client, auth, fid, 10)
    assert r2.json()["numero"] == f"AV-{ANNEE + 1}-0002"
    # Tous les avoirs de la nouvelle année supprimés : pas de réattribution
    for r in (r1, r2):
        assert client.delete(f"/avoirs/{r.json()['id']}", headers=auth).status_code == 204
    assert avoir(client, auth, fid, 10).json()["numero"] == f"AV-{ANNEE + 1}-0003"

    from database import SessionLocal
    from models.parametre import Parametre
    with SessionLocal() as db:
        p = db.get(Parametre, 1)
        assert p.annee_compteur_avoir == ANNEE + 1 and p.compteur_avoir == 4


def test_numerotation_avoirs_compteur_jamais_sous_l_existant(client, auth):
    # Compteur remis en arrière (ex. restauration) : on repart après le plus grand numéro de l'année
    from database import SessionLocal
    from models.parametre import Parametre
    f, _, _ = facture_livree(client, auth, prix=1000, quantite=1)
    for _ in range(3):
        avoir(client, auth, f["id"], 10)
    with SessionLocal() as db:
        db.get(Parametre, 1).compteur_avoir = 1
        db.commit()
    assert avoir(client, auth, f["id"], 10).json()["numero"] == f"AV-{ANNEE}-0004"
