// Constantes et helpers partagés par le module Stock / Inventaire (pages + PDF)

export const SEUIL_STOCK = 5

export const TYPES_PRODUIT = [
  'Dispositif médical classé 1',
  'Dispositif médical classé 2',
  'Dispositif médical classé 3',
  'Cosmétique',
]

export const TYPE_COLOR = {
  'Dispositif médical classé 1': 'blue',
  'Dispositif médical classé 2': 'orange',
  'Dispositif médical classé 3': 'red',
  'Cosmétique':                  'purple',
}

// Valeurs exactes attendues par le backend (MOTIFS_STOCK)
export const MOTIFS_STOCK = [
  { value: 'inventaire',      label: 'Inventaire' },
  { value: 'casse',           label: 'Casse' },
  { value: 'peremption',      label: 'Péremption' },
  { value: 'perte_vol',       label: 'Perte / vol' },
  { value: 'erreur_saisie',   label: 'Erreur de saisie' },
  { value: 'don_echantillon', label: 'Don / échantillon' },
  { value: 'autre',           label: 'Autre' },
]

const MOTIF_LABELS = Object.fromEntries(MOTIFS_STOCK.map(m => [m.value, m.label]))
export const motifLabel = (v) => (v ? MOTIF_LABELS[v] || v : '')

export const STATUT_INVENTAIRE = {
  en_cours: { label: 'En cours', color: 'processing', pdf: '#3b82f6' },
  'validé': { label: 'Validé',   color: 'success',    pdf: '#16a34a' },
  'annulé': { label: 'Annulé',   color: 'default',    pdf: '#64748b' },
}

export function perimetreLabel(inv) {
  if (!inv) return ''
  if (inv.perimetre === 'complet') return 'Inventaire complet'
  if (inv.perimetre === 'type') return `Type : ${inv.type_produit || '—'}`
  if (inv.perimetre === 'selection') return 'Sélection de produits'
  return inv.perimetre || ''
}

const groupThousands = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

// Montant : 2 décimales, séparateur de milliers espace, virgule décimale (même rendu que les PDF existants)
export function fmtMontant(n) {
  if (n === null || n === undefined || n === '' || Number.isNaN(Number(n))) return '—'
  const neg = Number(n) < 0
  const p = Math.abs(Number(n)).toFixed(2).split('.')
  return `${neg ? '−' : ''}${groupThousands(p[0])},${p[1]}`
}

// Quantité : jusqu'à 3 décimales, sans zéros inutiles, virgule décimale
export function fmtQte(n) {
  if (n === null || n === undefined || n === '' || Number.isNaN(Number(n))) return '—'
  const v = Math.round(Number(n) * 1000) / 1000
  const neg = v < 0
  const [ent, dec] = Math.abs(v).toFixed(3).replace(/\.?0+$/, '').split('.')
  return `${neg ? '−' : ''}${groupThousands(ent)}${dec ? ',' + dec : ''}`
}

// Écart signé (+3 / −2,5)
export function fmtEcart(n) {
  if (n === null || n === undefined) return '—'
  const v = Math.round(Number(n) * 1000) / 1000
  if (v === 0) return '0'
  return v > 0 ? `+${fmtQte(v)}` : fmtQte(v)
}

// Helvetica (WinAnsi, police des PDF) n'a pas le signe moins typographique U+2212
export const pdfTxt = (v) => String(v ?? '').replace(/−/g, '-')

export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '—')

// Les dates-heures du backend sont en UTC naïf (« 2026-12-13T10:00:00 », sans fuseau) : sans
// « Z » ni décalage, JavaScript les lirait en heure locale. On les interprète donc comme UTC.
export function dateDepuisUtc(d) {
  if (d instanceof Date) return d
  const s = String(d).trim()
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s) && !/(Z|[+-]\d{2}(:?\d{2})?)$/i.test(s)) {
    return new Date(s.replace(' ', 'T') + 'Z')
  }
  return new Date(s)
}

// Date-heure affichée en heure locale du navigateur (date courte + heure)
export const fmtDateHeure = (d) => (d ? dateDepuisUtc(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—')

// "2026-12-13" → "13/12/2026" sans décalage de fuseau
export function fmtDateIso(iso) {
  if (!iso) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : fmtDate(iso)
}

// Regroupe des lignes par type de produit (null → "Sans type"), en conservant l'ordre d'apparition
export function grouperParType(lignes) {
  const groupes = []
  const index = new Map()
  for (const l of lignes || []) {
    const t = l.type_produit || 'Sans type'
    if (!index.has(t)) { index.set(t, groupes.length); groupes.push({ type: t, lignes: [] }) }
    groupes[index.get(t)].lignes.push(l)
  }
  return groupes
}

// "unité: 120 · kg: 3,5"
export function fmtQuantitesParUnite(q) {
  return Object.entries(q || {}).map(([u, v]) => `${fmtQte(v)} ${u}`).join(' · ') || '—'
}

// Arrondi identique à round(x, nd) de Python (backend, utils/calculs.arrondi) : arrondi de la
// valeur binaire EXACTE, demi au pair en cas d'égalité exacte (round(0.125, 2) = 0.12,
// round(2.675, 2) = 2.67). toFixed(100) donne le développement décimal sur 100 chiffres,
// largement assez pour trancher (l'écart à un demi exact dépasse toujours 1e-100).
export function arrondiPy(x, nd = 2) {
  const v = Number(x)
  if (!Number.isFinite(v) || Math.abs(v) >= 1e15) return v
  const [ent, frac] = Math.abs(v).toFixed(100).split('.')
  const garde = frac.slice(0, nd)
  const reste = frac.slice(nd)
  const tronque = Number(`${ent}.${garde || '0'}`)
  let haut
  if (reste[0] > '5') haut = true
  else if (reste[0] < '5') haut = false
  else if (/[1-9]/.test(reste.slice(1))) haut = true
  else haut = Number((ent + garde).slice(-1)) % 2 === 1  // égalité exacte : demi au pair
  const r = haut ? Number((tronque + 10 ** -nd).toFixed(nd)) : tronque
  return v < 0 && r !== 0 ? -r : r
}

// ── Export CSV (Excel FR) ──────────────────────────────────────────────
// Nombre : virgule décimale, signe moins ASCII. dec = 2 : 2 décimales fixes ; dec = 4 : de 2 à
// 4 décimales (sans zéros inutiles au-delà de 2, ex. prix d'achat) ; sinon (quantités) : jusqu'à
// 3 décimales sans zéros inutiles.
const csvNum = (n, dec) => {
  if (n === null || n === undefined || n === '') return ''
  const v = Number(n)
  if (!Number.isFinite(v)) return ''
  let s
  if (dec === 2) s = v.toFixed(2)
  else if (dec === 4) s = v.toFixed(4).replace(/(\.\d\d\d*?)0+$/, '$1')
  else s = String(Math.round(v * 1000) / 1000)
  return s.replace('.', ',')
}

// Texte : signe moins ASCII ; protection contre l'injection de formule (Excel / LibreOffice
// exécutent une cellule commençant par =, +, -, @, tabulation ou retour chariot) : préfixe '
export const csvTexte = (v) => {
  const s = v === null || v === undefined ? '' : String(v).replace(/−/g, '-')
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
}

// Échappement CSV (guillemets si ;, ", ou fin de ligne). Les cellules texte sont passées par
// csvTexte AVANT (les nombres, eux, peuvent légitimement commencer par « - »).
const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v)
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// Construit le CSV de l'état du stock (séparateur ;, décimales à virgule, CRLF). Sans BOM : ajouté au téléchargement.
export function etatStockCsv(etat) {
  const rows = [[
    'Type', 'Référence', 'Désignation', 'Unité', 'Quantité',
    'PU vente HT', 'Valeur vente', 'PU achat HT', 'Valeur achat',
  ]]
  for (const l of etat?.lignes || []) {
    rows.push([
      csvTexte(l.type_produit || 'Sans type'), csvTexte(l.reference), csvTexte(l.nom), csvTexte(l.unite),
      csvNum(l.stock, 3), csvNum(l.prix_vente, 2), csvNum(l.valeur_vente, 2),
      csvNum(l.prix_achat, 4), csvNum(l.valeur_achat, 2),
    ])
  }
  const t = etat?.totaux
  if (t) {
    rows.push([])
    rows.push(['TOTAL', csvTexte(`${t.nb_produits} produit(s)`), csvTexte(fmtQuantitesParUnite(t.quantites_par_unite)),
      '', '', '', csvNum(t.valeur_vente, 2), '', csvNum(t.valeur_achat, 2)])
    if (t.nb_sans_prix_achat) {
      rows.push([csvTexte(`${t.nb_sans_prix_achat} produit(s) sans prix d'achat, exclu(s) de la valorisation achat`)])
    }
  }
  return rows.map(r => r.map(csvCell).join(';')).join('\r\n')
}

export function telechargerBlob(blob, nom) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nom
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function telechargerCsv(contenu, nom) {
  telechargerBlob(new Blob(['﻿' + contenu], { type: 'text/csv;charset=utf-8' }), nom)
}

// Totaux d'écart calculés côté client à partir des lignes (pour le récapitulatif avant validation
// et le rapport provisoire). Les lignes non comptées sont considérées sans écart.
// Même calcul que le backend (routes/inventaires._build_detail) : écart arrondi à 3 décimales,
// valeur de chaque ligne arrondie à 2 décimales AVANT la somme, totaux arrondis à la fin,
// écart net = arrondi(gains + pertes) sur les sommes non arrondies ; arrondi de Python.
export function calculerTotauxEcarts(lignes) {
  const t = {
    nb_lignes: 0, nb_comptees: 0, nb_ecarts: 0,
    gains_vente: 0, pertes_vente: 0, ecart_net_vente: 0,
    gains_achat: 0, pertes_achat: 0, ecart_net_achat: 0,
    nb_sans_prix_achat: 0,
  }
  for (const l of lignes || []) {
    t.nb_lignes++
    if (l.quantite_comptee === null || l.quantite_comptee === undefined) continue
    t.nb_comptees++
    if (l.stock_theorique === null || l.stock_theorique === undefined) continue
    const ecart = arrondiPy(Number(l.quantite_comptee) - Number(l.stock_theorique), 3)
    if (ecart === 0) continue
    t.nb_ecarts++
    const vv = arrondiPy(ecart * Number(l.prix_vente || 0), 2)
    if (vv > 0) t.gains_vente += vv; else t.pertes_vente += vv
    if (l.prix_achat === null || l.prix_achat === undefined) { t.nb_sans_prix_achat++; continue }
    const va = arrondiPy(ecart * Number(l.prix_achat), 2)
    if (va > 0) t.gains_achat += va; else t.pertes_achat += va
  }
  const r2 = (x) => arrondiPy(x, 2)
  t.ecart_net_vente = r2(t.gains_vente + t.pertes_vente)
  t.ecart_net_achat = r2(t.gains_achat + t.pertes_achat)
  for (const k of ['gains_vente', 'pertes_vente', 'gains_achat', 'pertes_achat']) t[k] = r2(t[k])
  return t
}
