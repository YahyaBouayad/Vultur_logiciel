import { Card, Col, Divider, Row, Segmented, Statistic, Typography, Select, Alert, Progress, Tag, Table, Button } from 'antd'
import {
  ArrowUpOutlined, ArrowDownOutlined, FileTextOutlined, TeamOutlined, WarningOutlined,
  PlusOutlined, UserAddOutlined, InboxOutlined, RightOutlined,
  ExclamationCircleOutlined, AppstoreOutlined, CalendarOutlined, ShoppingCartOutlined,
} from '@ant-design/icons'
import { useImpayes } from '../context/ImpayesContext'
import { useNavigate } from 'react-router-dom'
import {
  ResponsiveContainer, AreaChart, Area,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'
import { useEffect, useState, useMemo } from 'react'
import api from '../api/axios'
import usePersistentState from '../hooks/usePersistentState'

const { Title, Text } = Typography

const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Jun', 'Jul', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc']
const JOURS_SEMAINE = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

function getSalutation() {
  const h = new Date().getHours()
  return h < 18 ? 'Bonjour' : 'Bonsoir'
}

function getDateLabel() {
  const d = new Date()
  return `${JOURS_SEMAINE[d.getDay()]} ${d.getDate()} ${MOIS_LONG[d.getMonth()]} ${d.getFullYear()}`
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

export default function Dashboard() {
  const [chartPeriode, setChartPeriode] = usePersistentState('dashboard:periodeCA', '6m')
  const [blPeriode, setBlPeriode]       = usePersistentState('dashboard:periodeBL', 'mois')
  const [bons, setBons]                 = useState([])
  const [produits, setProduits]         = useState([])
  const [clients, setClients]           = useState([])
  const [factures, setFactures]         = useState([])
  const { impayes } = useImpayes()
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

  // ── KPI Row 1 ────────────────────────────────────────────────────────────
  // Impayés calculés par le serveur : factures émises avec un reste dû TTC (net des avoirs et paiements)
  const facturesImpayes = impayes
  const sommeImpayes    = useMemo(() => impayes.reduce((s, f) => s + (f.solde || 0), 0), [impayes])

  const clientsActifs = useMemo(() => {
    const ids = new Set(bons.filter(b => b.statut === 'livré').map(b => b.client_id))
    return ids.size
  }, [bons])

  // ── KPI Row 2 ────────────────────────────────────────────────────────────
  const prodRupture        = useMemo(() => produits.filter(p => p.stock === 0 && !p.alerte_ignoree), [produits])
  const prodAlerte         = useMemo(() => produits.filter(p => p.stock > 0 && p.stock <= SEUIL && !p.alerte_ignoree), [produits])
  const produitsAlerteList = useMemo(() => [...prodRupture, ...prodAlerte], [prodRupture, prodAlerte])

  const blEnCours = useMemo(() => bons.filter(b => b.statut === 'brouillon' || b.statut === 'validé').length, [bons])
  const blLivres  = useMemo(() => bons.filter(b => b.statut === 'livré').length, [bons])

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

  const blLivresNonFactures = useMemo(() => {
    const facturesBLIds = new Set(factures.filter(f => f.statut !== 'annulée').map(f => f.bon_livraison_id))
    return bonsFiltresPeriode.filter(b => b.statut === 'livré' && !facturesBLIds.has(b.id) && !b.encaisse)
  }, [bonsFiltresPeriode, factures])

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

  const chartOptions = [
    { value: '7j',  label: '7 jours' },
    { value: '30j', label: '30 jours' },
    { value: '3m',  label: '3 mois' },
    { value: '6m',  label: '6 mois' },
    { value: '1an', label: '1 an' },
  ]

  const actionCards = [
    { icon: <PlusOutlined style={{ fontSize: 22 }} />,     title: 'Nouveau BL',          color: '#3b82f6', bg: '#eff6ff', action: () => navigate('/bons-livraison?nouveau=1') },
    { icon: <UserAddOutlined style={{ fontSize: 22 }} />,  title: 'Ajouter un client',   color: '#10b981', bg: '#f0fdf4', action: () => navigate('/clients?nouveau=1') },
    { icon: <InboxOutlined style={{ fontSize: 22 }} />,    title: 'Vérifier le stock',   color: '#f59e0b', bg: '#fffbeb', action: () => navigate('/produits') },
    { icon: <FileTextOutlined style={{ fontSize: 22 }} />, title: 'Factures impayées',   color: '#8b5cf6', bg: '#f5f3ff', action: () => navigate('/factures?onglet=impayes') },
  ]

  const nbAlertesRetard = impayes.filter(i => i.niveau === 'retard' || i.niveau === 'critique').length

  const colonnesBL = [
    {
      title: 'N°',
      dataIndex: 'id',
      width: 60,
      render: v => <Text code>#{v}</Text>,
    },
    {
      title: 'Client',
      dataIndex: 'client_id',
      render: id => { const c = clients.find(c => c.id === id); return c?.nom || '—' },
    },
    {
      title: 'Date',
      dataIndex: 'date',
      width: 110,
      render: v => new Date(v).toLocaleDateString('fr-FR'),
    },
    {
      title: 'Total',
      key: 'total',
      width: 140,
      render: (_, r) => <Text strong>{totalBL(r).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} MAD</Text>,
    },
    {
      title: 'Statut',
      dataIndex: 'statut',
      width: 100,
      render: v => {
        const color = { brouillon: 'default', validé: 'processing', livré: 'success' }
        const label = { brouillon: 'Brouillon', validé: 'Validé', livré: 'Livré' }
        return <Tag color={color[v]}>{label[v]}</Tag>
      },
    },
    {
      title: '',
      key: 'action',
      width: 90,
      render: (_, r) => (
        <Button
          size="small"
          onClick={(e) => { e.stopPropagation(); navigate(`/bons-livraison?ouvrir=${r.id}`) }}
        >
          Ouvrir
        </Button>
      ),
    },
  ]

  const moisNomCurrent = MOIS_LONG[new Date().getMonth()]
  const moisNomPrev    = MOIS_LONG[new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).getMonth()]

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <Title level={4} style={{ margin: 0, color: '#1e293b' }}>{getSalutation()} 👋</Title>
          <Text type="secondary">Vue d'ensemble de votre activité</Text>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '6px 14px' }}>
          <CalendarOutlined style={{ color: '#64748b', fontSize: 13 }} />
          <Text style={{ fontSize: 13, color: '#475569', textTransform: 'capitalize' }}>{getDateLabel()}</Text>
        </div>
      </div>

      {nbAlertesRetard > 0 && (
        <Alert
          type="error"
          showIcon
          title={
            <span>
              <strong>{nbAlertesRetard} facture{nbAlertesRetard > 1 ? 's' : ''} en retard de paiement</strong>
              {' — '}
              <a onClick={() => navigate('/factures?onglet=retard')} style={{ color: '#dc2626', textDecoration: 'underline', cursor: 'pointer' }}>
                Voir les factures en retard
              </a>
            </span>
          }
          style={{ marginBottom: 20, borderRadius: 8 }}
        />
      )}

      {/* Actions rapides */}
      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        {actionCards.map((card, i) => (
          <Col xs={24} sm={12} lg={6} key={i}>
            <Card
              hoverable
              onClick={card.action}
              style={{
                borderRadius: 10,
                cursor: 'pointer',
                background: card.bg,
                border: `1px solid ${card.color}33`,
              }}
              styles={{ body: { padding: '14px 20px' } }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ color: card.color }}>{card.icon}</div>
                  <Text strong style={{ fontSize: 15, color: '#1e293b' }}>{card.title}</Text>
                </div>
                <RightOutlined style={{ color: card.color, fontSize: 13 }} />
              </div>
            </Card>
          </Col>
        ))}
      </Row>

      {/* KPI Row 1 */}
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={12} lg={6}>
          <Card style={{ borderRadius: 10, borderTop: '3px solid #10b981' }}>
            <Statistic
              title={`CA — ${moisNomCurrent.charAt(0).toUpperCase() + moisNomCurrent.slice(1)}`}
              value={caMonthCurrent.toFixed(2)}
              suffix="MAD"
              styles={{ content: { color: '#10b981', fontWeight: 700 } }}
            />
            {caVariation !== null ? (
              <Text style={{ fontSize: 13, color: caVariation >= 0 ? '#10b981' : '#ef4444' }}>
                {caVariation >= 0 ? <ArrowUpOutlined /> : <ArrowDownOutlined />}
                {' '}{Math.abs(caVariation).toFixed(1)}% vs {moisNomPrev}
              </Text>
            ) : (
              <Text type="secondary" style={{ fontSize: 13 }}>Pas de données le mois précédent</Text>
            )}
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card
            style={{ borderRadius: 10, borderTop: '3px solid #ef4444', cursor: 'pointer' }}
            onClick={() => navigate('/factures?onglet=impayes')}
            hoverable
          >
            <Statistic
              title="Factures impayées"
              value={facturesImpayes.length}
              styles={{ content: { color: '#ef4444', fontWeight: 700 } }}
              prefix={<ExclamationCircleOutlined />}
            />
            <Text type="secondary" style={{ fontSize: 13 }}>
              Solde : <Text strong style={{ color: '#ef4444' }}>{sommeImpayes.toFixed(2)} MAD TTC</Text>
            </Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card style={{ borderRadius: 10, borderTop: '3px solid #3b82f6', cursor: 'pointer' }} hoverable onClick={() => navigate('/clients')}>
            <Statistic
              title="Clients actifs"
              value={clientsActifs}
              styles={{ content: { color: '#3b82f6', fontWeight: 700 } }}
              prefix={<TeamOutlined />}
            />
            <Text type="secondary" style={{ fontSize: 13 }}>{clients.length} clients au total</Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card style={{ borderRadius: 10, borderTop: '3px solid #8b5cf6', cursor: 'pointer' }} hoverable onClick={() => navigate('/produits')}>
            <Statistic
              title="Produits catalogue"
              value={produits.length}
              styles={{ content: { color: '#8b5cf6', fontWeight: 700 } }}
              prefix={<AppstoreOutlined />}
            />
            <Text type="secondary" style={{ fontSize: 13 }}>
              {prodRupture.length} rupture{prodRupture.length !== 1 ? 's' : ''} · {prodAlerte.length} alerte{prodAlerte.length !== 1 ? 's' : ''}
            </Text>
          </Card>
        </Col>
      </Row>

      {/* KPI Row 2 */}
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={12} lg={6}>
          <Card style={{ borderRadius: 10, borderTop: '3px solid #f59e0b', cursor: 'pointer' }} hoverable onClick={() => navigate('/bons-livraison')}>
            <Statistic
              title="BL en cours"
              value={blEnCours}
              styles={{ content: { color: '#f59e0b', fontWeight: 700 } }}
              prefix={<FileTextOutlined />}
            />
            <Text type="secondary" style={{ fontSize: 13 }}>{blLivres} BL livré{blLivres !== 1 ? 's' : ''} au total</Text>
          </Card>
        </Col>

        {/* Alertes stock avec mini-liste : chaque produit propose « Commander » */}
        <Col xs={24} sm={12} lg={6}>
          <Card style={{ borderRadius: 10, borderTop: `3px solid ${produitsAlerteList.length > 0 ? '#ef4444' : '#10b981'}` }}>
            <div
              style={{ cursor: 'pointer' }}
              onClick={() => navigate(
                prodRupture.length > 0 ? '/produits?filtre=rupture'
                  : prodAlerte.length > 0 ? '/produits?filtre=faible' : '/produits'
              )}
            >
              <Statistic
                title="Alertes stock"
                value={produitsAlerteList.length}
                styles={{ content: { color: produitsAlerteList.length > 0 ? '#ef4444' : '#10b981', fontWeight: 700 } }}
                prefix={<WarningOutlined />}
              />
              <Text type="secondary" style={{ fontSize: 13 }}>
                {prodRupture.length} rupture{prodRupture.length !== 1 ? 's' : ''} · {prodAlerte.length} stock{prodAlerte.length !== 1 ? 's' : ''} faible{prodAlerte.length !== 1 ? 's' : ''}
              </Text>
            </div>
            {produitsAlerteList.length > 0 && (
              <div style={{ marginTop: 10, borderTop: '1px solid #f0f0f0', paddingTop: 8 }}>
                {produitsAlerteList.slice(0, 3).map(p => (
                  <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <Text style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>
                        {p.nom}
                      </Text>
                      {p.stock === 0
                        ? <Tag color="error" style={{ margin: 0 }}>Rupture</Tag>
                        : <Tag color="warning" style={{ margin: 0 }}>Reste {p.stock}</Tag>}
                    </div>
                    <Button size="small" icon={<ShoppingCartOutlined />} onClick={() => navigate(urlCommander(p))}>
                      Commander
                    </Button>
                  </div>
                ))}
                {produitsAlerteList.length > 3 && (
                  <a
                    onClick={() => navigate(prodRupture.length > 0 ? '/produits?filtre=rupture' : '/produits?filtre=faible')}
                    style={{ fontSize: 13, color: '#475569', display: 'block', marginTop: 4 }}
                  >
                    +{produitsAlerteList.length - 3} autres →
                  </a>
                )}
              </div>
            )}
          </Card>
        </Col>

        {/* Statuts BL + non facturés avec filtre période */}
        <Col xs={24} lg={12}>
          <Card
            title="Bons de livraison"
            style={{ borderRadius: 10 }}
            extra={
              <Segmented
                size="small"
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
            <div style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                <Text style={{ fontSize: 13, color: '#64748b' }}>Brouillon</Text>
                <Text style={{ fontSize: 13, fontWeight: 600 }}>{statutsBLPeriode.brouillon}</Text>
              </div>
              <Progress
                percent={statutsBLPeriode.total ? Math.round(statutsBLPeriode.brouillon / statutsBLPeriode.total * 100) : 0}
                showInfo={false}
                strokeColor="#94a3b8"
                size="small"
              />
            </div>
            <div style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                <Text style={{ fontSize: 13, color: '#3b82f6' }}>Validé</Text>
                <Text style={{ fontSize: 13, fontWeight: 600 }}>{statutsBLPeriode.valide}</Text>
              </div>
              <Progress
                percent={statutsBLPeriode.total ? Math.round(statutsBLPeriode.valide / statutsBLPeriode.total * 100) : 0}
                showInfo={false}
                strokeColor="#3b82f6"
                size="small"
              />
            </div>
            <div style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                <Text style={{ fontSize: 13, color: '#10b981' }}>Livré</Text>
                <Text style={{ fontSize: 13, fontWeight: 600 }}>{statutsBLPeriode.livre}</Text>
              </div>
              <Progress
                percent={statutsBLPeriode.total ? Math.round(statutsBLPeriode.livre / statutsBLPeriode.total * 100) : 0}
                showInfo={false}
                strokeColor="#10b981"
                size="small"
              />
            </div>

            <Divider style={{ margin: '8px 0' }} />

            {blLivresNonFactures.length === 0 ? (
              <Text type="secondary" style={{ fontSize: 13 }}>✓ Tous les BL livrés sont facturés</Text>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 13 }}>
                  <ExclamationCircleOutlined style={{ color: '#f59e0b', marginRight: 5 }} />
                  <strong>{blLivresNonFactures.length}</strong> BL non facturé{blLivresNonFactures.length > 1 ? 's' : ''}{' '}
                  <Text type="secondary" style={{ fontSize: 13 }}>
                    ({montantNonFacture.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} MAD)
                  </Text>
                </Text>
                <Button
                  size="small"
                  type="link"
                  onClick={() => navigate('/bons-livraison')}
                  style={{ padding: 0, height: 'auto' }}
                >
                  Voir →
                </Button>
              </div>
            )}
          </Card>
        </Col>
      </Row>

      {/* CA Evolution */}
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24}>
          <Card
            title="Évolution du chiffre d'affaires"
            style={{ borderRadius: 10 }}
            extra={
              <Select
                value={chartPeriode}
                onChange={setChartPeriode}
                options={chartOptions}
                style={{ width: 110 }}
                size="small"
              />
            }
          >
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={chartData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                <defs>
                  <linearGradient id="caGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#3b82f6" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 13 }}
                  interval={chartPeriode === '30j' ? 4 : 'preserveStartEnd'}
                />
                <YAxis
                  tick={{ fontSize: 13 }}
                  tickFormatter={v => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}
                />
                <Tooltip formatter={(v) => [`${Number(v).toFixed(2)} MAD`, 'CA']} />
                <Area
                  type="monotone"
                  dataKey="CA"
                  stroke="#3b82f6"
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

      {/* Derniers BL */}
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24}>
          <Card
            title="Derniers bons de livraison"
            style={{ borderRadius: 10 }}
            extra={<a onClick={() => navigate('/bons-livraison')} style={{ fontSize: 14 }}>Voir tout</a>}
          >
            <Table
              size="small"
              dataSource={derniersBL}
              rowKey="id"
              pagination={false}
              columns={colonnesBL}
              locale={{ emptyText: 'Aucun bon de livraison' }}
              onRow={(r) => ({ onClick: () => navigate(`/bons-livraison?ouvrir=${r.id}`), style: { cursor: 'pointer' } })}
            />
          </Card>
        </Col>
      </Row>

    </div>
  )
}
