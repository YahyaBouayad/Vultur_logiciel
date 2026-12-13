import { Card, Col, Divider, Row, Segmented, Typography, Select, Progress, Table, Button } from 'antd'
import {
  FileTextOutlined, TeamOutlined, WarningOutlined, InboxOutlined,
  ExclamationCircleOutlined, AppstoreOutlined, ShoppingCartOutlined,
  CarOutlined, WalletOutlined, SearchOutlined, MedicineBoxOutlined, FileDoneOutlined,
} from '@ant-design/icons'
import { useImpayes } from '../context/ImpayesContext'
import { useAuth } from '../context/AuthContext'
import { useNavigate } from 'react-router-dom'
import {
  ResponsiveContainer, AreaChart, Area,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'
import { useEffect, useState, useMemo } from 'react'
import api from '../api/axios'
import usePersistentState from '../hooks/usePersistentState'
import NomCellule from '../components/NomCellule'
import StatutPill from '../components/StatutPill'
import TuileTache from '../components/dashboard/TuileTache'
import BlocAFaire from '../components/dashboard/BlocAFaire'
import PanneauMois from '../components/dashboard/PanneauMois'
import { STATUT_BL } from '../utils/statuts'
import { COULEURS, POLICE_TITRE, TONS_STATUT } from '../theme'

const { Text } = Typography

const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Jun', 'Jul', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc']
const JOURS_SEMAINE = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

function getSalutation() {
  const h = new Date().getHours()
  return h < 18 ? 'Bonjour' : 'Bonsoir'
}

function getDateLabel() {
  const d = new Date()
  const jour = JOURS_SEMAINE[d.getDay()]
  return `${jour.charAt(0).toUpperCase() + jour.slice(1)} ${d.getDate()} ${MOIS_LONG[d.getMonth()]} ${d.getFullYear()}`
}

const pluriel = (n, s = 's') => (n > 1 ? s : '')
const fmtMAD = (v) => `${Number(v || 0).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} MAD`

// Ouvre la recherche globale du bandeau : même effet que Ctrl+K (écouté sur window par RechercheGlobale)
const ouvrirRecherche = () => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
}

const SEUIL = 5
// Même proposition que la page Produits : remonter le stock à 2 × le seuil d'alerte
const quantiteProposee = (p) => Math.max(1, Math.ceil(2 * SEUIL - Math.max(0, Number(p.stock) || 0)))
const urlCommander = (p) => `/demandes-achat?nouveau=1&produit=${p.id}&quantite=${quantiteProposee(p)}`

const totalBL = (bl) =>
  bl.lignes.reduce((s, l) => s + l.quantite * Number(l.prix_unitaire) * (1 - Number(l.remise || 0) / 100), 0)

function buildChartData(bons, periode) {
  const now = new Date()

  if (periode === '7j') {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now)
      d.setDate(d.getDate() - (6 - i))
      const dateStr = d.toDateString()
      const ca = bons
        .filter(b => b.statut === 'livré' && new Date(b.date).toDateString() === dateStr)
        .reduce((s, b) => s + totalBL(b), 0)
      return { label: `${d.getDate()}/${d.getMonth() + 1}`, CA: +ca.toFixed(2) }
    })
  }

  if (periode === '30j') {
    return Array.from({ length: 30 }, (_, i) => {
      const d = new Date(now)
      d.setDate(d.getDate() - (29 - i))
      const dateStr = d.toDateString()
      const ca = bons
        .filter(b => b.statut === 'livré' && new Date(b.date).toDateString() === dateStr)
        .reduce((s, b) => s + totalBL(b), 0)
      return { label: `${d.getDate()}/${d.getMonth() + 1}`, CA: +ca.toFixed(2) }
    })
  }

  if (periode === '3m') {
    return Array.from({ length: 13 }, (_, i) => {
      const end = new Date(now)
      end.setDate(end.getDate() - (12 - i) * 7)
      const start = new Date(end)
      start.setDate(start.getDate() - 6)
      const ca = bons
        .filter(b => { const d = new Date(b.date); return b.statut === 'livré' && d >= start && d <= end })
        .reduce((s, b) => s + totalBL(b), 0)
      return { label: `S${i + 1}`, CA: +ca.toFixed(2) }
    })
  }

  if (periode === '6m') {
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1)
      const ca = bons
        .filter(b => b.statut === 'livré' && new Date(b.date).getMonth() === d.getMonth() && new Date(b.date).getFullYear() === d.getFullYear())
        .reduce((s, b) => s + totalBL(b), 0)
      return { label: MOIS[d.getMonth()], CA: +ca.toFixed(2) }
    })
  }

  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (11 - i), 1)
    const ca = bons
      .filter(b => b.statut === 'livré' && new Date(b.date).getMonth() === d.getMonth() && new Date(b.date).getFullYear() === d.getFullYear())
      .reduce((s, b) => s + totalBL(b), 0)
    return { label: `${MOIS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, CA: +ca.toFixed(2) }
  })
}

const estCeMois = (dateStr) => {
  const d = new Date(dateStr)
  const n = new Date()
  return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear()
}

// Petite carte chiffrée, discrète (bas de page)
function PetitChiffre({ icone, titre, valeur, detail, onClick }) {
  return (
    <button
      type="button"
      className="vultur-tuile"
      onClick={onClick}
      style={{
        width: '100%', height: '100%', textAlign: 'left', cursor: 'pointer', font: 'inherit',
        background: COULEURS.blanc, border: `1px solid ${COULEURS.ligneDouce}`, borderRadius: 20,
        padding: '18px 20px', boxSizing: 'border-box', color: COULEURS.texte,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: COULEURS.texteSecond, fontSize: 15 }}>
        <span aria-hidden="true" style={{ color: COULEURS.bleu }}>{icone}</span>
        {titre}
      </div>
      <div style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 26, color: COULEURS.graphite, margin: '4px 0 2px' }}>
        {valeur}
      </div>
      <div style={{ color: COULEURS.texteSecond, fontSize: 14 }}>{detail}</div>
    </button>
  )
}

const styleCarte = { borderRadius: 20, border: `1px solid ${COULEURS.ligneDouce}`, background: COULEURS.blanc }
const styleTitreBloc = { margin: 0, fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 24, color: COULEURS.graphite }

export default function Dashboard() {
  const [chartPeriode, setChartPeriode] = usePersistentState('dashboard:periodeCA', '6m')
  const [blPeriode, setBlPeriode]       = usePersistentState('dashboard:periodeBL', 'mois')
  const [bons, setBons]                 = useState([])
  const [produits, setProduits]         = useState([])
  const [clients, setClients]           = useState([])
  const [factures, setFactures]         = useState([])
  const [hulio, setHulio]               = useState({ retards: 0, rappels: 0, total: 0 })
  const { impayes } = useImpayes()
  const { user } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    Promise.all([
      api.get('/bons-livraison', { params: { limit: 10000 } }),
      api.get('/produits'),
      api.get('/clients'),
    ]).then(([bl, p, c]) => {
      setBons(bl.data.items || [])
      setProduits(p.data)
      setClients(c.data)
    }).catch(() => {})

    api.get('/factures', { params: { limit: 10000 } })
      .then(f => setFactures(f.data.items || []))
      .catch(() => setFactures([]))

    // Même appel que le badge du menu (Layout) : rappels échus + livraisons Hulio en retard
    api.get('/hulio/alertes')
      .then(r => setHulio(r.data || { retards: 0, rappels: 0, total: 0 }))
      .catch(() => {})
  }, [])

  // ── CA mois en cours vs mois précédent ──────────────────────────────────
  const caMonthCurrent = useMemo(() => {
    const n = new Date()
    return bons
      .filter(b => {
        const d = new Date(b.date)
        return b.statut === 'livré' && d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear()
      })
      .reduce((s, b) => s + totalBL(b), 0)
  }, [bons])

  const caMonthPrev = useMemo(() => {
    const n = new Date()
    const prev = new Date(n.getFullYear(), n.getMonth() - 1, 1)
    return bons
      .filter(b => {
        const d = new Date(b.date)
        return b.statut === 'livré' && d.getMonth() === prev.getMonth() && d.getFullYear() === prev.getFullYear()
      })
      .reduce((s, b) => s + totalBL(b), 0)
  }, [bons])

  const caVariation = caMonthPrev > 0 ? ((caMonthCurrent - caMonthPrev) / caMonthPrev * 100) : null

  // ── Factures du mois (TTC, montants du serveur) et reste dû sur ces factures ──
  const factureMoisTTC = useMemo(
    () => factures.filter(f => f.statut !== 'annulée' && estCeMois(f.date_emission)).reduce((s, f) => s + (f.montant_ttc || 0), 0),
    [factures],
  )
  const resteMoisTTC = useMemo(
    () => impayes.filter(f => estCeMois(f.date_emission)).reduce((s, f) => s + (f.solde || 0), 0),
    [impayes],
  )

  // ── KPI ──────────────────────────────────────────────────────────────────
  // Impayés calculés par le serveur : factures émises avec un reste dû TTC (net des avoirs et paiements)
  const facturesImpayes = impayes
  const sommeImpayes    = useMemo(() => impayes.reduce((s, f) => s + (f.solde || 0), 0), [impayes])

  const clientsActifs = useMemo(() => {
    const ids = new Set(bons.filter(b => b.statut === 'livré').map(b => b.client_id))
    return ids.size
  }, [bons])

  const prodRupture        = useMemo(() => produits.filter(p => p.stock === 0 && !p.alerte_ignoree), [produits])
  const prodAlerte         = useMemo(() => produits.filter(p => p.stock > 0 && p.stock <= SEUIL && !p.alerte_ignoree), [produits])
  const produitsAlerteList = useMemo(() => [...prodRupture, ...prodAlerte], [prodRupture, prodAlerte])

  const blEnCours = useMemo(() => bons.filter(b => b.statut === 'brouillon' || b.statut === 'validé').length, [bons])
  const blLivres  = useMemo(() => bons.filter(b => b.statut === 'livré').length, [bons])
  const blValides = useMemo(() => bons.filter(b => b.statut === 'validé'), [bons])

  // ── BL filtrés par période (card statuts + non facturés) ─────────────────
  const bonsFiltresPeriode = useMemo(() => {
    const n = new Date()
    if (blPeriode === 'semaine') {
      const start = new Date(n)
      start.setDate(n.getDate() - 6)
      start.setHours(0, 0, 0, 0)
      return bons.filter(b => new Date(b.date) >= start)
    }
    if (blPeriode === 'mois') {
      return bons.filter(b => {
        const d = new Date(b.date)
        return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear()
      })
    }
    return bons
  }, [bons, blPeriode])

  const statutsBLPeriode = useMemo(() => {
    const total = bonsFiltresPeriode.length
    return {
      brouillon: bonsFiltresPeriode.filter(b => b.statut === 'brouillon').length,
      valide:    bonsFiltresPeriode.filter(b => b.statut === 'validé').length,
      livre:     bonsFiltresPeriode.filter(b => b.statut === 'livré').length,
      total,
    }
  }, [bonsFiltresPeriode])

  // Même règle que « BL non facturés » : livré, sans facture active, non encaissé directement
  const facturesBLIds = useMemo(
    () => new Set(factures.filter(f => f.statut !== 'annulée').map(f => f.bon_livraison_id)),
    [factures],
  )
  const blLivresNonFactures = useMemo(
    () => bonsFiltresPeriode.filter(b => b.statut === 'livré' && !facturesBLIds.has(b.id) && !b.encaisse),
    [bonsFiltresPeriode, facturesBLIds],
  )
  // Pour « À faire aujourd'hui » : la même règle, sans le filtre de période
  const blAFacturerTous = useMemo(
    () => bons.filter(b => b.statut === 'livré' && !facturesBLIds.has(b.id) && !b.encaisse),
    [bons, facturesBLIds],
  )

  const montantNonFacture = useMemo(
    () => blLivresNonFactures.reduce((s, b) => s + totalBL(b), 0),
    [blLivresNonFactures],
  )

  // ── Derniers BL triés par date desc ──────────────────────────────────────
  const derniersBL = useMemo(
    () => [...bons].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5),
    [bons],
  )

  const chartData = useMemo(() => buildChartData(bons, chartPeriode), [bons, chartPeriode])
  const barres6m  = useMemo(() => buildChartData(bons, '6m'), [bons])

  const chartOptions = [
    { value: '7j',  label: '7 jours' },
    { value: '30j', label: '30 jours' },
    { value: '3m',  label: '3 mois' },
    { value: '6m',  label: '6 mois' },
    { value: '1an', label: '1 an' },
  ]

  const facturesRetard  = useMemo(() => impayes.filter(i => i.niveau === 'retard' || i.niveau === 'critique'), [impayes])
  const nbAlertesRetard = facturesRetard.length

  const nomClient = (id) => clients.find(c => c.id === id)?.nom

  // ── « À faire aujourd'hui » : une ligne par sujet dont le compteur est > 0, par ordre d'importance ──
  const lignesAFaire = useMemo(() => {
    const lignes = []

    if (nbAlertesRetard > 0) {
      const montant = facturesRetard.reduce((s, f) => s + (f.solde || 0), 0)
      const nbClients = new Set(facturesRetard.map(f => f.client_id)).size
      lignes.push({
        cle: 'retard',
        ton: 'danger',
        icone: <ExclamationCircleOutlined />,
        phrase: nbAlertesRetard > 1
          ? `${nbAlertesRetard} factures sont en retard de paiement`
          : '1 facture est en retard de paiement',
        detail: `${fmtMAD(montant)} à encaisser auprès de ${nbClients} client${pluriel(nbClients)}`,
        bouton: 'Voir les factures',
        onClick: () => navigate('/factures?onglet=retard'),
      })
    }

    if (blValides.length > 0) {
      const seul = blValides.length === 1 ? blValides[0] : null
      lignes.push({
        cle: 'livrer',
        ton: 'info',
        icone: <CarOutlined />,
        phrase: seul
          ? `Le bon de livraison n° ${seul.id} est prêt à livrer`
          : `${blValides.length} bons de livraison sont prêts à livrer`,
        detail: seul
          ? [clients.find(c => c.id === seul.client_id)?.nom, `${seul.lignes.length} produit${pluriel(seul.lignes.length)}`, fmtMAD(totalBL(seul))].filter(Boolean).join(' · ')
          : `${fmtMAD(blValides.reduce((s, b) => s + totalBL(b), 0))} au total`,
        bouton: 'Livrer et facturer',
        onClick: () => navigate(seul ? `/bons-livraison?ouvrir=${seul.id}` : '/bons-livraison'),
      })
    }

    if (blAFacturerTous.length > 0) {
      const seul = blAFacturerTous.length === 1 ? blAFacturerTous[0] : null
      lignes.push({
        cle: 'facturer',
        ton: 'alerte',
        icone: <FileDoneOutlined />,
        phrase: seul
          ? `Le bon de livraison n° ${seul.id} est livré mais pas encore facturé`
          : `${blAFacturerTous.length} bons livrés ne sont pas encore facturés`,
        detail: `${fmtMAD(blAFacturerTous.reduce((s, b) => s + totalBL(b), 0))} à facturer`,
        bouton: 'Facturer',
        onClick: () => navigate(seul ? `/bons-livraison?ouvrir=${seul.id}` : '/bons-livraison'),
      })
    }

    if (produitsAlerteList.length > 0) {
      const seul = produitsAlerteList.length === 1 ? produitsAlerteList[0] : null
      const n = produitsAlerteList.length
      lignes.push({
        cle: 'stock',
        ton: prodRupture.length > 0 ? 'danger' : 'alerte',
        icone: <InboxOutlined />,
        phrase: seul
          ? (seul.stock === 0 ? `${seul.nom} est en rupture de stock` : `${seul.nom} est presque épuisé`)
          : `${n} produits sont épuisés ou presque`,
        detail: seul
          ? (seul.stock === 0 ? 'Plus aucune unité en stock' : `Il reste ${seul.stock} unité${pluriel(seul.stock)}`)
          : `${prodRupture.length} en rupture · ${prodAlerte.length} avec moins de ${SEUIL + 1} unités`,
        bouton: seul ? 'Commander' : 'Voir et commander',
        // Comme avant : commande pré-remplie en un clic pour les 3 premiers produits
        raccourcis: seul ? [] : produitsAlerteList.slice(0, 3).map(p => ({
          cle: p.id,
          libelle: `Commander ${p.nom}`,
          onClick: () => navigate(urlCommander(p)),
        })),
        onClick: () => navigate(seul
          ? urlCommander(seul)
          : (prodRupture.length > 0 ? '/produits?filtre=rupture' : '/produits?filtre=faible')),
      })
    }

    if (hulio.total > 0) {
      const morceaux = []
      if (hulio.retards > 0) morceaux.push(`${hulio.retards} livraison${pluriel(hulio.retards)} en retard`)
      if (hulio.rappels > 0) morceaux.push(`${hulio.rappels} rappel${pluriel(hulio.rappels)} à faire`)
      lignes.push({
        cle: 'hulio',
        ton: hulio.retards > 0 ? 'danger' : 'info',
        icone: <MedicineBoxOutlined />,
        phrase: `Suivi Hulio : ${morceaux.join(' et ')}`,
        detail: 'Patients Hulio à contacter ou à livrer',
        bouton: 'Ouvrir le suivi',
        onClick: () => navigate('/suivi-hulio'),
      })
    }

    const nbAutresImpayes = facturesImpayes.length - nbAlertesRetard
    if (nbAutresImpayes > 0) {
      const montant = sommeImpayes - facturesRetard.reduce((s, f) => s + (f.solde || 0), 0)
      lignes.push({
        cle: 'impayes',
        ton: 'neutre',
        icone: <WalletOutlined />,
        phrase: nbAutresImpayes > 1
          ? `${nbAutresImpayes} factures restent à encaisser`
          : '1 facture reste à encaisser',
        detail: `${fmtMAD(montant)} TTC, pas encore en retard`,
        bouton: 'Voir les impayés',
        onClick: () => navigate('/factures?onglet=impayes'),
      })
    }

    return lignes
  }, [nbAlertesRetard, facturesRetard, blValides, blAFacturerTous, produitsAlerteList, prodRupture, prodAlerte, hulio, facturesImpayes, sommeImpayes, clients, navigate])

  const colonnesBL = [
    {
      title: 'N°',
      dataIndex: 'id',
      width: 80,
      render: v => <Text strong>{v}</Text>,
    },
    {
      title: 'Client',
      dataIndex: 'client_id',
      render: id => <NomCellule nom={nomClient(id)} strong={false} />,
    },
    {
      title: 'Date',
      dataIndex: 'date',
      width: 120,
      render: v => new Date(v).toLocaleDateString('fr-FR'),
    },
    {
      title: 'Montant',
      key: 'total',
      width: 150,
      align: 'right',
      render: (_, r) => <span style={{ whiteSpace: 'nowrap' }}>{totalBL(r).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} MAD</span>,
    },
    {
      title: 'Statut',
      dataIndex: 'statut',
      width: 140,
      render: v => {
        const s = STATUT_BL[v]
        return s ? <StatutPill ton={s.ton} taille="petit">{s.libelle}</StatutPill> : v
      },
    },
    {
      title: 'Action',
      key: 'action',
      width: 110,
      render: (_, r) => (
        <Button onClick={(e) => { e.stopPropagation(); navigate(`/bons-livraison?ouvrir=${r.id}`) }}>
          Ouvrir
        </Button>
      ),
    },
  ]

  const moisNomPrev = MOIS_LONG[new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).getMonth()]
  const prenom = (user?.nom || '').trim().split(/\s+/)[0]

  const barreStatut = (libelle, valeur, couleur) => (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
        <Text style={{ fontSize: 15, color: COULEURS.texteSecond }}>{libelle}</Text>
        <Text style={{ fontSize: 15, fontWeight: 700 }}>{valeur}</Text>
      </div>
      <Progress
        percent={statutsBLPeriode.total ? Math.round(valeur / statutsBLPeriode.total * 100) : 0}
        showInfo={false}
        strokeColor={couleur}
        size="small"
      />
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
      {/* Date + salutation */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <p style={{ margin: 0, color: COULEURS.texteSecond, fontSize: 17 }}>{getDateLabel()}</p>
        <h1 style={{ margin: 0, fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 38, lineHeight: 1.15, color: COULEURS.graphite }}>
          {getSalutation()}{prenom ? ` ${prenom}` : ''}, que voulez-vous faire&#160;?
        </h1>
      </div>

      {/* Tâches principales */}
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={12} lg={6}>
          <TuileTache
            sombre
            icone={<CarOutlined />}
            titre="Faire une livraison"
            phrase="Nouveau bon de livraison pour un client"
            onClick={() => navigate('/bons-livraison?nouveau=1')}
          />
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <TuileTache
            icone={<WalletOutlined />}
            titre="Encaisser un paiement"
            phrase="Un client vient de régler une facture"
            onClick={() => navigate('/factures?onglet=impayes')}
          />
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <TuileTache
            icone={<ShoppingCartOutlined />}
            titre="Commander du stock"
            phrase="Préparer une demande d'achat fournisseur"
            onClick={() => navigate('/demandes-achat?nouveau=1')}
          />
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <TuileTache
            icone={<SearchOutlined />}
            titre="Trouver un document"
            phrase="Facture, BL, client ou produit"
            onClick={ouvrirRecherche}
          />
        </Col>
      </Row>

      {/* À faire + Ce mois-ci */}
      <Row gutter={[24, 24]} align="stretch">
        <Col xs={24} lg={15}>
          <BlocAFaire lignes={lignesAFaire} />
        </Col>
        <Col xs={24} lg={9}>
          <PanneauMois
            ca={caMonthCurrent}
            variation={caVariation}
            moisPrecedent={moisNomPrev}
            factureTTC={factureMoisTTC}
            resteTTC={resteMoisTTC}
            barres={barres6m}
          />
        </Col>
      </Row>

      {/* Dernières livraisons */}
      <section style={{ ...styleCarte, padding: '26px 28px 12px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 14 }}>
          <h2 style={styleTitreBloc}>Dernières livraisons</h2>
          <a onClick={() => navigate('/bons-livraison')} style={{ fontWeight: 700, fontSize: 16, color: COULEURS.graphite }}>
            Voir tous les bons de livraison
          </a>
        </div>
        <Table
          dataSource={derniersBL}
          rowKey="id"
          pagination={false}
          columns={colonnesBL}
          scroll={{ x: 680 }}
          locale={{ emptyText: 'Aucun bon de livraison' }}
          onRow={(r) => ({ onClick: () => navigate(`/bons-livraison?ouvrir=${r.id}`), style: { cursor: 'pointer' } })}
        />
      </section>

      {/* Autres chiffres (version discrète des anciens indicateurs) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <h2 style={{ ...styleTitreBloc, fontSize: 22 }}>Autres chiffres</h2>

        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} lg={6}>
            <PetitChiffre
              icone={<ExclamationCircleOutlined />}
              titre="Factures impayées"
              valeur={facturesImpayes.length}
              detail={`Solde : ${sommeImpayes.toFixed(2)} MAD TTC`}
              onClick={() => navigate('/factures?onglet=impayes')}
            />
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <PetitChiffre
              icone={<TeamOutlined />}
              titre="Clients actifs"
              valeur={clientsActifs}
              detail={`${clients.length} clients au total`}
              onClick={() => navigate('/clients')}
            />
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <PetitChiffre
              icone={<AppstoreOutlined />}
              titre="Produits catalogue"
              valeur={produits.length}
              detail={`${prodRupture.length} rupture${prodRupture.length !== 1 ? 's' : ''} · ${prodAlerte.length} stock${prodAlerte.length !== 1 ? 's' : ''} faible${prodAlerte.length !== 1 ? 's' : ''}`}
              onClick={() => navigate(
                prodRupture.length > 0 ? '/produits?filtre=rupture'
                  : prodAlerte.length > 0 ? '/produits?filtre=faible' : '/produits'
              )}
            />
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <PetitChiffre
              icone={<FileTextOutlined />}
              titre="BL en cours"
              valeur={blEnCours}
              detail={`${blLivres} BL livré${blLivres !== 1 ? 's' : ''} au total`}
              onClick={() => navigate('/bons-livraison')}
            />
          </Col>
        </Row>

        <Row gutter={[16, 16]}>
          {/* Statuts BL + non facturés avec filtre période */}
          <Col xs={24} lg={10}>
            <Card
              title="Bons de livraison"
              style={{ ...styleCarte, height: '100%' }}
              extra={
                <Segmented
                  options={[
                    { value: 'semaine', label: '7 j' },
                    { value: 'mois',    label: 'Mois' },
                    { value: 'tout',    label: 'Tout' },
                  ]}
                  value={blPeriode}
                  onChange={setBlPeriode}
                />
              }
            >
              {barreStatut('Brouillon', statutsBLPeriode.brouillon, '#9aa6b6')}
              {barreStatut('Validé', statutsBLPeriode.valide, COULEURS.bleu)}
              {barreStatut('Livré', statutsBLPeriode.livre, TONS_STATUT.succes.couleur)}

              <Divider style={{ margin: '8px 0 12px' }} />

              {blLivresNonFactures.length === 0 ? (
                <Text type="secondary" style={{ fontSize: 15 }}>✓ Tous les BL livrés sont facturés</Text>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 15 }}>
                    <WarningOutlined style={{ color: TONS_STATUT.alerte.couleur, marginRight: 6 }} />
                    <strong>{blLivresNonFactures.length}</strong> BL non facturé{blLivresNonFactures.length > 1 ? 's' : ''}{' '}
                    <Text type="secondary" style={{ fontSize: 15 }}>
                      ({montantNonFacture.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} MAD)
                    </Text>
                  </Text>
                  <Button onClick={() => navigate('/bons-livraison')}>Voir les BL</Button>
                </div>
              )}
            </Card>
          </Col>

          {/* Évolution du CA */}
          <Col xs={24} lg={14}>
            <Card
              title="Évolution du chiffre d'affaires"
              style={{ ...styleCarte, height: '100%' }}
              extra={
                <Select
                  value={chartPeriode}
                  onChange={setChartPeriode}
                  options={chartOptions}
                  style={{ width: 130 }}
                  aria-label="Période du graphique"
                />
              }
            >
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart data={chartData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                  <defs>
                    <linearGradient id="caGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor={COULEURS.bleu} stopOpacity={0.18} />
                      <stop offset="95%" stopColor={COULEURS.bleu} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={COULEURS.ligneDouce} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 13, fill: COULEURS.texteSecond }}
                    interval={chartPeriode === '30j' ? 4 : 'preserveStartEnd'}
                  />
                  <YAxis
                    tick={{ fontSize: 13, fill: COULEURS.texteSecond }}
                    tickFormatter={v => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}
                  />
                  <Tooltip formatter={(v) => [`${Number(v).toFixed(2)} MAD`, 'CA']} />
                  <Area
                    type="monotone"
                    dataKey="CA"
                    stroke={COULEURS.bleu}
                    strokeWidth={2}
                    fill="url(#caGrad)"
                    dot={chartPeriode === '7j' ? { r: 4 } : false}
                    activeDot={{ r: 5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </Card>
          </Col>
        </Row>
      </div>
    </div>
  )
}
