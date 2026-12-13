import { describe, expect, it } from 'vitest'
import { montantEnLettres } from './montantEnLettres'

describe('montantEnLettres', () => {
  it('zéro et unités', () => {
    expect(montantEnLettres(0)).toBe('ZÉRO DIRHAMS')
    expect(montantEnLettres(7)).toBe('SEPT DIRHAMS')
    expect(montantEnLettres(16)).toBe('SEIZE DIRHAMS')
    expect(montantEnLettres(17)).toBe('DIX-SEPT DIRHAMS')
  })

  it('dizaines et règles du « et »', () => {
    expect(montantEnLettres(21)).toBe('VINGT ET UN DIRHAMS')
    expect(montantEnLettres(45)).toBe('QUARANTE-CINQ DIRHAMS')
    expect(montantEnLettres(70)).toBe('SOIXANTE-DIX DIRHAMS')
    expect(montantEnLettres(71)).toBe('SOIXANTE ET ONZE DIRHAMS')
    expect(montantEnLettres(77)).toBe('SOIXANTE-DIX-SEPT DIRHAMS')
    expect(montantEnLettres(80)).toBe('QUATRE-VINGTS DIRHAMS')
    expect(montantEnLettres(81)).toBe('QUATRE-VINGT-UN DIRHAMS')
    expect(montantEnLettres(91)).toBe('QUATRE-VINGT-ONZE DIRHAMS')
    expect(montantEnLettres(99)).toBe('QUATRE-VINGT-DIX-NEUF DIRHAMS')
  })

  it('centaines', () => {
    expect(montantEnLettres(100)).toBe('CENT DIRHAMS')
    expect(montantEnLettres(101)).toBe('CENT UN DIRHAMS')
    expect(montantEnLettres(200)).toBe('DEUX CENTS DIRHAMS')
    expect(montantEnLettres(240)).toBe('DEUX CENT QUARANTE DIRHAMS')
  })

  it('milliers et millions', () => {
    expect(montantEnLettres(1000)).toBe('MILLE DIRHAMS')
    expect(montantEnLettres(1250)).toBe('MILLE DEUX CENT CINQUANTE DIRHAMS')
    expect(montantEnLettres(21000)).toBe('VINGT ET UN MILLE DIRHAMS')
    expect(montantEnLettres(1000000)).toBe('UN MILLION DIRHAMS')
    expect(montantEnLettres(2000001)).toBe('DEUX MILLIONS UN DIRHAMS')
  })

  it('centimes', () => {
    expect(montantEnLettres(240.5)).toBe('DEUX CENT QUARANTE DIRHAMS ET CINQUANTE CENTIMES')
    expect(montantEnLettres(119.99)).toBe('CENT DIX-NEUF DIRHAMS ET QUATRE-VINGT-DIX-NEUF CENTIMES')
    // Imprécision flottante : 19,99 − 19 = 0,98999… → 99 centimes
    expect(montantEnLettres(19.99)).toBe('DIX-NEUF DIRHAMS ET QUATRE-VINGT-DIX-NEUF CENTIMES')
    expect(montantEnLettres(0.01)).toBe('ZÉRO DIRHAMS ET UN CENTIME')
  })

  it('singulier pour un dirham / un centime', () => {
    expect(montantEnLettres(1)).toBe('UN DIRHAM')
    expect(montantEnLettres(1.01)).toBe('UN DIRHAM ET UN CENTIME')
    expect(montantEnLettres(2.01)).toBe('DEUX DIRHAMS ET UN CENTIME')
    expect(montantEnLettres(1.5)).toBe('UN DIRHAM ET CINQUANTE CENTIMES')
    expect(montantEnLettres(21)).toBe('VINGT ET UN DIRHAMS')
    expect(montantEnLettres(1001)).toBe('MILLE UN DIRHAMS')
  })

  it('accords de cent / vingt devant mille et en fin de nombre', () => {
    expect(montantEnLettres(200000)).toBe('DEUX CENT MILLE DIRHAMS')
    expect(montantEnLettres(80000)).toBe('QUATRE-VINGT MILLE DIRHAMS')
    expect(montantEnLettres(280000)).toBe('DEUX CENT QUATRE-VINGT MILLE DIRHAMS')
    expect(montantEnLettres(200200)).toBe('DEUX CENT MILLE DEUX CENTS DIRHAMS')
    expect(montantEnLettres(80080)).toBe('QUATRE-VINGT MILLE QUATRE-VINGTS DIRHAMS')
    expect(montantEnLettres(280)).toBe('DEUX CENT QUATRE-VINGTS DIRHAMS')
    expect(montantEnLettres(300)).toBe('TROIS CENTS DIRHAMS')
    expect(montantEnLettres(10.8)).toBe('DIX DIRHAMS ET QUATRE-VINGTS CENTIMES')
  })

  it('mille invariable, million(s) au pluriel', () => {
    expect(montantEnLettres(3000)).toBe('TROIS MILLE DIRHAMS')
    expect(montantEnLettres(1000000)).toBe('UN MILLION DIRHAMS')
    expect(montantEnLettres(3000000)).toBe('TROIS MILLIONS DIRHAMS')
    expect(montantEnLettres(200000000)).toBe('DEUX CENTS MILLIONS DIRHAMS')
    expect(montantEnLettres(1200000)).toBe('UN MILLION DEUX CENT MILLE DIRHAMS')
  })

  it('montant non arrondi : arrondi au centime avant conversion (jamais « cent centimes »)', () => {
    // FacturePDF passe totalHT + TVA sans arrondi : 83,33 × 1,2 = 99,996 → affiché 100,00
    expect(montantEnLettres(99.996)).toBe('CENT DIRHAMS')
    expect(montantEnLettres(119.988)).toBe('CENT DIX-NEUF DIRHAMS ET QUATRE-VINGT-DIX-NEUF CENTIMES')
    expect(montantEnLettres(1.999)).toBe('DEUX DIRHAMS')
  })
})
