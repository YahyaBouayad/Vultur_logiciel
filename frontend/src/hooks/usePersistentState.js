import { useEffect, useState } from 'react'

// Mémorise un choix d'interface (onglet, filtre, période…) par page dans le navigateur.
// Clé de stockage : « vultur:ui:<cle> ». Une valeur absente, illisible ou d'un autre type
// que la valeur par défaut est ignorée (on repart de la valeur par défaut).

export const PREFIXE = 'vultur:ui:'

const stockageParDefaut = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null // accès refusé (navigation privée stricte…)
  }
}

const memeType = (valeur, defaut) => {
  if (defaut == null) return true // pas de référence : on accepte toute valeur JSON
  if (Array.isArray(defaut)) return Array.isArray(valeur)
  if (typeof defaut === 'object') return valeur !== null && typeof valeur === 'object' && !Array.isArray(valeur)
  return typeof valeur === typeof defaut
}

const resoudre = (defaut) => (typeof defaut === 'function' ? defaut() : defaut)

export function lireValeur(cle, defaut, stockage = stockageParDefaut()) {
  const valDefaut = resoudre(defaut)
  if (!stockage) return valDefaut
  try {
    const brut = stockage.getItem(PREFIXE + cle)
    if (brut == null) return valDefaut
    const valeur = JSON.parse(brut)
    if (valeur === undefined || !memeType(valeur, valDefaut)) return valDefaut
    return valeur
  } catch {
    return valDefaut
  }
}

export function ecrireValeur(cle, valeur, stockage = stockageParDefaut()) {
  if (!stockage) return
  try {
    if (valeur === undefined) stockage.removeItem(PREFIXE + cle)
    else stockage.setItem(PREFIXE + cle, JSON.stringify(valeur))
  } catch {
    // stockage plein ou indisponible : le choix ne sera simplement pas mémorisé
  }
}

/**
 * usePersistentState(cle, valeurParDefaut) → [valeur, setValeur]
 * S'utilise comme useState (setValeur accepte aussi une fonction).
 */
export default function usePersistentState(cle, valeurParDefaut) {
  const [valeur, setValeur] = useState(() => lireValeur(cle, valeurParDefaut))

  useEffect(() => {
    ecrireValeur(cle, valeur)
  }, [cle, valeur])

  return [valeur, setValeur]
}
