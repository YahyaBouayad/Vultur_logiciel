import { describe, it, expect } from 'vitest'
import { sansAccents, filtrerTiers, totalLignes, formatMontant } from './tiersUtils'

const liste = [
  { id: 1, nom: 'Pharmacie Étoile', contact: 'Dr. Alaoui', mail: 'etoile@ph.ma', telephone: '+212 6 12 34 56 78', ice: '001234567000012' },
  { id: 2, nom: 'Clinique Atlas', contact: null, mail: null, telephone: null, ice: null },
]

describe('tiersUtils', () => {
  it('retire accents et majuscules', () => {
    expect(sansAccents('  Pharmacie ÉTOILE ')).toBe('pharmacie etoile')
    expect(sansAccents(null)).toBe('')
  })

  it('filtre sans accents, sur nom, contact, ICE', () => {
    expect(filtrerTiers(liste, 'etoile').map(t => t.id)).toEqual([1])
    expect(filtrerTiers(liste, 'ALAOUI').map(t => t.id)).toEqual([1])
    expect(filtrerTiers(liste, '0012345').map(t => t.id)).toEqual([1])
    expect(filtrerTiers(liste, 'atlas').map(t => t.id)).toEqual([2])
  })

  it('recherche vide : toute la liste', () => {
    expect(filtrerTiers(liste, '')).toBe(liste)
    expect(filtrerTiers(liste, '   ')).toBe(liste)
  })

  it('téléphone comparé sur les chiffres', () => {
    expect(filtrerTiers(liste, '612 34').map(t => t.id)).toEqual([1])
    expect(filtrerTiers(liste, '99999').map(t => t.id)).toEqual([])
  })

  it('total HT avec remise', () => {
    expect(totalLignes({ lignes: [{ quantite: 2, prix_unitaire: '10', remise: '50' }, { quantite: 1, prix_unitaire: 5 }] })).toBe(15)
    expect(totalLignes(null)).toBe(0)
  })

  it('formate un montant', () => {
    expect(formatMontant(1200).replace(/\s/g, ' ')).toBe('1 200,00 MAD')
  })
})
