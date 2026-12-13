// Fonctions pures partagées par les pages Clients et Fournisseurs (testées dans tiersUtils.test.js)

// « Pharmacie Étoile » → « pharmacie etoile » : recherche sans majuscules ni accents
export const sansAccents = (s) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

const chiffres = (s) => String(s ?? '').replace(/\D/g, '')

/**
 * Filtre une liste de tiers sur un texte libre.
 * - texte comparé sans accents ni majuscules sur les champs donnés
 * - téléphone comparé sur ses chiffres (« 06 12 » trouve « +212 612… » seulement si les chiffres se suivent)
 */
export function filtrerTiers(liste, recherche, champs = ['nom', 'contact', 'mail', 'telephone', 'ice']) {
  const q = sansAccents(recherche)
  if (!q) return liste
  const qChiffres = chiffres(recherche)
  return liste.filter(t =>
    champs.some(c => sansAccents(t[c]).includes(q)) ||
    (qChiffres.length >= 4 && chiffres(t.telephone).includes(qChiffres))
  )
}

// Total HT d'un document à lignes (BL ou bon de commande) — même calcul qu'avant
export const totalLignes = (doc) =>
  (doc?.lignes || []).reduce(
    (s, l) => s + l.quantite * Number(l.prix_unitaire) * (1 - Number(l.remise || 0) / 100), 0,
  )

export const sousTotalLigne = (l) =>
  l.quantite * Number(l.prix_unitaire) * (1 - Number(l.remise || 0) / 100)

export const formatMontant = (n) =>
  `${Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`

export const formatDate = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '—')
