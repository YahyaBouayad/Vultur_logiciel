"""Tests unitaires de utils/calculs.py (fonctions pures, objets factices sans base)."""
from types import SimpleNamespace as NS

import pytest

from utils.calculs import (
    TOLERANCE,
    arrondi,
    ht_vers_ttc,
    montant_avoir_ht,
    montant_avoir_ttc,
    montant_brut_lignes,
    montant_ht_facture,
    montant_ttc_facture,
    montant_ttc_hulio,
    montants_facture,
    recalculer_statut,
    taux_tva_facture,
    total_avoirs_ttc,
    ttc_vers_ht,
)


# ── Fabriques d'objets factices ─────────────────────────────────────────────

def ligne(prix, qte, remise=0):
    return NS(prix_unitaire=prix, quantite=qte, remise=remise)


def facture_std(lignes, tva_incluse=False, avoirs=(), paiements=()):
    return NS(
        bon_livraison=NS(lignes=list(lignes)),
        hulio=None,
        tva_incluse=tva_incluse,
        avoirs=list(avoirs),
        paiements=list(paiements),
    )


def facture_hulio(ppm, quantite, taux_tva, avoirs=(), paiements=()):
    return NS(
        bon_livraison=None,
        hulio=NS(ppm=ppm, quantite=quantite, taux_tva=taux_tva),
        tva_incluse=False,
        avoirs=list(avoirs),
        paiements=list(paiements),
    )


def avoir(ht):
    return NS(montant_ht=ht)


def paiement(montant):
    return NS(montant=montant)


# ── Conversions TVA ─────────────────────────────────────────────────────────

def test_conversions_ht_ttc():
    assert ht_vers_ttc(100, 20) == pytest.approx(120)
    assert ttc_vers_ht(120, 20) == pytest.approx(100)
    # Taux nul ou absent : pas de conversion
    assert ht_vers_ttc(100, 0) == 100
    assert ht_vers_ttc(100, None) == 100
    assert ttc_vers_ht(100, None) == 100


def test_arrondi():
    assert arrondi(10.004) == 10.0
    assert arrondi(10.006) == 10.01
    assert arrondi("12.345678") == 12.35


# ── Facture standard ────────────────────────────────────────────────────────

def test_brut_lignes_avec_remise():
    # 100 × 2 × (1 − 10 %) + 50 × 1 = 230
    assert montant_brut_lignes([ligne(100, 2, 10), ligne(50, 1)]) == pytest.approx(230)
    # remise None traitée comme 0
    assert montant_brut_lignes([ligne(10, 3, None)]) == pytest.approx(30)


def test_facture_standard_tva_non_incluse():
    f = facture_std([ligne(100, 2)], tva_incluse=False)
    assert montant_ht_facture(f, 20) == pytest.approx(200)
    assert montant_ttc_facture(f, 20) == pytest.approx(240)
    m = montants_facture(f, 20)
    assert (m.ht, m.tva, m.ttc, m.taux_tva) == (200.0, 40.0, 240.0, 20.0)
    assert m.net_ttc == 240.0 and m.solde == 240.0 and m.paye == 0.0


def test_facture_standard_tva_incluse():
    # Les prix des lignes sont TTC : HT = 240 / 1,2 = 200
    f = facture_std([ligne(120, 2)], tva_incluse=True)
    m = montants_facture(f, 20)
    assert m.ttc == 240.0
    assert m.ht == 200.0
    assert m.tva == 40.0


def test_facture_standard_remise():
    f = facture_std([ligne(100, 3, 25)])  # 300 × 0,75 = 225 HT
    m = montants_facture(f, 20)
    assert m.ht == 225.0
    assert m.ttc == 270.0


def test_facture_standard_taux_zero():
    f = facture_std([ligne(99.99, 1)])
    for incluse in (False, True):
        f.tva_incluse = incluse
        m = montants_facture(f, 0)
        assert m.ht == m.ttc == 99.99
        assert m.tva == 0.0


def test_facture_sans_bl_ni_hulio():
    f = NS(bon_livraison=None, hulio=None, tva_incluse=False, avoirs=[], paiements=[])
    assert montant_ht_facture(f, 20) == 0.0
    assert montant_ttc_facture(f, 20) == 0.0


def test_arrondi_facture_centimes():
    # 33,33 × 3 = 99,99 HT → TTC 119,988 → 119,99
    m = montants_facture(facture_std([ligne(33.33, 3)]), 20)
    assert m.ht == 99.99
    assert m.ttc == 119.99
    assert m.tva == 20.0  # arrondi(119,988 − 99,99)


# ── Facture Hulio ───────────────────────────────────────────────────────────

def test_facture_hulio_utilise_son_propre_taux():
    f = facture_hulio(ppm=150.50, quantite=3, taux_tva=7)
    assert montant_ttc_hulio(f.hulio) == pytest.approx(451.5)
    # Le taux global (20) est ignoré au profit du taux Hulio (7)
    assert taux_tva_facture(f, 20) == 7.0
    m = montants_facture(f, 20)
    assert m.ttc == 451.5
    assert m.ht == arrondi(451.5 / 1.07)
    assert m.taux_tva == 7.0


def test_facture_hulio_taux_zero():
    m = montants_facture(facture_hulio(ppm=1000, quantite=2, taux_tva=0), 20)
    assert m.ht == m.ttc == 2000.0


def test_facture_hulio_avoir_converti_au_taux_hulio():
    # Avoir HT 100 sur une facture Hulio à 7 % → 107 TTC (et non 120)
    m = montants_facture(facture_hulio(1000, 1, 7, avoirs=[avoir(100)]), 20)
    assert m.avoirs_ttc == 107.0
    assert m.net_ttc == 893.0


# ── Avoirs : conversion HT ↔ TTC ────────────────────────────────────────────

def test_avoir_saisi_ht():
    assert montant_avoir_ht(100, False, 20) == 100.0
    assert montant_avoir_ht(12.345, False, 20) == 12.35  # arrondi au centime


def test_avoir_saisi_ttc():
    assert montant_avoir_ht(120, True, 20) == 100.0
    # 100 TTC / 1,2 = 83,333… → 83,33 HT stocké
    assert montant_avoir_ht(100, True, 20) == 83.33
    # Taux 0 : HT = TTC
    assert montant_avoir_ht(100, True, 0) == 100.0


def test_avoir_ttc_aller_retour_arrondi():
    # 83,33 HT → 99,996 TTC → affiché 100,00 : l'aller-retour retombe sur le montant saisi
    ht = montant_avoir_ht(100, True, 20)
    assert arrondi(ht_vers_ttc(ht, 20)) == 100.0


@pytest.mark.parametrize("ttc", [0.01, 1, 9.99, 10, 33.33, 99.99, 100, 1234.56, 99999.99])
@pytest.mark.parametrize("taux", [0, 7, 10, 14, 20])
def test_avoir_ttc_aller_retour_ecart_max_un_centime(ttc, taux):
    ht = montant_avoir_ht(ttc, True, taux)
    assert abs(arrondi(ht_vers_ttc(ht, taux)) - ttc) <= TOLERANCE + 1e-9


# ── Net, solde, cas limites ─────────────────────────────────────────────────

def test_net_et_solde():
    # TTC 240 ; avoir 50 HT = 60 TTC ; paiement 100 → net 180, solde 80
    f = facture_std([ligne(100, 2)], avoirs=[avoir(50)], paiements=[paiement(100)])
    m = montants_facture(f, 20)
    assert m.avoirs_ht == 50.0 and m.avoirs_ttc == 60.0
    assert m.net_ht == 150.0 and m.net_ttc == 180.0
    assert m.paye == 100.0 and m.solde == 80.0


def test_avoirs_plus_paiements_egal_ttc_solde_nul():
    # TTC 120 ; avoir saisi 100 TTC (83,33 HT → 99,996 TTC) ; paiement 20 → solde 0
    f = facture_std([ligne(100, 1)], avoirs=[avoir(montant_avoir_ht(100, True, 20))], paiements=[paiement(20)])
    m = montants_facture(f, 20)
    assert m.net_ttc == 20.0
    assert m.solde == 0.0


def test_solde_tolerance_un_centime():
    # Un écart d'un centime d'arrondi laisse un solde de 0,01 : sous la tolérance
    f = facture_std([ligne(33.33, 3)], paiements=[paiement(119.98)])  # TTC 119,99
    m = montants_facture(f, 20)
    assert m.solde == pytest.approx(0.01)
    assert m.solde <= TOLERANCE


def test_solde_jamais_negatif():
    f = facture_std([ligne(100, 1)], paiements=[paiement(500)])
    assert montants_facture(f, 20).solde == 0.0


def test_net_jamais_negatif_si_avoirs_superieurs():
    f = facture_std([ligne(100, 1)], avoirs=[avoir(200)])
    m = montants_facture(f, 20)
    assert m.net_ht == 0.0 and m.net_ttc == 0.0 and m.solde == 0.0


def test_listes_explicites_prioritaires_sur_relations():
    f = facture_std([ligne(100, 1)], avoirs=[avoir(10)], paiements=[paiement(50)])
    m = montants_facture(f, 20, avoirs=[], paiements=[])
    assert m.avoirs_ht == 0.0 and m.paye == 0.0 and m.solde == 120.0


def test_valeurs_decimal_et_chaines():
    # Les colonnes Numeric reviennent en Decimal : les calculs doivent les accepter
    from decimal import Decimal
    f = facture_std([ligne(Decimal("19.90"), 5, Decimal("10"))], avoirs=[avoir(Decimal("10.00"))],
                    paiements=[paiement(Decimal("50.00"))])
    m = montants_facture(f, Decimal("20"))
    assert m.ht == 89.55          # 19,90 × 5 × 0,9
    assert m.ttc == 107.46
    assert m.net_ttc == 95.46     # 107,46 − 12,00
    assert m.solde == 45.46


# ── Taux de TVA figé par facture ────────────────────────────────────────────

def test_taux_fige_prioritaire_sur_le_taux_global():
    f = facture_std([ligne(100, 2)])
    f.taux_tva = 20
    assert taux_tva_facture(f, 10) == 20.0
    m = montants_facture(f, 10)  # le taux global (10) ne s'applique pas
    assert m.taux_tva == 20.0 and m.ttc == 240.0


def test_taux_fige_absent_repli_sur_le_taux_global():
    f = facture_std([ligne(100, 2)])
    f.taux_tva = None
    assert taux_tva_facture(f, 10) == 10.0
    assert montants_facture(f, 10).ttc == 220.0


def test_taux_fige_a_zero_n_est_pas_remplace():
    f = facture_std([ligne(100, 1)])
    f.taux_tva = 0
    assert montants_facture(f, 20).ttc == 100.0


# ── Avoirs : TTC exact si saisi en TTC ──────────────────────────────────────

def avoir_saisi(montant, saisie_ttc, taux=20):
    return NS(montant_ht=montant_avoir_ht(montant, saisie_ttc, taux), saisie_ttc=saisie_ttc, montant_saisi=montant)


def test_avoir_saisi_ttc_garde_le_montant_tape():
    a = avoir_saisi(100.05, True)
    assert a.montant_ht == 83.38
    assert montant_avoir_ttc(a, 20) == 100.05  # et non arrondi(83,38 × 1,2) = 100,06


def test_avoir_saisi_ht_ttc_recalcule():
    assert montant_avoir_ttc(avoir_saisi(50, False), 20) == 60.0


def test_ancien_avoir_ttc_sans_montant_saisi():
    a = NS(montant_ht=83.38, saisie_ttc=True, montant_saisi=None)
    assert montant_avoir_ttc(a, 20) == 100.06


def test_total_avoirs_ttc_somme_des_ttc_arrondis():
    # 3 avoirs HT de 0,04 : TTC 0,048 → 0,05 chacun → 0,15 (et non arrondi(0,12 × 1,2) = 0,14)
    avoirs = [avoir(0.04)] * 3
    assert total_avoirs_ttc(avoirs, 20) == 0.15
    assert montants_facture(facture_std([ligne(100, 1)], avoirs=avoirs), 20).avoirs_ttc == 0.15


def test_annulation_totale_par_avoir_ttc_solde_nul():
    for ttc in (100.05, 100.11):
        f = facture_std([ligne(ttc, 1)], tva_incluse=True, avoirs=[avoir_saisi(ttc, True)])
        m = montants_facture(f, 20)
        assert m.ttc == ttc and m.avoirs_ttc == ttc
        assert m.net_ttc == 0.0 and m.solde == 0.0


# ── Recalcul du statut ──────────────────────────────────────────────────────

def _f(statut, paiements=(), avoirs=()):
    f = facture_std([ligne(100, 2)], avoirs=avoirs, paiements=paiements)  # 240 TTC
    f.statut = statut
    return f


def test_statut_emise_soldee_passe_payee():
    assert recalculer_statut(_f("émise", [paiement(240)]), 20) == "payée"
    assert recalculer_statut(_f("émise", [paiement(239.99)]), 20) == "payée"  # tolérance 0,01
    assert recalculer_statut(_f("émise", [paiement(200)], [avoir(33.34)]), 20) == "payée"


def test_statut_emise_non_soldee_reste_emise():
    assert recalculer_statut(_f("émise", [paiement(239.98)]), 20) == "émise"
    # Soldée par avoirs seuls, sans paiement : reste émise
    assert recalculer_statut(_f("émise", [], [avoir(200)]), 20) == "émise"


def test_statut_payee_avec_solde_redevient_emise():
    assert recalculer_statut(_f("payée", [paiement(200)]), 20) == "émise"


def test_statut_payee_a_la_main_sans_paiement_inchange():
    assert recalculer_statut(_f("payée"), 20) == "payée"
    # … sauf si on vient d'en supprimer le dernier paiement
    assert recalculer_statut(_f("payée"), 20, avait_des_paiements=True) == "émise"


def test_statut_annulee_jamais_modifiee():
    assert recalculer_statut(_f("annulée", [paiement(240)]), 20) == "annulée"
