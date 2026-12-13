"""Calculs de montants (factures, avoirs, paiements) — source unique de vérité.

Règles :
- Facture standard : montant brut des lignes du BL = Σ prix_unitaire × quantité × (1 − remise/100).
    · tva_incluse = False : brut = HT,  TTC = HT × (1 + taux/100)
    · tva_incluse = True  : brut = TTC, HT  = TTC / (1 + taux/100)
  (taux = taux figé sur la facture à sa création, `factures.taux_tva` ; à défaut — facture
  sans taux enregistré — TVA globale des Paramètres)
- Facture Hulio : TTC = quantité × PPM, HT = TTC / (1 + taux_tva Hulio/100).
- Avoir : stocké en HT (`montant_ht`, arrondi) ; s'il a été saisi en TTC, le montant tapé est
  conservé dans `montant_saisi`. TTC d'un avoir = montant_saisi si saisie_ttc (et non NULL),
  sinon arrondi(HT × (1 + taux de la facture/100)).
- Total des avoirs TTC = Σ des TTC arrondis de chaque avoir (même calcul côté frontend).
- Montant dû (net) = TTC facture − Σ avoirs TTC ; solde = net − Σ paiements (jamais < 0).
Les paiements sont exprimés en TTC.
- Statut : `recalculer_statut` bascule émise ↔ payée selon le solde (voir sa docstring).

Toutes les fonctions sont pures, sauf `taux_tva_global` (lecture du paramètre en base).
"""
from dataclasses import dataclass

TOLERANCE = 0.01  # écart d'arrondi accepté sur les comparaisons de montants


def arrondi(montant: float) -> float:
    return round(float(montant), 2)


# ── TVA ──────────────────────────────────────────────────────────────────────

def taux_tva_global(db) -> float:
    """Taux de TVA des Paramètres (id=1). À lire une seule fois par requête."""
    from models.parametre import Parametre
    p = db.query(Parametre.tva).filter(Parametre.id == 1).first()
    return float(p.tva or 0) if p else 0.0


def ht_vers_ttc(montant_ht: float, taux_tva: float) -> float:
    return float(montant_ht) * (1 + float(taux_tva or 0) / 100)


def ttc_vers_ht(montant_ttc: float, taux_tva: float) -> float:
    return float(montant_ttc) / (1 + float(taux_tva or 0) / 100)


def taux_tva_facture(facture, taux_tva_global: float) -> float:
    """Taux applicable à une facture : celui du détail Hulio ; sinon le taux figé sur la
    facture à sa création ; sinon (facture sans taux enregistré) le taux global."""
    if getattr(facture, "hulio", None):
        return float(facture.hulio.taux_tva or 0)
    taux_fige = getattr(facture, "taux_tva", None)
    if taux_fige is not None:
        return float(taux_fige)
    return float(taux_tva_global or 0)


# ── Lignes de BL ─────────────────────────────────────────────────────────────

def montant_brut_lignes(lignes) -> float:
    """Σ prix_unitaire × quantité × (1 − remise/100), sans aucune TVA."""
    return sum(
        float(l.prix_unitaire) * float(l.quantite) * (1 - float(l.remise or 0) / 100)
        for l in lignes
    )


def montant_ht_lignes(lignes, tva_incluse: bool, taux_tva: float) -> float:
    """HT d'une facture standard à partir des lignes de son BL."""
    brut = montant_brut_lignes(lignes)
    return ttc_vers_ht(brut, taux_tva) if tva_incluse else brut


def montant_ttc_lignes(lignes, tva_incluse: bool, taux_tva: float) -> float:
    """TTC d'une facture standard à partir des lignes de son BL."""
    brut = montant_brut_lignes(lignes)
    return brut if tva_incluse else ht_vers_ttc(brut, taux_tva)


# ── Factures ─────────────────────────────────────────────────────────────────

def montant_ttc_hulio(h) -> float:
    """Total d'une facture Hulio : quantité × PPM (prix public, TTC)."""
    return float(h.ppm) * h.quantite


def montant_ht_facture(facture, taux_tva: float = 0.0) -> float:
    """Montant HT (avant avoirs) d'une facture. `taux_tva` = taux global des Paramètres,
    utilisé seulement si la facture n'a pas de taux propre (cf. taux_tva_facture)."""
    if facture.bon_livraison:
        taux = taux_tva_facture(facture, taux_tva)
        return montant_ht_lignes(facture.bon_livraison.lignes, facture.tva_incluse, taux)
    if facture.hulio:
        return ttc_vers_ht(montant_ttc_hulio(facture.hulio), facture.hulio.taux_tva)
    return 0.0


def montant_ttc_facture(facture, taux_tva: float = 0.0) -> float:
    """Montant TTC (avant avoirs) d'une facture — celui imprimé sur le PDF."""
    if facture.bon_livraison:
        taux = taux_tva_facture(facture, taux_tva)
        return montant_ttc_lignes(facture.bon_livraison.lignes, facture.tva_incluse, taux)
    if facture.hulio:
        return montant_ttc_hulio(facture.hulio)
    return 0.0


# ── Avoirs ───────────────────────────────────────────────────────────────────

def montant_avoir_ht(montant_saisi: float, saisie_ttc: bool, taux_tva: float) -> float:
    """Convertit le montant saisi d'un avoir en HT (valeur stockée), arrondi au centime."""
    if saisie_ttc:
        return arrondi(ttc_vers_ht(montant_saisi, taux_tva))
    return arrondi(montant_saisi)


def montant_avoir_ttc(avoir, taux_tva: float) -> float:
    """TTC d'un avoir, arrondi au centime. Saisi en TTC : le montant tapé (exact) ;
    sinon (saisi en HT, ou ancien avoir sans montant_saisi) : HT × (1 + taux/100)."""
    saisi = getattr(avoir, "montant_saisi", None)
    if getattr(avoir, "saisie_ttc", False) and saisi is not None:
        return arrondi(saisi)
    return arrondi(ht_vers_ttc(avoir.montant_ht, taux_tva))


def total_avoirs_ht(avoirs) -> float:
    return sum(float(a.montant_ht) for a in (avoirs or []))


def total_avoirs_ttc(avoirs, taux_tva: float) -> float:
    """Σ des TTC arrondis de chaque avoir (et non TTC de la somme des HT)."""
    return arrondi(sum(montant_avoir_ttc(a, taux_tva) for a in (avoirs or [])))


def total_paiements(paiements) -> float:
    return sum(float(p.montant) for p in (paiements or []))


# ── Synthèse d'une facture ───────────────────────────────────────────────────

@dataclass(frozen=True)
class MontantsFacture:
    taux_tva: float
    ht: float           # HT avant avoirs
    tva: float          # TVA avant avoirs
    ttc: float          # TTC avant avoirs (total du PDF)
    avoirs_ht: float
    avoirs_ttc: float
    net_ht: float       # HT − avoirs HT
    net_ttc: float      # TTC − avoirs TTC = montant dû
    paye: float         # Σ paiements (TTC)
    solde: float        # max(0, net_ttc − paye)


def montants_facture(facture, taux_tva_global: float, avoirs=None, paiements=None) -> MontantsFacture:
    """Calcule tous les montants d'une facture. `avoirs` / `paiements` : listes à utiliser
    à la place des relations chargées (utile quand on vient d'en ajouter/supprimer un)."""
    taux       = taux_tva_facture(facture, taux_tva_global)
    ht         = montant_ht_facture(facture, taux_tva_global)
    ttc        = montant_ttc_facture(facture, taux_tva_global)
    avoirs     = facture.avoirs if avoirs is None else avoirs
    paiements  = facture.paiements if paiements is None else paiements
    avoirs_ht  = total_avoirs_ht(avoirs)
    avoirs_ttc = total_avoirs_ttc(avoirs, taux)
    net_ht     = max(0.0, arrondi(ht - avoirs_ht))
    net_ttc    = max(0.0, arrondi(ttc - avoirs_ttc))
    paye       = arrondi(total_paiements(paiements))
    return MontantsFacture(
        taux_tva=taux,
        ht=arrondi(ht),
        tva=arrondi(ttc - ht),
        ttc=arrondi(ttc),
        avoirs_ht=arrondi(avoirs_ht),
        avoirs_ttc=arrondi(avoirs_ttc),
        net_ht=net_ht,
        net_ttc=net_ttc,
        paye=paye,
        solde=max(0.0, arrondi(net_ttc - paye)),
    )


# ── Statut payée / émise ─────────────────────────────────────────────────────

def recalculer_statut(facture, taux_tva_global: float, avoirs=None, paiements=None,
                      avait_des_paiements: bool = False) -> str:
    """Met à jour `facture.statut` d'après le solde et renvoie le statut obtenu.

    - « émise » + paiements > 0 + solde ≤ 0,01 → « payée » ;
    - « payée » + au moins un paiement + solde > 0,01 → « émise ».
    Aucun changement pour une facture annulée, ni pour une facture « payée » sans aucun
    paiement (marquée payée à la main). `avait_des_paiements` : True quand on vient de
    supprimer un paiement (la facture en avait : elle n'a pas été marquée payée à la main).
    `avoirs` / `paiements` : listes à utiliser à la place des relations (cf. montants_facture)."""
    if facture.statut not in ("émise", "payée"):
        return facture.statut
    paiements = facture.paiements if paiements is None else paiements
    m = montants_facture(facture, taux_tva_global, avoirs=avoirs, paiements=paiements)
    if facture.statut == "émise" and m.paye > 0 and m.solde <= TOLERANCE:
        facture.statut = "payée"
    elif facture.statut == "payée" and (paiements or avait_des_paiements) and m.solde > TOLERANCE:
        facture.statut = "émise"
    return facture.statut
