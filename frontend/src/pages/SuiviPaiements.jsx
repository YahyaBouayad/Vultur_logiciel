import {
  Typography, Select, Input, Card, Row, Col, Tabs, Table, Tag,
  Tooltip, message, Progress, Empty, Statistic, Space,
} from 'antd'
import {
  CheckCircleOutlined, ExclamationCircleOutlined, PieChartOutlined,
  SearchOutlined, DeleteOutlined, ArrowUpOutlined,
  WalletOutlined, CreditCardOutlined, ClockCircleOutlined,
  FileTextOutlined, FolderOpenOutlined,
} from '@ant-design/icons'
import { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api/axios'
import { useImpayes } from '../context/ImpayesContext'
import PaiementModal from '../components/PaiementModal'
import RowActions from '../components/RowActions'
import PageEnTete from '../components/PageEnTete'
import useActionUrl, { versEntier } from '../hooks/useActionUrl'
import usePersistentState from '../hooks/usePersistentState'
import NomCellule from '../components/NomCellule'
import StatutPill from '../components/StatutPill'
import { COULEURS, POLICE_TITRE, TONS_STATUT } from '../theme'

const { Text } = Typography

// Indicateurs : carte blanche, libellé en texte secondaire, valeur en Lexend graphite
const STYLE_KPI = {
  title:   { fontSize: 16, color: COULEURS.texteSecond },
  content: { fontFamily: POLICE_TITRE, fontWeight: 600, color: COULEURS.graphite },
}

// Pastille de compteur dans les onglets (couleur douce du ton de statut)
const compteur = (ton) => ({
  marginLeft: 8, background: TONS_STATUT[ton].fond, color: TONS_STATUT[ton].couleur,
  borderRadius: 999, fontSize: 14, fontWeight: 700, padding: '2px 9px',
})

const ONGLETS = ['en_attente', 'soldes', 'partiels', 'payees', 'directs']

const MODE_COLOR = {
  virement: 'blue',
  chèque:   'purple',
  espèces:  'green',
  carte:    'cyan',
}

function statutPaiement(row) {
  // Le statut facture est prioritaire : si payée, c'est soldé
  if (row.statut === 'payée') return 'soldee'
  if (row.solde <= 0.01)      return 'soldee'
  if (row.montant_paye > 0)   return 'partiel'
  return 'en_attente'
}

function StatutTag({ row }) {
  const s = statutPaiement(row)
  if (s === 'soldee')  return <StatutPill ton="succes" taille="petit">Payée</StatutPill>
  if (s === 'partiel') return <StatutPill ton="partiel" taille="petit">Partiel</StatutPill>
  return <StatutPill ton="neutre" taille="petit">En attente</StatutPill>
}

export default function SuiviPaiements() {
  const { refresh: refreshImpayes } = useImpayes()
  const navigate = useNavigate()
  const [data, setData]           = useState([])
  const [encaisses, setEncaisses] = useState([])
  const [clients, setClients]     = useState([])
  const [loading, setLoading]     = useState(true)
  const [charge, setCharge]       = useState(false) // premier chargement terminé

  // Onglet et client mémorisés ; la recherche texte reste éphémère
  const [search, setSearch]             = useState('')
  const [filterClient, setFilterClient] = usePersistentState('encaissements:client', null)
  const [ongletMemo, setActiveTab]      = usePersistentState('encaissements:onglet', 'en_attente')
  const activeTab = ONGLETS.includes(ongletMemo) ? ongletMemo : 'en_attente'

  const [blsEnAttente, setBlsEnAttente] = useState([])

  // Fenêtre de paiement partagée (même fenêtre que dans Factures)
  const [paiRow, setPaiRow] = useState(null)
  const [expanded, setExpanded] = useState([])

  // Requêtes sans setState synchrone (utilisable directement dans un effet)
  const fetchAll = () =>
    Promise.all([
      api.get('/suivi-paiements'),
      api.get('/clients'),
      api.get('/bons-livraison/encaisses'),
      api.get('/bons-livraison', { params: { statut: 'livré', limit: 500 } }),
    ])
      .then(([sv, cl, enc, bls]) => {
        setData(sv.data)
        setClients(cl.data)
        setEncaisses(enc.data)
        setBlsEnAttente(bls.data.items.filter(bl => !bl.facture_id && !bl.encaisse))
      })
      .catch(() => setData([]))
      .finally(() => {
        setLoading(false)
        setCharge(true)
      })

  const load = () => {
    setLoading(true)
    return fetchAll()
  }

  useEffect(() => { fetchAll() }, [])

  const nomClient = (id) => clients.find(c => c.id === id)?.nom || '—'

  // Filtrage global
  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return data.filter(r => {
      const matchClient = !filterClient || r.client_id === filterClient
      const matchSearch = !q || r.facture_numero.toLowerCase().includes(q) || nomClient(r.client_id).toLowerCase().includes(q)
      return matchClient && matchSearch
    })
  }, [data, search, filterClient, clients])

  // Répartition par onglet (pour la table — suit les filtres)
  const soldesRestants    = useMemo(() => filtered.filter(r => statutPaiement(r) === 'en_attente'), [filtered])
  const paiementsPartiels = useMemo(() => filtered.filter(r => statutPaiement(r) === 'partiel'), [filtered])
  const facturesPayees    = useMemo(() => filtered.filter(r => statutPaiement(r) === 'soldee'), [filtered])

  // Totaux non filtrés pour les KPI (vue globale indépendante des filtres)
  const allSoldesRestants    = useMemo(() => data.filter(r => statutPaiement(r) === 'en_attente'), [data])
  const allPaiementsPartiels = useMemo(() => data.filter(r => statutPaiement(r) === 'partiel'), [data])
  const allFacturesPayees    = useMemo(() => data.filter(r => statutPaiement(r) === 'soldee'), [data])

  const totalBL = (bl) =>
    bl.lignes.reduce((s, l) => s + l.quantite * Number(l.prix_unitaire) * (1 - Number(l.remise || 0) / 100), 0)

  // BLs livrés sans facture et non encaissés
  const blsEnAttenteFiltres = useMemo(() => {
    const q = search.toLowerCase()
    return blsEnAttente.filter(r => {
      const matchClient = !filterClient || r.client_id === filterClient
      const matchSearch = !q || `bl #${r.id}`.includes(q) || nomClient(r.client_id).toLowerCase().includes(q)
      return matchClient && matchSearch
    })
  }, [blsEnAttente, search, filterClient, clients])

  // Filtrage encaissements directs (BL sans facture)
  const encaissesFiltres = useMemo(() => {
    const q = search.toLowerCase()
    return encaisses.filter(r => {
      const matchClient = !filterClient || r.client_id === filterClient
      const matchSearch = !q || `BL #${r.id}`.toLowerCase().includes(q) || nomClient(r.client_id).toLowerCase().includes(q)
      return matchClient && matchSearch
    })
  }, [encaisses, search, filterClient, clients])

  // KPIs — toujours calculés sur les données non filtrées (vue globale)
  // Encaissé = réglé − retenues Hulio (part prélevée, jamais reçue)
  const totalRetenues         = useMemo(() => data.reduce((s, r) => s + (r.total_retenues || 0), 0), [data])
  const totalEncaisseFactures = useMemo(() => data.reduce((s, r) => s + r.montant_paye - (r.total_retenues || 0), 0), [data])
  const totalEncaisseDirects  = useMemo(() => encaisses.reduce((s, r) => s + r.montant, 0), [encaisses])
  const totalEncaisse  = totalEncaisseFactures + totalEncaisseDirects
  const resteRecouvrer = useMemo(() => allSoldesRestants.reduce((s, r) => s + r.solde, 0), [allSoldesRestants])
  const restePartiel   = useMemo(() => allPaiementsPartiels.reduce((s, r) => s + r.solde, 0), [allPaiementsPartiels])
  const totalBLAttente = useMemo(() => blsEnAttente.reduce((s, r) => s + totalBL(r), 0), [blsEnAttente])

  // Table selon onglet
  const tableData = activeTab === 'soldes'    ? soldesRestants
                  : activeTab === 'partiels'  ? paiementsPartiels
                  : facturesPayees

  const openPaiModal = (row) => setPaiRow(row)

  // ?facture=<id> : ouvre directement la fenêtre de paiement de cette facture
  useActionUrl({
    pret: charge,
    onParams: (params) => {
      const id = versEntier(params.facture)
      if (!id) return
      const row = data.find(r => r.facture_id === id)
      if (row) {
        const s = statutPaiement(row)
        setActiveTab(s === 'soldee' ? 'payees' : s === 'partiel' ? 'partiels' : 'soldes')
        if (row.solde > 0.01) openPaiModal(row)
        else message.info(`La facture ${row.facture_numero} est déjà entièrement réglée`)
      } else {
        // Facture absente du suivi (annulée ou inexistante) : rien à encaisser
        message.warning('Facture introuvable ou annulée : aucun paiement ne peut être enregistré')
      }
    },
  })

  const ouvrirBL = (id) => navigate(`/bons-livraison?ouvrir=${id}`)
  const ouvrirFacture = (id) => navigate(`/factures?ouvrir=${id}`)

  const basculerDetail = (key) =>
    setExpanded(k => (k.includes(key) ? k.filter(x => x !== key) : [...k, key]))

  const deletePaiement = async (paiId) => {
    try {
      await api.delete(`/paiements/${paiId}`)
      message.success('Paiement supprimé')
      await load()
      refreshImpayes()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const fmt = (n) => Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2 })

  const columns = [
    {
      title: 'Facture',
      dataIndex: 'facture_numero',
      width: 170,
      render: (v, r) => (
        <>
          <Text code style={{ fontWeight: 600 }}>{v}</Text>
          {r.type_facture === 'hulio' && <Tag color="magenta" style={{ marginLeft: 4 }}>Hulio</Tag>}
        </>
      ),
    },
    {
      title: 'Client',
      dataIndex: 'client_id',
      render: id => <NomCellule nom={nomClient(id)} />,
    },
    {
      // Montant dû = TTC − avoirs TTC (paiements et solde sont en TTC)
      title: 'Total TTC',
      dataIndex: 'montant_ttc',
      width: 150,
      align: 'right',
      render: (v, r) => (
        <Tooltip title={`HT : ${fmt(r.montant_ht)} MAD${r.total_avoirs_ttc > 0 ? ` — avoirs déduits : ${fmt(r.total_avoirs_ttc)} MAD TTC` : ''}`}>
          <Text>{fmt(v)} MAD</Text>
        </Tooltip>
      ),
    },
    {
      title: 'Déjà payé',
      dataIndex: 'montant_paye',
      width: 140,
      align: 'right',
      render: (v, r) => (
        <>
          <Text strong style={{ color: v > 0 ? TONS_STATUT.succes.couleur : COULEURS.texteSecond }}>
            {fmt(v)} MAD
          </Text>
          {r.total_retenues > 0 && <div><Text type="secondary" style={{ fontSize: 13 }}>dont retenue {fmt(r.total_retenues)}</Text></div>}
        </>
      ),
    },
    {
      title: 'Reste à payer',
      dataIndex: 'solde',
      width: 140,
      align: 'right',
      render: v => (
        <Text strong style={{ color: v > 0.01 ? TONS_STATUT.danger.couleur : TONS_STATUT.succes.couleur }}>
          {fmt(v)} MAD
        </Text>
      ),
    },
    {
      title: 'Progression',
      key: 'prog',
      width: 140,
      render: (_, r) => {
        const pct = r.montant_ttc > 0 ? Math.min(100, Math.round((r.montant_paye / r.montant_ttc) * 100)) : 0
        return (
          <Tooltip title={`${pct}% encaissé`}>
            <Progress
              percent={pct}
              size="small"
              strokeColor={pct >= 100 ? TONS_STATUT.succes.couleur : pct > 0 ? COULEURS.bleu : COULEURS.ligneDouce}
              showInfo={false}
              style={{ marginBottom: 0 }}
            />
          </Tooltip>
        )
      },
    },
    {
      title: 'Statut',
      key: 'statut',
      width: 110,
      render: (_, r) => <StatutTag row={r} />,
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 260,
      render: (_, r) => (
        <RowActions
          principales={[
            r.solde > 0.01 && {
              key: 'encaisser', label: 'Encaisser', icon: <CreditCardOutlined />, primary: true,
              onClick: () => openPaiModal(r),
            },
            { key: 'facture', label: 'Voir la facture', icon: <FileTextOutlined />, onClick: () => ouvrirFacture(r.facture_id) },
          ]}
        />
      ),
    },
  ]

  const expandedRowRender = (r) => {
    if (!r.paiements || r.paiements.length === 0)
      return <Empty description="Aucun paiement enregistré" image={Empty.PRESENTED_IMAGE_SIMPLE} style={{ margin: '8px 0' }} />

    return (
      <Table
        size="small"
        dataSource={r.paiements}
        rowKey="id"
        pagination={false}
        style={{ margin: '0 8px' }}
        columns={[
          { title: 'Date', dataIndex: 'date', width: 120, render: v => new Date(v).toLocaleDateString('fr-FR') },
          { title: 'Mode', dataIndex: 'mode', width: 160, render: v => <Tag color={MODE_COLOR[v] || 'default'}>{v}</Tag> },
          { title: 'Montant', dataIndex: 'montant', width: 140, align: 'right', render: v => <Text strong style={{ color: TONS_STATUT.succes.couleur }}>{fmt(v)} MAD</Text> },
          ...(r.total_retenues > 0 ? [{
            title: 'Retenue', dataIndex: 'retenue', width: 200, align: 'right',
            render: (v, p) => v > 0
              ? <Text>− {fmt(v)} MAD{p.taux_retenue ? ` (${p.taux_retenue} %)` : ''}<br /><Text type="secondary">encaissé {fmt(p.montant - v)} MAD</Text></Text>
              : <Text type="secondary">—</Text>,
          }] : []),
          { title: 'Note', dataIndex: 'notes', render: v => v || <Text type="secondary">—</Text> },
          {
            title: '',
            width: 150,
            render: (_, p) => (
              <RowActions
                size="small"
                principales={[{
                  key: 'supprimer', label: 'Supprimer', icon: <DeleteOutlined />, danger: true,
                  onClick: () => deletePaiement(p.id),
                  confirm: {
                    titre: `Supprimer ce paiement de ${fmt(p.montant)} MAD ?`,
                    texte: `Le reste à payer de la facture ${r.facture_numero} augmentera de ce montant.`,
                    okText: 'Oui, supprimer',
                  },
                }]}
              />
            ),
          },
        ]}
      />
    )
  }

  const columnsBLAttente = [
    {
      title: 'Référence BL',
      key: 'ref',
      width: 130,
      render: (_, r) => <Text code style={{ fontWeight: 600 }}>BL #{r.id}</Text>,
    },
    {
      title: 'Client',
      dataIndex: 'client_id',
      render: id => <NomCellule nom={nomClient(id)} />,
    },
    {
      title: 'Date livraison',
      dataIndex: 'date',
      width: 140,
      render: v => new Date(v).toLocaleDateString('fr-FR'),
    },
    {
      title: 'Montant',
      key: 'montant',
      width: 150,
      align: 'right',
      render: (_, r) => <Text strong style={{ color: TONS_STATUT.alerte.couleur }}>{fmt(totalBL(r))} MAD</Text>,
    },
    {
      // Facturer / régler se font depuis le BL (une seule page pour ces actions)
      title: 'Actions',
      key: 'actions',
      width: 170,
      render: (_, r) => (
        <RowActions principales={[{
          key: 'ouvrir', label: 'Ouvrir le BL', icon: <FolderOpenOutlined />, primary: true,
          onClick: () => ouvrirBL(r.id),
        }]} />
      ),
    },
  ]

  const columnsDirects = [
    {
      title: 'Référence BL',
      key: 'ref',
      width: 130,
      render: (_, r) => <Text code style={{ fontWeight: 600 }}>BL #{r.id}</Text>,
    },
    {
      title: 'Client',
      dataIndex: 'client_id',
      render: id => <NomCellule nom={nomClient(id)} />,
    },
    {
      title: 'Date règlement',
      dataIndex: 'date_encaissement',
      width: 140,
      render: v => v ? new Date(v).toLocaleDateString('fr-FR') : <Text type="secondary">—</Text>,
    },
    {
      title: 'Mode',
      dataIndex: 'mode_encaissement',
      width: 150,
      render: v => v ? <Tag color={MODE_COLOR[v] || 'default'}>{v}</Tag> : <Text type="secondary">—</Text>,
    },
    {
      title: 'Montant',
      dataIndex: 'montant',
      width: 140,
      align: 'right',
      render: v => <Text strong style={{ color: TONS_STATUT.succes.couleur }}>{fmt(v)} MAD</Text>,
    },
    {
      title: 'Statut',
      key: 'statut',
      width: 160,
      render: () => <StatutPill ton="succes" taille="petit">Réglé (sans facture)</StatutPill>,
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 170,
      render: (_, r) => (
        <RowActions principales={[{
          key: 'ouvrir', label: 'Ouvrir le BL', icon: <FolderOpenOutlined />,
          onClick: () => ouvrirBL(r.id),
        }]} />
      ),
    },
  ]

  const tabItems = [
    {
      key: 'en_attente',
      label: (
        <span>
          <ClockCircleOutlined style={{ marginRight: 5 }} />
          BL non réglés
          {blsEnAttenteFiltres.length > 0 && (
            <span style={compteur('alerte')}>
              {blsEnAttenteFiltres.length}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'soldes',
      label: (
        <span>
          <ExclamationCircleOutlined style={{ marginRight: 5 }} />
          Soldes restants
          {soldesRestants.length > 0 && (
            <span style={compteur('danger')}>
              {soldesRestants.length}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'partiels',
      label: (
        <span>
          <PieChartOutlined style={{ marginRight: 5 }} />
          Paiements partiels
          {paiementsPartiels.length > 0 && (
            <span style={compteur('partiel')}>
              {paiementsPartiels.length}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'payees',
      label: (
        <span>
          <CheckCircleOutlined style={{ marginRight: 5 }} />
          Factures payées
          {facturesPayees.length > 0 && (
            <span style={compteur('succes')}>
              {facturesPayees.length}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'directs',
      label: (
        <span>
          <WalletOutlined style={{ marginRight: 5 }} />
          Règlements directs
          {encaissesFiltres.length > 0 && (
            <span style={compteur('neutre')}>
              {encaissesFiltres.length}
            </span>
          )}
        </span>
      ),
    },
  ]

  return (
    <div>
      <PageEnTete
        titre="Encaissements"
        sousTitre="Paiements des factures et BL livrés à régler"
      />

      {/* KPIs */}
      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <Col xs={24} sm={6}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="Total encaissé"
              value={fmt(totalEncaisse)}
              suffix="MAD"
              styles={STYLE_KPI}
              prefix={<ArrowUpOutlined style={{ color: COULEURS.bleu }} />}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>
              {allFacturesPayees.length} facture{allFacturesPayees.length !== 1 ? 's' : ''} soldée{allFacturesPayees.length !== 1 ? 's' : ''}
              {totalEncaisseDirects > 0 && ` · dont ${fmt(totalEncaisseDirects)} MAD direct`}
              {totalRetenues > 0.009 && ` · retenues Hulio : ${fmt(totalRetenues)} MAD`}
            </Text>
          </Card>
        </Col>
        <Col xs={24} sm={6}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="BL non réglés"
              value={fmt(totalBLAttente)}
              suffix="MAD"
              styles={STYLE_KPI}
              prefix={<ClockCircleOutlined style={{ color: COULEURS.bleu }} />}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>
              {blsEnAttente.length} BL livré{blsEnAttente.length !== 1 ? 's' : ''} sans règlement
            </Text>
          </Card>
        </Col>
        <Col xs={24} sm={6}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="Reste à recouvrer"
              value={fmt(resteRecouvrer)}
              suffix="MAD"
              styles={STYLE_KPI}
              prefix={<ExclamationCircleOutlined style={{ color: COULEURS.bleu }} />}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>{allSoldesRestants.length} facture{allSoldesRestants.length !== 1 ? 's' : ''} en attente</Text>
          </Card>
        </Col>
        <Col xs={24} sm={6}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="Reste sur partiel"
              value={fmt(restePartiel)}
              suffix="MAD"
              styles={STYLE_KPI}
              prefix={<PieChartOutlined style={{ color: COULEURS.bleu }} />}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>{allPaiementsPartiels.length} paiement{allPaiementsPartiels.length !== 1 ? 's' : ''} partiel{allPaiementsPartiels.length !== 1 ? 's' : ''}</Text>
          </Card>
        </Col>
      </Row>

      {/* Filtres + Tableau */}
      <div style={{ background: COULEURS.blanc, borderRadius: 20, padding: 20, border: `1px solid ${COULEURS.ligneDouce}` }}>
        <Space style={{ marginBottom: 16 }} wrap>
          <Input
            prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
            placeholder="Rechercher par numéro ou client..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: 280 }}
            allowClear
          />
          <Select
            placeholder="Tous les clients"
            allowClear
            showSearch
            style={{ width: 220 }}
            value={filterClient}
            onChange={setFilterClient}
            filterOption={(input, opt) => opt.label.toLowerCase().includes(input.toLowerCase())}
            options={clients.map(c => ({ value: c.id, label: c.nom }))}
          />
        </Space>

        <Tabs items={tabItems} activeKey={activeTab} onChange={setActiveTab} style={{ marginBottom: 4 }} />

        {activeTab === 'en_attente' ? (
          <Table
            columns={columnsBLAttente}
            dataSource={blsEnAttenteFiltres}
            rowKey="id"
            loading={loading}
            onRow={r => ({ onClick: () => ouvrirBL(r.id), style: { cursor: 'pointer' } })}
            pagination={{ pageSize: 15, showTotal: t => `${t} BL en attente`, showSizeChanger: false }}
            locale={{ emptyText: 'Aucun BL livré sans règlement' }}
          />
        ) : activeTab === 'directs' ? (
          <Table
            columns={columnsDirects}
            dataSource={encaissesFiltres}
            rowKey="id"
            loading={loading}
            onRow={r => ({ onClick: () => ouvrirBL(r.id), style: { cursor: 'pointer' } })}
            pagination={{ pageSize: 15, showTotal: t => `${t} règlement(s)`, showSizeChanger: false }}
            locale={{ emptyText: 'Aucun règlement direct enregistré' }}
          />
        ) : (
          <Table
            columns={columns}
            dataSource={tableData}
            rowKey="facture_id"
            loading={loading}
            pagination={{ pageSize: 15, showTotal: t => `${t} facture(s)`, showSizeChanger: false }}
            locale={{ emptyText: 'Aucune facture dans cette catégorie' }}
            // Cliquer sur la ligne déplie l'historique des paiements de la facture
            onRow={r => ({ onClick: () => basculerDetail(r.facture_id), style: { cursor: 'pointer' } })}
            expandable={{
              expandedRowRender,
              expandedRowKeys: expanded,
              onExpand: (_, r) => basculerDetail(r.facture_id),
            }}
          />
        )}
      </div>

      <PaiementModal
        open={!!paiRow}
        facture={paiRow}
        onClose={() => setPaiRow(null)}
        onSaved={() => { load() }}
      />
    </div>
  )
}
