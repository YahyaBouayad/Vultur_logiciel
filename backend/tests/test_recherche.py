"""Tests de la recherche globale GET /recherche (lecture seule)."""
import datetime

import pytest

from database import SessionLocal
from models.avoir import Avoir
from models.bon_commande import BonCommande
from models.bon_livraison import BonLivraison, LigneBonLivraison
from models.client import Client
from models.demande_achat import DemandeAchat
from models.facture import Facture
from models.fournisseur import Fournisseur
from models.inventaire import Inventaire
from models.produit import Produit

AUJ = datetime.date.today()


@pytest.fixture
def donnees():
    """Jeu de données couvrant tous les types ; renvoie les ids."""
    with SessionLocal() as db:
        cli = Client(nom="Pharmacie Étoile", type_client="pharmacie", ice="001234567000089", telephone="0522 11 22 33")
        pat = Client(nom="Patient Bénali", type_client="hulio", telephone="0661 00 00 00")
        autre = Client(nom="Clinique Zénith", type_client="clinique")
        four = Fournisseur(nom="Laboratoire Orion", ice="009999999000011", telephone="0537 44 55 66")
        prod = Produit(nom="Seringue stérile", reference="SER-010", stock=42, prix=10, unite="unité")
        prod2 = Produit(nom="Compresse", reference="SER-0101", stock=5, prix=2, unite="boîte")
        db.add_all([cli, pat, autre, four, prod, prod2])
        db.flush()
        bl = BonLivraison(client_id=cli.id, date=AUJ, statut="livré")
        db.add(bl)
        db.flush()
        db.add(LigneBonLivraison(bon_livraison_id=bl.id, produit_id=prod.id, quantite=10, prix_unitaire=100, remise=0))
        fac = Facture(numero="FAC-0007/26", bon_livraison_id=bl.id, client_id=cli.id, date_emission=AUJ,
                      statut="émise", tva_incluse=False, taux_tva=20)
        db.add(fac)
        db.flush()
        av = Avoir(facture_id=fac.id, numero="AV-2026-0003", date=AUJ, montant_ht=50, motif="retour")
        bc = BonCommande(fournisseur_id=four.id, date=AUJ, statut="brouillon")
        da = DemandeAchat(numero="DA-0042", fournisseur_id=four.id, date=AUJ, statut="brouillon")
        inv = Inventaire(numero="INV-2026-005", statut="en_cours", perimetre="complet")
        db.add_all([av, bc, da, inv])
        db.commit()
        return {
            "client": cli.id, "patient": pat.id, "autre": autre.id, "fournisseur": four.id,
            "produit": prod.id, "produit2": prod2.id, "bl": bl.id, "facture": fac.id, "avoir": av.id,
            "bc": bc.id, "da": da.id, "inventaire": inv.id,
        }


def chercher(client, auth, q):
    r = client.get("/recherche", params={"q": q}, headers=auth)
    assert r.status_code == 200, r.text
    return r.json()


def du_type(res, t):
    return [x for x in res if x["type"] == t]


def test_auth_requise(client, donnees):
    assert client.get("/recherche", params={"q": "FAC"}).status_code == 401


@pytest.mark.parametrize("q", ["", " ", "a", " F "])
def test_q_court_vide(client, auth, donnees, q):
    assert chercher(client, auth, q) == []


def test_facture_par_numero(client, auth, donnees):
    res = chercher(client, auth, "fac-0007")
    f = du_type(res, "facture")
    assert len(f) == 1
    assert f[0]["id"] == donnees["facture"]
    assert f[0]["url"] == f"/factures?ouvrir={donnees['facture']}"
    assert "FAC-0007/26" in f[0]["titre"]
    # Client + montant TTC : 10 × 100 HT, TVA 20 % → 1 200,00
    assert "Pharmacie Étoile" in f[0]["sous_titre"]
    assert "1 200,00" in f[0]["sous_titre"]
    # Aucun autre type ne correspond à ce numéro
    assert {x["type"] for x in res} == {"facture"}


def test_client_sans_accent_et_casse(client, auth, donnees):
    res = chercher(client, auth, "etoile")
    c = du_type(res, "client")
    assert [x["id"] for x in c] == [donnees["client"]]
    assert c[0]["url"] == f"/clients?ouvrir={donnees['client']}"
    # Factures et BL du client trouvés par son nom
    assert [x["id"] for x in du_type(res, "facture")] == [donnees["facture"]]
    assert [x["id"] for x in du_type(res, "bl")] == [donnees["bl"]]
    # Pas de fuite : ni le patient, ni l'autre client, ni le fournisseur
    ids_clients = {x["id"] for x in res if x["type"] in ("client", "patient")}
    assert donnees["patient"] not in ids_clients and donnees["autre"] not in ids_clients
    assert du_type(res, "fournisseur") == []


def test_client_par_ice_et_telephone(client, auth, donnees):
    assert [x["id"] for x in du_type(chercher(client, auth, "001234567000089"), "client")] == [donnees["client"]]
    assert [x["id"] for x in du_type(chercher(client, auth, "0522112233"), "client")] == [donnees["client"]]


def test_patient_hulio(client, auth, donnees):
    res = chercher(client, auth, "BENALI")
    p = du_type(res, "patient")
    assert [x["id"] for x in p] == [donnees["patient"]]
    assert p[0]["url"] == f"/suivi-hulio?patient={donnees['patient']}"
    assert du_type(res, "client") == []


def test_fournisseur(client, auth, donnees):
    res = chercher(client, auth, "orion")
    f = du_type(res, "fournisseur")
    assert [x["id"] for x in f] == [donnees["fournisseur"]]
    assert f[0]["url"] == f"/fournisseurs?ouvrir={donnees['fournisseur']}"
    assert du_type(res, "client") == [] and du_type(res, "patient") == []


def test_produit_reference_exacte_en_premier(client, auth, donnees):
    res = chercher(client, auth, "ser-010")
    p = du_type(res, "produit")
    assert [x["id"] for x in p] == [donnees["produit"], donnees["produit2"]]
    assert p[0]["url"] == f"/produits?ouvrir={donnees['produit']}"
    assert "SER-010" in p[0]["sous_titre"] and "42" in p[0]["sous_titre"]


def test_produit_par_nom_sans_accent(client, auth, donnees):
    p = du_type(chercher(client, auth, "sterile"), "produit")
    assert [x["id"] for x in p] == [donnees["produit"]]


def test_bl_par_numero(client, auth, donnees):
    for q in (str(donnees["bl"]).rjust(2, "0"), f"BL {donnees['bl']}", f"BL-{donnees['bl']}"):
        b = du_type(chercher(client, auth, q), "bl")
        assert b and b[0]["id"] == donnees["bl"], q
        assert b[0]["url"] == f"/bons-livraison?ouvrir={donnees['bl']}"


def test_avoir(client, auth, donnees):
    res = chercher(client, auth, "AV-2026-0003")
    a = du_type(res, "avoir")
    assert [x["id"] for x in a] == [donnees["avoir"]]
    assert a[0]["url"] == f"/avoirs?ouvrir={donnees['avoir']}"
    assert {x["type"] for x in res} == {"avoir"}


def test_demande_achat(client, auth, donnees):
    res = chercher(client, auth, "da-0042")
    d = du_type(res, "demande_achat")
    assert [x["id"] for x in d] == [donnees["da"]]
    assert d[0]["url"] == f"/demandes-achat?ouvrir={donnees['da']}"


def test_demande_achat_archivee_exclue(client, auth, donnees):
    """Une DA non validée plus ancienne que la durée d'archivage (90 j par défaut) n'apparaît
    pas dans la liste /demandes-achat : la recherche ne doit pas la proposer non plus."""
    vieille = AUJ - datetime.timedelta(days=200)
    with SessionLocal() as db:
        arch = DemandeAchat(numero="DA-0900", fournisseur_id=donnees["fournisseur"], date=vieille, statut="envoyée")
        val = DemandeAchat(numero="DA-0901", fournisseur_id=donnees["fournisseur"], date=vieille, statut="validée")
        db.add_all([arch, val])
        db.commit()
        val_id = val.id
    d = du_type(chercher(client, auth, "DA-090"), "demande_achat")
    assert [x["id"] for x in d] == [val_id]


def test_bon_commande(client, auth, donnees):
    b = du_type(chercher(client, auth, f"BC {donnees['bc']}"), "bon_commande")
    assert [x["id"] for x in b] == [donnees["bc"]]
    assert b[0]["url"] == f"/achats?ouvrir={donnees['bc']}"


def test_inventaire(client, auth, donnees):
    res = chercher(client, auth, "inv-2026")
    i = du_type(res, "inventaire")
    assert [x["id"] for x in i] == [donnees["inventaire"]]
    assert i[0]["url"] == f"/inventaire?ouvrir={donnees['inventaire']}"


def test_au_plus_6_par_type(client, auth):
    with SessionLocal() as db:
        db.add_all([Client(nom=f"Pharmacie Lot {i}", type_client="pharmacie") for i in range(10)])
        db.commit()
    assert len(du_type(chercher(client, auth, "pharmacie lot"), "client")) == 6


def test_jokers_echappes(client, auth, donnees):
    # « %% » ne doit pas tout renvoyer (ILIKE échappé)
    assert chercher(client, auth, "%%") == []


def test_lecture_seule(client, auth, donnees):
    chercher(client, auth, "etoile")
    with SessionLocal() as db:
        assert db.query(Client).count() == 3
        assert db.query(Facture).count() == 1
        assert float(db.get(Produit, donnees["produit"]).stock) == 42
