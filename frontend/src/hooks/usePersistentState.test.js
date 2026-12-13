import { describe, expect, it } from 'vitest'
import { lireValeur, ecrireValeur, PREFIXE } from './usePersistentState'

const fauxStockage = (init = {}) => {
  const data = { ...init }
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v) },
    removeItem: (k) => { delete data[k] },
  }
}

describe('usePersistentState — lecture / écriture', () => {
  it('utilise le préfixe vultur:ui:', () => {
    expect(PREFIXE).toBe('vultur:ui:')
    const s = fauxStockage()
    ecrireValeur('factures.onglet', 'impayes', s)
    expect(s.data['vultur:ui:factures.onglet']).toBe('"impayes"')
  })

  it('relit la valeur enregistrée', () => {
    const s = fauxStockage()
    ecrireValeur('a', { statut: 'émise', page: 2 }, s)
    expect(lireValeur('a', {}, s)).toEqual({ statut: 'émise', page: 2 })
    ecrireValeur('b', ['x', 'y'], s)
    expect(lireValeur('b', [], s)).toEqual(['x', 'y'])
    ecrireValeur('c', false, s)
    expect(lireValeur('c', true, s)).toBe(false)
  })

  it('valeur absente → valeur par défaut (y compris fonction)', () => {
    const s = fauxStockage()
    expect(lireValeur('rien', 'tous', s)).toBe('tous')
    expect(lireValeur('rien', () => 42, s)).toBe(42)
  })

  it('valeur corrompue → valeur par défaut', () => {
    const s = fauxStockage({ 'vultur:ui:x': '{pas du json' })
    expect(lireValeur('x', 'defaut', s)).toBe('defaut')
  })

  it('type différent de la valeur par défaut → valeur par défaut', () => {
    const s = fauxStockage({
      'vultur:ui:n': '"texte"',
      'vultur:ui:arr': '{"a":1}',
      'vultur:ui:obj': '[1,2]',
      'vultur:ui:nul': 'null',
    })
    expect(lireValeur('n', 5, s)).toBe(5)
    expect(lireValeur('arr', [], s)).toEqual([])
    expect(lireValeur('obj', { a: 0 }, s)).toEqual({ a: 0 })
    expect(lireValeur('nul', { a: 0 }, s)).toEqual({ a: 0 })
  })

  it('défaut null : accepte toute valeur JSON', () => {
    const s = fauxStockage({ 'vultur:ui:p': '[1,2]' })
    expect(lireValeur('p', null, s)).toEqual([1, 2])
  })

  it('stockage absent ou en erreur : ne plante pas', () => {
    expect(lireValeur('x', 'd', null)).toBe('d')
    expect(() => ecrireValeur('x', 1, null)).not.toThrow()
    const casse = {
      getItem: () => { throw new Error('refusé') },
      setItem: () => { throw new Error('plein') },
      removeItem: () => { throw new Error('refusé') },
    }
    expect(lireValeur('x', 'd', casse)).toBe('d')
    expect(() => ecrireValeur('x', 1, casse)).not.toThrow()
  })

  it('undefined supprime la clé', () => {
    const s = fauxStockage({ 'vultur:ui:x': '1' })
    ecrireValeur('x', undefined, s)
    expect('vultur:ui:x' in s.data).toBe(false)
  })
})
