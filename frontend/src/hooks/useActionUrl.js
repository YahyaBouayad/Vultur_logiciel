import { useEffect, useEffectEvent, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

// ─────────────────────────────────────────────────────────────────────────────
// Actions passées par l'URL (convention commune à toutes les pages) :
//   ?ouvrir=<id>   → ouvre le détail d'un élément
//   ?nouveau=1     → ouvre la fenêtre de création
//   autres         → préremplissage / filtres (client, facture, produit, onglet, filtre…)
// Compatibilité avec les anciens `location.state` :
//   openAdd → nouveau, openFactureId → ouvrir, et tout l'état (openBL, duplicateBL…)
//   est transmis tel quel à onParams.
// Les paramètres sont consommés une seule fois, puis retirés de l'URL (navigation `replace`).
// ─────────────────────────────────────────────────────────────────────────────

// "12" → 12 ; valeur absente ou non numérique → null
export function versEntier(v) {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isInteger(n) ? n : null
}

const estObjetNonVide = (o) => !!o && typeof o === 'object' && Object.keys(o).length > 0

/**
 * Logique pure : lit la chaîne de recherche (« ?ouvrir=3&client=5 ») et l'état de navigation.
 * Renvoie { ouvrir, nouveau, params, state, aConsommer }.
 *  - ouvrir  : identifiant (nombre si numérique, sinon chaîne) ou null
 *  - nouveau : booléen
 *  - params  : tous les paramètres d'URL (chaînes), y compris ouvrir/nouveau
 *  - state   : ancien location.state (objet) ou null
 */
export function lireActionUrl(search, state) {
  const sp = new URLSearchParams(search || '')
  const params = {}
  for (const [k, v] of sp.entries()) params[k] = v

  const etat = estObjetNonVide(state) ? state : null

  let ouvrir = null
  if (params.ouvrir != null && params.ouvrir !== '') {
    ouvrir = versEntier(params.ouvrir) ?? params.ouvrir
  } else if (etat?.openFactureId != null) {
    ouvrir = versEntier(etat.openFactureId) ?? etat.openFactureId
  }

  const nouveau = ['1', 'true', 'oui'].includes(String(params.nouveau ?? '').toLowerCase())
    || etat?.openAdd === true

  return {
    ouvrir,
    nouveau,
    params,
    state: etat,
    aConsommer: Object.keys(params).length > 0 || etat != null,
  }
}

/**
 * useActionUrl({ pret, onOuvrir, onNouveau, onParams })
 *  - pret      : true quand les données de la page sont chargées (sinon on attend)
 *  - onOuvrir  : (id, params, state) => void
 *  - onNouveau : (params, state) => void
 *  - onParams  : (params, state) => void — appelé en premier (filtres, onglet, préremplissage)
 * Chaque navigation (location.key) n'est traitée qu'une fois.
 */
export default function useActionUrl({ pret = true, onOuvrir, onNouveau, onParams } = {}) {
  const location = useLocation()
  const navigate = useNavigate()
  const dejaTraite = useRef(null)

  const traiter = useEffectEvent((action) => {
    const { ouvrir, nouveau, params, state } = action
    onParams?.(params, state)
    if (ouvrir != null) onOuvrir?.(ouvrir, params, state)
    if (nouveau) onNouveau?.(params, state)
  })

  useEffect(() => {
    if (!pret) return
    if (dejaTraite.current === location.key) return
    dejaTraite.current = location.key

    const action = lireActionUrl(location.search, location.state)
    if (!action.aConsommer) return

    // On nettoie l'URL avant d'appeler la page : un rechargement ne rejoue pas l'action
    navigate({ pathname: location.pathname, search: '', hash: location.hash }, { replace: true, state: null })
    traiter(action)
  }, [pret, location.key, location.search, location.state, location.pathname, location.hash, navigate])
}
