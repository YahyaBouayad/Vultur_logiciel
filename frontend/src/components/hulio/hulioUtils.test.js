import { describe, it, expect } from 'vitest'
import dayjs from 'dayjs'
import {
  repartir, livraisonsRestantes, dansPeriode, calculStockHulio, calculKpis, construirePatients, etatLivraison, normaliser,
} from './hulioUtils'

const j = (n) => dayjs().startOf('day').add(n, 'day').format('YYYY-MM-DD')

const traitement = (over = {}) => ({
  id: 1, client_id: 10, client_nom: 'Patient A', client_telephone: '0600', produit_id: 5, produit_nom: 'Hulio',
  statut: 'en_cours', date_debut: j(-30), date_fin: j(60), nombre_boites: 4, boites_livrees: 1, boites_planifiees: 3,
  pathologie: 'Uvéite', factures: [],
  livraisons: [
    { id: 1, statut: 'livrée', date_prevue: j(-20), date_livraison: j(-20), nombre_boites: 1 },
    { id: 2, statut: 'prévue', date_prevue: j(-2), date_rappel: j(-5), nombre_boites: 1 },
    { id: 3, statut: 'prévue', date_prevue: j(40), date_rappel: j(37), nombre_boites: 1 },
  ],
  ...over,
})

describe('hulioUtils', () => {
  it('repartir : répartit toutes les boîtes avec rappel 3 jours avant', () => {
    const l = repartir(dayjs(), null, 5, 2)
    expect(l.map(x => x.nombre_boites)).toEqual([2, 2, 1])
    expect(l[0].date_prevue.diff(l[0].date_rappel, 'day')).toBe(3)
  })

  it('livraisonsRestantes : planifie uniquement les boîtes non planifiées', () => {
    const n = livraisonsRestantes(traitement())
    expect(n.reduce((s, l) => s + l.nombre_boites, 0)).toBe(1)
    expect(n[0].date_prevue > j(40)).toBe(true)
    expect(livraisonsRestantes(traitement({ boites_planifiees: 4 }))).toEqual([])
  })

  it('dansPeriode : retards toujours inclus, futur selon la période', () => {
    expect(dansPeriode({ date_prevue: j(-2) }, '7')).toBe(true)
    expect(dansPeriode({ date_prevue: j(40) }, '30')).toBe(false)
    expect(dansPeriode({ date_prevue: j(40), date_rappel: j(0) }, '30')).toBe(true)
    expect(dansPeriode({ date_prevue: j(40) }, 'tout')).toBe(true)
  })

  it('etatLivraison : retard détecté', () => {
    expect(etatLivraison({ statut: 'prévue', date_prevue: j(-2) }).niveau).toBe('retard')
    expect(etatLivraison({ statut: 'prévue', date_prevue: j(10) }).niveau).toBe('avenir')
  })

  it('calculStockHulio : réservé et rupture prévue', () => {
    const [p] = calculStockHulio([{ id: 5, stock: '1', prix: '10' }], [traitement()])
    expect(p.reserve).toBe(2)
    expect(p.apres).toBe(-1)
    expect(p.dateRupture).toBe(j(40))
  })

  it('calculKpis et construirePatients', () => {
    const ts = [traitement(), traitement({ id: 2, client_id: 11, client_nom: 'B', statut: 'arrete' })]
    expect(calculKpis(ts)).toMatchObject({ patients: 1, retards: 1 })
    const ps = construirePatients([{ id: 10, nom: 'Patient A' }, { id: 12, nom: 'Sans traitement' }], ts)
    expect(ps).toHaveLength(3)
    const a = ps.find(p => p.id === 10)
    expect(a.prochaine.id).toBe(2)
    expect(a.retards).toBe(1)
    expect(ps.find(p => p.id === 11).prochaine).toBeNull()
    expect(ps.find(p => p.id === 12).traitements).toEqual([])
  })

  it('normaliser : sans accents ni majuscules', () => {
    expect(normaliser('Uvéite')).toBe('uveite')
  })
})
