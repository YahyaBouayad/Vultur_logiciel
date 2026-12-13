import dayjs from 'dayjs'

// Fonctions et constantes communes au module Suivi Hulio (reprises telles quelles de l'ancienne page)

export const RAPPEL_JOURS = 3 // décalage par défaut du rappel avant la livraison (répartition auto)

export const PATHOLOGIES = [
  'Polyarthrite rhumatoïde', 'Spondylarthrite ankylosante', 'Rhumatisme psoriasique',
  'Psoriasis en plaques', 'Maladie de Crohn', 'Rectocolite hémorragique',
  'Uvéite', 'Hidradénite suppurée', 'Arthrite juvénile idiopathique',
]
export const REMBOURSEMENTS = ['AMO-CNSS', 'CNOPS', 'AMO Tadamon', 'Assurance privée', 'Sans couverture']

export const STATUT_TRAITEMENT = {
  en_cours: { label: 'En cours', color: 'processing' },
  termine:  { label: 'Terminé',  color: 'success' },
  arrete:   { label: 'Arrêté',   color: 'default' },
}

export const STATUT_FACTURE = {
  émise:   { label: 'À encaisser', color: 'processing' },
  payée:   { label: 'Payée',       color: 'success' },
  annulée: { label: 'Annulée',     color: 'error' },
}

// Affichage seul : couleur Ant Design d'un statut → ton de la pastille StatutPill
const TON_PAR_COULEUR = {
  processing: 'info', blue: 'info', success: 'succes', default: 'neutre',
  error: 'danger', warning: 'alerte', gold: 'alerte',
}
export const tonStatut = (color) => TON_PAR_COULEUR[color] || 'neutre'

export const MODES_PAIEMENT = {
  virement: 'Virement', chèque: 'Chèque', espèces: 'Espèces', carte: 'Carte',
}

export const fmt = (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '—')
export const iso = (d) => (d ? dayjs(d).format('YYYY-MM-DD') : null)
export const toOptions = (arr) => arr.map(v => ({ value: v }))
export const dh = (n) => `${Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DH`

// Comparaison sans accents ni majuscules (recherche)
export const normaliser = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// État d'une livraison prévue par rapport à aujourd'hui
export function etatLivraison(l) {
  if (l.statut === 'livrée')  return { label: `Livrée le ${fmt(l.date_livraison)}`, color: 'success', niveau: 'livree' }
  if (l.statut === 'annulée') return { label: 'Annulée', color: 'default', niveau: 'annulee' }
  const today = dayjs().startOf('day')
  const d = dayjs(l.date_prevue)
  if (d.isBefore(today)) return { label: `En retard (${today.diff(d, 'day')} j)`, color: 'error', niveau: 'retard' }
  if (l.date_rappel && !dayjs(l.date_rappel).isAfter(today)) return { label: 'Rappel à faire', color: 'warning', niveau: 'rappel' }
  if (d.isSame(today)) return { label: "Aujourd'hui", color: 'warning', niveau: 'aujourdhui' }
  return { label: `Dans ${d.diff(today, 'day')} j`, color: 'blue', niveau: 'avenir' }
}

// Répartit `total` boîtes entre `debut` et `fin` (ou une livraison par mois sans date de fin)
export function repartir(debut, fin, total, parLivraison = 1) {
  const n = Math.max(1, Math.ceil(total / Math.max(1, parLivraison)))
  const start = dayjs(debut)
  const pas = fin ? Math.max(1, dayjs(fin).diff(start, 'day')) / n : 30
  return Array.from({ length: n }, (_, i) => {
    const date = start.add(Math.round(i * pas), 'day')
    const boites = i === n - 1 ? total - parLivraison * (n - 1) : parLivraison
    return { date_prevue: date, date_rappel: date.subtract(RAPPEL_JOURS, 'day'), nombre_boites: boites }
  })
}

// Livraisons restant à planifier après la dernière livraison non annulée (bouton « Répartir les restantes »)
export function livraisonsRestantes(t) {
  const restantes = t.nombre_boites - t.boites_planifiees
  if (restantes <= 0) return []
  const dernieres = t.livraisons.filter(l => l.statut !== 'annulée').map(l => l.date_prevue).sort()
  const derniere = dernieres.length ? dayjs(dernieres[dernieres.length - 1]).add(1, 'day') : dayjs(t.date_debut)
  const debut = derniere.isBefore(dayjs(), 'day') ? dayjs() : derniere
  const fin = t.date_fin && dayjs(t.date_fin).isAfter(debut) ? t.date_fin : null
  return repartir(debut, fin, restantes, 1).map(l => ({
    date_prevue: iso(l.date_prevue), date_rappel: iso(l.date_rappel), nombre_boites: l.nombre_boites,
  }))
}

// Une livraison prévue est « à traiter » dans la période : retards et rappels échus toujours inclus
export function dansPeriode(l, periode) {
  const today = dayjs().startOf('day')
  const d = dayjs(l.date_prevue)
  if (d.isBefore(today)) return true
  if (l.date_rappel && !dayjs(l.date_rappel).isAfter(today)) return true
  if (periode === 'tout') return true
  return !d.isAfter(today.add(Number(periode), 'day'))
}

// Suivi de stock par produit Hulio : réservé par les livraisons prévues, date de rupture prévisionnelle
export function calculStockHulio(produitsHulio, traitements) {
  const today = dayjs().startOf('day')
  return produitsHulio.map(p => {
    const enCours = traitements.filter(t => t.produit_id === p.id && t.statut === 'en_cours')
    const prevues = enCours
      .flatMap(t => t.livraisons.filter(l => l.statut === 'prévue'))
      .sort((a, b) => a.date_prevue.localeCompare(b.date_prevue))
    const stock = parseFloat(p.stock)
    const reserve = prevues.reduce((s, l) => s + l.nombre_boites, 0)
    const besoin30 = prevues
      .filter(l => dayjs(l.date_prevue).diff(today, 'day') <= 30)
      .reduce((s, l) => s + l.nombre_boites, 0)
    let cumul = 0
    const rupture = prevues.find(l => (cumul += l.nombre_boites) > stock)
    return {
      ...p,
      stockNum: stock,
      reserve,
      besoin30,
      apres: stock - reserve,
      dateRupture: rupture?.date_prevue || null,
      patients: new Set(enCours.map(t => t.client_id)).size,
    }
  })
}

// Indicateurs du haut de page
export function calculKpis(traitements) {
  const today = dayjs().startOf('day')
  const enCours = traitements.filter(t => t.statut === 'en_cours')
  const prevues = enCours.flatMap(t => t.livraisons.filter(l => l.statut === 'prévue'))
  return {
    patients: new Set(enCours.map(t => t.client_id)).size,
    semaine: prevues.filter(l => { const d = dayjs(l.date_prevue); return !d.isBefore(today) && d.diff(today, 'day') <= 7 }).length,
    retards: prevues.filter(l => dayjs(l.date_prevue).isBefore(today)).length,
    rappels: prevues.filter(l => !dayjs(l.date_prevue).isBefore(today) && l.date_rappel && !dayjs(l.date_rappel).isAfter(today)).length,
    finProche: enCours.filter(t => t.date_fin && dayjs(t.date_fin).diff(today, 'day') <= 30).length,
  }
}

// Regroupe les traitements par patient (clients de type hulio, y compris ceux sans traitement)
export function construirePatients(clients, traitements) {
  const today = dayjs().startOf('day')
  const parClient = new Map(clients.map(c => [c.id, { client: c, traitements: [] }]))
  for (const t of traitements) {
    if (!parClient.has(t.client_id)) {
      parClient.set(t.client_id, { client: { id: t.client_id, nom: t.client_nom, telephone: t.client_telephone, partiel: true }, traitements: [] })
    }
    parClient.get(t.client_id).traitements.push(t)
  }
  return [...parClient.values()].map(({ client, traitements: ts }) => {
    const enCours = ts.filter(t => t.statut === 'en_cours')
    const prevues = enCours
      .flatMap(t => t.livraisons.filter(l => l.statut === 'prévue').map(l => ({ ...l, traitement: t })))
      .sort((a, b) => a.date_prevue.localeCompare(b.date_prevue))
    const retards = prevues.filter(l => dayjs(l.date_prevue).isBefore(today)).length
    const rappels = prevues.filter(l => !dayjs(l.date_prevue).isBefore(today) && l.date_rappel && !dayjs(l.date_rappel).isAfter(today)).length
    const finProche = enCours.some(t => t.date_fin && dayjs(t.date_fin).diff(today, 'day') <= 30)
    const statuts = new Set(ts.map(t => t.statut))
    return {
      id: client.id,
      client,
      nom: client.nom,
      telephone: client.telephone,
      traitements: ts,
      enCours,
      prevues,
      prochaine: prevues[0] || null,
      retards,
      rappels,
      finProche,
      statuts,
      boitesLivrees: enCours.reduce((s, t) => s + t.boites_livrees, 0),
      boitesTotal: enCours.reduce((s, t) => s + t.nombre_boites, 0),
      pathologies: [...new Set(ts.map(t => t.pathologie).filter(Boolean))],
    }
  })
}
