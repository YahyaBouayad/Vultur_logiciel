import { describe, expect, it } from 'vitest'
import {
  fmtQte, fmtMontant, fmtEcart, fmtDateIso, grouperParType,
  etatStockCsv, calculerTotauxEcarts, motifLabel, arrondiPy, csvTexte, dateDepuisUtc, fmtDateHeure,
} from './stock'

describe('formatage', () => {
  it('quantités : 3 décimales max, sans zéros inutiles', () => {
    expect(fmtQte(12)).toBe('12')
    expect(fmtQte(3.5)).toBe('3,5')
    expect(fmtQte(0.1234)).toBe('0,123')
    expect(fmtQte(1234.25)).toBe('1 234,25')
    expect(fmtQte(null)).toBe('—')
    expect(fmtQte(-2)).toBe('−2')
  })
  it('montants', () => {
    expect(fmtMontant(1234.5)).toBe('1 234,50')
    expect(fmtMontant(-10)).toBe('−10,00')
    expect(fmtMontant(null)).toBe('—')
  })
  it('écarts signés', () => {
    expect(fmtEcart(3)).toBe('+3')
    expect(fmtEcart(-2.5)).toBe('−2,5')
    expect(fmtEcart(0)).toBe('0')
  })
  it('dates ISO', () => {
    expect(fmtDateIso('2026-12-13')).toBe('13/12/2026')
  })
  it('libellés de motif', () => {
    expect(motifLabel('perte_vol')).toBe('Perte / vol')
    expect(motifLabel(null)).toBe('')
  })
})

describe('grouperParType', () => {
  it('groupe en conservant l’ordre, null → Sans type', () => {
    const g = grouperParType([{ type_produit: 'A' }, { type_produit: null }, { type_produit: 'A' }])
    expect(g.map(x => [x.type, x.lignes.length])).toEqual([['A', 2], ['Sans type', 1]])
  })
})

describe('etatStockCsv', () => {
  it('séparateur ;, virgule décimale, échappement', () => {
    const csv = etatStockCsv({
      lignes: [{ type_produit: null, reference: 'R1', nom: 'Crème "riche"; 50ml', unite: 'unité',
        stock: 2.5, prix_vente: 10, valeur_vente: 25, prix_achat: null, valeur_achat: null }],
      totaux: { nb_produits: 1, quantites_par_unite: { unité: 2.5 }, valeur_vente: 25, valeur_achat: 0, nb_sans_prix_achat: 1 },
    })
    const lignes = csv.split('\r\n')
    expect(lignes[0].split(';')).toHaveLength(9)
    expect(lignes[1]).toBe('Sans type;R1;"Crème ""riche""; 50ml";unité;2,5;10,00;25,00;;')
    expect(csv).toContain('1 produit(s) sans prix d\'achat')
  })
})

describe('calculerTotauxEcarts', () => {
  it('gains, pertes, net aux deux prix', () => {
    const t = calculerTotauxEcarts([
      { stock_theorique: 10, quantite_comptee: 12, prix_vente: 5, prix_achat: 3 },
      { stock_theorique: 10, quantite_comptee: 9, prix_vente: 4, prix_achat: null },
      { stock_theorique: 10, quantite_comptee: null, prix_vente: 4, prix_achat: 1 },
      { stock_theorique: 1, quantite_comptee: 1, prix_vente: 4, prix_achat: 1 },
    ])
    expect(t).toMatchObject({
      nb_lignes: 4, nb_comptees: 3, nb_ecarts: 2,
      gains_vente: 10, pertes_vente: -4, ecart_net_vente: 6,
      gains_achat: 6, pertes_achat: 0, ecart_net_achat: 6, nb_sans_prix_achat: 1,
    })
  })
})

describe('arrondiPy (aligné sur round() de Python)', () => {
  it('demi au pair sur la valeur binaire exacte', () => {
    expect(arrondiPy(0.125, 2)).toBe(0.12)     // égalité exacte → pair
    expect(arrondiPy(0.375, 2)).toBe(0.38)
    expect(arrondiPy(2.675, 2)).toBe(2.67)     // 2,67499999… en binaire
    expect(arrondiPy(14.875, 2)).toBe(14.88)
    expect(arrondiPy(-0.125, 2)).toBe(-0.12)
    expect(arrondiPy(1234.5678, 3)).toBe(1234.568)
    expect(arrondiPy(-0.001, 2)).toBe(0)
  })
})

describe('calculerTotauxEcarts : arrondi par ligne comme le backend', () => {
  it('chaque ligne est arrondie à 2 décimales avant la somme', () => {
    // 3 lignes de +1 × 0,125 : backend = 3 × round(0,125, 2) = 3 × 0,12 = 0,36 (et non 0,38)
    const lignes = [1, 2, 3].map(() => ({ stock_theorique: 0, quantite_comptee: 1, prix_vente: 0.125, prix_achat: 0.005 }))
    const t = calculerTotauxEcarts(lignes)
    expect(t.gains_vente).toBe(0.36)
    // 0,005 vaut 0,00500000000000000010… en binaire → 0,01 par ligne → 0,03 (somme brute : 0,015 → 0,02)
    expect(t.gains_achat).toBe(0.03)
    expect(t.ecart_net_vente).toBe(0.36)
  })
  it('pertes et net', () => {
    const t = calculerTotauxEcarts([
      { stock_theorique: 3, quantite_comptee: 0, prix_vente: 33.335, prix_achat: null },  // −100,00499… → −100 (Python)
      { stock_theorique: 0, quantite_comptee: 2, prix_vente: 0.125, prix_achat: null },  // +0,25
    ])
    expect(t.pertes_vente).toBe(-100)
    expect(t.gains_vente).toBe(0.25)
    expect(t.ecart_net_vente).toBe(-99.75)
    expect(t.nb_sans_prix_achat).toBe(2)
  })
})

describe('fmtDateHeure : dates sans fuseau = UTC', () => {
  it('ajoute Z si la chaîne n’a ni Z ni décalage', () => {
    expect(dateDepuisUtc('2026-12-31T23:30:00').toISOString()).toBe('2026-12-31T23:30:00.000Z')
    expect(dateDepuisUtc('2026-12-31T23:30:00.123456').getTime()).toBe(Date.UTC(2026, 11, 31, 23, 30, 0, 123))
    expect(dateDepuisUtc('2026-12-31T23:30:00Z').toISOString()).toBe('2026-12-31T23:30:00.000Z')
    expect(dateDepuisUtc('2026-12-31T23:30:00+01:00').toISOString()).toBe('2026-12-31T22:30:00.000Z')
    expect(fmtDateHeure('2026-12-31T23:30:00')).toBe(fmtDateHeure('2026-12-31T23:30:00Z'))
    expect(fmtDateHeure(null)).toBe('—')
  })
})

describe('CSV : décimales, injection de formule, signe moins', () => {
  const etat = (ligne, totaux = {}) => etatStockCsv({
    lignes: [{ type_produit: 'Cosmétique', reference: 'R1', nom: 'Crème', unite: 'unité', stock: 1,
      prix_vente: 10, valeur_vente: 10, prix_achat: 1, valeur_achat: 1, ...ligne }],
    totaux: { nb_produits: 1, quantites_par_unite: { unité: 1 }, valeur_vente: 10, valeur_achat: 1,
      nb_sans_prix_achat: 0, ...totaux },
  }).split('\r\n')

  it('prix d’achat jusqu’à 4 décimales, sans zéros inutiles', () => {
    expect(etat({ prix_achat: 12.3456 })[1].split(';')[7]).toBe('12,3456')
    expect(etat({ prix_achat: 12.345 })[1].split(';')[7]).toBe('12,345')
    expect(etat({ prix_achat: 12.5 })[1].split(';')[7]).toBe('12,50')
    expect(etat({ prix_achat: 30 })[1].split(';')[7]).toBe('30,00')
  })
  it('préfixe ’ devant =, +, -, @, tabulation, retour chariot (cellules texte)', () => {
    expect(csvTexte('=SOMME(A1)')).toBe("'=SOMME(A1)")
    expect(csvTexte('+33')).toBe("'+33")
    expect(csvTexte('-x')).toBe("'-x")
    expect(csvTexte('@cmd')).toBe("'@cmd")
    expect(csvTexte('\tA')).toBe("'\tA")
    expect(csvTexte('\rA')).toBe("'\rA")
    expect(csvTexte('Crème')).toBe('Crème')
    const l = etat({ nom: '=HYPERLINK("x")', reference: '@R', unite: '+u' })[1].split(';')
    expect(l[1]).toBe("'@R")
    expect(l[2]).toBe('"\'=HYPERLINK(""x"")"')
    expect(l[3]).toBe("'+u")
  })
  it('signe moins ASCII partout, y compris la ligne TOTAL ; nombres négatifs non préfixés', () => {
    const lignes = etat({ stock: -2.5, valeur_vente: -25, valeur_achat: -2.5 },
      { quantites_par_unite: { unité: -2.5 }, valeur_vente: -25, valeur_achat: -2.5 })
    const csv = lignes.join('\n')
    expect(csv).not.toContain('−')
    expect(lignes[1].split(';')[4]).toBe('-2,5')
    expect(lignes[1].split(';')[6]).toBe('-25,00')
    const total = lignes.find(x => x.startsWith('TOTAL')).split(';')
    expect(total[2]).toBe("'-2,5 unité")
    expect(total[6]).toBe('-25,00')
    expect(total[8]).toBe('-2,50')
  })
})
