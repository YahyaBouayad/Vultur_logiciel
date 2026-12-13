import { describe, expect, it } from 'vitest'
import { lireActionUrl, versEntier } from './useActionUrl'

describe('versEntier', () => {
  it('convertit les identifiants numériques', () => {
    expect(versEntier('12')).toBe(12)
    expect(versEntier(7)).toBe(7)
    expect(versEntier('')).toBeNull()
    expect(versEntier(null)).toBeNull()
    expect(versEntier('abc')).toBeNull()
    expect(versEntier('1.5')).toBeNull()
  })
})

describe('lireActionUrl', () => {
  it('rien à faire sans paramètre ni état', () => {
    const a = lireActionUrl('', null)
    expect(a).toEqual({ ouvrir: null, nouveau: false, params: {}, state: null, aConsommer: false })
    expect(lireActionUrl('?', {}).aConsommer).toBe(false)
  })

  it('?ouvrir=<id> → identifiant numérique', () => {
    const a = lireActionUrl('?ouvrir=42', null)
    expect(a.ouvrir).toBe(42)
    expect(a.nouveau).toBe(false)
    expect(a.aConsommer).toBe(true)
  })

  it('?ouvrir non numérique conservé tel quel', () => {
    expect(lireActionUrl('?ouvrir=abc', null).ouvrir).toBe('abc')
  })

  it('?nouveau=1 avec préremplissage', () => {
    const a = lireActionUrl('?nouveau=1&client=5', null)
    expect(a.nouveau).toBe(true)
    expect(a.ouvrir).toBeNull()
    expect(a.params).toEqual({ nouveau: '1', client: '5' })
  })

  it('?nouveau=0 n\'ouvre pas la création', () => {
    expect(lireActionUrl('?nouveau=0', null).nouveau).toBe(false)
  })

  it('filtres seuls (onglet, filtre) → à consommer, sans ouverture', () => {
    const a = lireActionUrl('?onglet=impayes', null)
    expect(a.aConsommer).toBe(true)
    expect(a.ouvrir).toBeNull()
    expect(a.nouveau).toBe(false)
    expect(a.params.onglet).toBe('impayes')
  })

  it('décode les caractères spéciaux', () => {
    expect(lireActionUrl('?filtre=rupture%20stock', null).params.filtre).toBe('rupture stock')
  })

  it('compatibilité location.state : openAdd et openFactureId', () => {
    const a = lireActionUrl('', { openAdd: true })
    expect(a.nouveau).toBe(true)
    expect(a.aConsommer).toBe(true)
    const b = lireActionUrl('', { openFactureId: 9 })
    expect(b.ouvrir).toBe(9)
    expect(b.state).toEqual({ openFactureId: 9 })
  })

  it('compatibilité location.state : état spécifique transmis (openBL, duplicateBL)', () => {
    const bl = { id: 3 }
    const a = lireActionUrl('', { duplicateBL: bl })
    expect(a.aConsommer).toBe(true)
    expect(a.state.duplicateBL).toBe(bl)
    expect(a.ouvrir).toBeNull()
    expect(a.nouveau).toBe(false)
  })

  it("l'URL est prioritaire sur l'ancien état pour ouvrir", () => {
    expect(lireActionUrl('?ouvrir=1', { openFactureId: 2 }).ouvrir).toBe(1)
  })
})
