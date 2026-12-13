import { Table, Typography, Tag, Button, Space, Tooltip, Select, Input, Card, Row, Col, Statistic, message } from 'antd'
import {
  FileProtectOutlined, FilePdfOutlined, SearchOutlined,
  EuroOutlined, FileTextOutlined, PlusOutlined, ClearOutlined,
} from '@ant-design/icons'
import { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { pdf } from '@react-pdf/renderer'
import api from '../api/axios'
import { useSettings } from '../context/SettingsContext'
import AvoirPDF from '../components/pdf/AvoirPDF'
import AvoirModal from '../components/AvoirModal'
import PageEnTete from '../components/PageEnTete'
import RowActions from '../components/RowActions'
import useActionUrl, { versEntier } from '../hooks/useActionUrl'
import usePersistentState from '../hooks/usePersistentState'
import NomCellule from '../components/NomCellule'
import { COULEURS, POLICE_TITRE } from '../theme'

const { Text } = Typography

// Indicateurs : carte blanche, libellé en texte secondaire, valeur en Lexend graphite
const STYLE_KPI = {
  title:   { fontSize: 16, color: COULEURS.texteSecond },
  content: { fontFamily: POLICE_TITRE, fontWeight: 600, color: COULEURS.graphite },
}

const MOTIF_LABEL = {
  annulation: 'Annulation',
  retour:     'Retour marchandise',
  commercial: 'Geste commercial',
}
const MOTIF_COLOR = {
  annulation: 'error',
  retour:     'warning',
  commercial: 'blue',
}

export default function Avoirs() {
  const [avoirs, setAvoirs]     = useState([])
  const [clients, setClients]   = useState([])
  const [version, setVersion]   = useState(0)           // +1 → rechargement
  const [chargeVersion, setChargeVersion] = useState(-1) // dernière version reçue
  const [search, setSearch]     = useState('')
  // Filtres mémorisés pour la page (la recherche texte ne l'est pas)
  const [filterMotif, setFilterMotif]   = usePersistentState('avoirs:motif', null)
  const [filterClient, setFilterClient] = usePersistentState('avoirs:client', null)
  const [pdfLoadingIds, setPdfLoadingIds] = useState(new Set())
  const [enAvant, setEnAvant] = useState(null) // avoir ouvert par ?ouvrir= (ligne surlignée)

  // Fenêtre « Nouvel avoir » : facture null → choix de la facture dans la fenêtre
  const [fenetre, setFenetre] = useState({ open: false, facture: null })

  const { settings } = useSettings()
  const navigate = useNavigate()

  useEffect(() => {
    let annule = false
    Promise.all([
      api.get('/avoirs'),
      api.get('/clients'),
    ]).then(([av, cl]) => {
      if (annule) return
      setAvoirs(av.data)
      setClients(cl.data)
    }).catch(() => {})
      .finally(() => { if (!annule) setChargeVersion(version) })
    return () => { annule = true }
  }, [version])
  const loading = chargeVersion !== version
  const pret = chargeVersion >= 0

  // ?nouveau=1[&facture=<id>] → fenêtre de création ; ?ouvrir=<id> → avoir mis en évidence
  useActionUrl({
    pret,
    onNouveau: (params) => {
      const factureId = versEntier(params.facture)
      setFenetre({ open: true, facture: factureId != null ? { id: factureId } : null })
    },
    onOuvrir: (id) => {
      const avoir = avoirs.find(a => a.id === id)
      if (!avoir) {
        message.error('Avoir introuvable')
        return
      }
      setSearch(avoir.numero)
      setFilterMotif(null)
      setFilterClient(null)
      setEnAvant(avoir.id)
    },
  })

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return avoirs.filter(a => {
      const matchSearch  = !q || a.numero.toLowerCase().includes(q) || a.facture_numero.toLowerCase().includes(q)
      const matchMotif   = !filterMotif  || a.motif === filterMotif
      const matchClient  = !filterClient || a.client_id === filterClient
      return matchSearch && matchMotif && matchClient
    })
  }, [avoirs, search, filterMotif, filterClient])

  const filtresActifs = !!(search || filterMotif || filterClient)
  const effacerFiltres = () => {
    setSearch('')
    setFilterMotif(null)
    setFilterClient(null)
    setEnAvant(null)
  }

  const totalMontant    = useMemo(() => filtered.reduce((s, a) => s + Number(a.montant_ht), 0), [filtered])
  const totalMontantTTC = useMemo(() => filtered.reduce((s, a) => s + Number(a.montant_ttc || 0), 0), [filtered])

  const nomClient = (id) => clients.find(c => c.id === id)?.nom || '—'
  const ouvrirFacture = (avoir) => navigate(`/factures?ouvrir=${avoir.facture_id}`)

  const downloadPDF = async (avoir) => {
    setPdfLoadingIds(prev => new Set([...prev, avoir.id]))
    try {
      const facture = { numero: avoir.facture_numero, date_emission: avoir.facture_date_emission || null }
      const client  = clients.find(c => c.id === avoir.client_id)
      const blob = await pdf(
        <AvoirPDF avoir={avoir} facture={facture} client={client} entreprise={settings} />
      ).toBlob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${avoir.numero}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      message.error('Erreur lors de la génération du PDF')
    } finally {
      setPdfLoadingIds(prev => { const s = new Set(prev); s.delete(avoir.id); return s })
    }
  }

  const columns = [
    {
      title: 'N° Avoir',
      dataIndex: 'numero',
      width: 150,
      render: v => <Text code style={{ fontWeight: 600 }}>{v}</Text>,
    },
    {
      title: 'Facture',
      dataIndex: 'facture_numero',
      width: 150,
      render: (v, r) => (
        <Button
          type="link"
          icon={<FileTextOutlined />}
          style={{ padding: 0, color: COULEURS.bleuAction }}
          onClick={(e) => { e.stopPropagation(); ouvrirFacture(r) }}
        >
          {v}
        </Button>
      ),
    },
    {
      title: 'Client',
      dataIndex: 'client_id',
      width: 180,
      render: id => <NomCellule nom={nomClient(id)} />,
    },
    {
      title: 'Date',
      dataIndex: 'date',
      width: 120,
      render: v => new Date(v).toLocaleDateString('fr-FR'),
    },
    {
      title: 'Motif',
      dataIndex: 'motif',
      width: 160,
      render: v => <Tag color={MOTIF_COLOR[v] || 'default'}>{MOTIF_LABEL[v] || v}</Tag>,
    },
    {
      title: 'Montant HT',
      dataIndex: 'montant_ht',
      width: 130,
      align: 'right',
      render: v => <Text>{Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} MAD</Text>,
    },
    {
      title: 'Montant TTC',
      dataIndex: 'montant_ttc',
      width: 150,
      align: 'right',
      render: (v, r) => (
        <Tooltip title={`TVA ${r.taux_tva}% : ${Number(r.montant_tva || 0).toFixed(2)} MAD${r.saisie_ttc ? ' — saisi en TTC' : ' — saisi en HT'}`}>
          <Text strong style={{ color: COULEURS.graphite }}>{Number(v || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} MAD</Text>
        </Tooltip>
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 260,
      render: (_, record) => {
        const enCours = pdfLoadingIds.has(record.id)
        return (
          <RowActions
            principales={[
              { key: 'pdf', label: enCours ? 'PDF…' : 'PDF', icon: <FilePdfOutlined />, disabled: enCours, onClick: () => downloadPDF(record) },
              { key: 'facture', label: 'Voir la facture', icon: <FileTextOutlined />, onClick: () => ouvrirFacture(record) },
            ]}
          />
        )
      },
    },
    {
      title: 'Note',
      dataIndex: 'notes',
      width: 200,
      render: v => v ? <Text type="secondary" style={{ fontSize: 14 }}>{v}</Text> : <Text type="secondary">—</Text>,
    },
  ]

  return (
    <div>
      <PageEnTete
        titre="Avoirs / Notes de crédit"
        icone={<FileProtectOutlined style={{ color: COULEURS.bleu }} />}
        sousTitre="Remboursements ou réductions accordés sur une facture. Cliquez sur une ligne pour ouvrir la facture concernée."
        actions={
          <Button type="primary" size="large" icon={<PlusOutlined />}
            onClick={() => setFenetre({ open: true, facture: null })}>
            Nouvel avoir
          </Button>
        }
      />

      {/* KPIs */}
      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <Col xs={24} sm={8}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="Avoirs émis"
              value={filtered.length}
              styles={STYLE_KPI}
              prefix={<FileProtectOutlined style={{ color: COULEURS.bleu }} />}
            />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="Montant total TTC"
              value={totalMontantTTC.toFixed(2)}
              suffix="MAD"
              styles={STYLE_KPI}
              prefix={<EuroOutlined style={{ color: COULEURS.bleu }} />}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>HT : {totalMontant.toFixed(2)} MAD</Text>
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="Retours marchandise"
              value={filtered.filter(a => a.motif === 'retour').length}
              styles={STYLE_KPI}
            />
          </Card>
        </Col>
      </Row>

      <style>{`
        .ligne-cliquable { cursor: pointer; }
        .ligne-en-avant td { background: ${COULEURS.bleuTeinte} !important; }
      `}</style>

      {/* Filtres + Tableau */}
      <div style={{ background: COULEURS.blanc, borderRadius: 20, padding: 20, border: `1px solid ${COULEURS.ligneDouce}` }}>
        <Space style={{ marginBottom: 16 }} wrap>
          <Input
            prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
            placeholder="Rechercher par N° avoir ou facture..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: 280 }}
            allowClear
          />
          <Select
            placeholder="Tous les motifs"
            allowClear
            style={{ width: 210 }}
            value={filterMotif}
            onChange={v => setFilterMotif(v ?? null)}
            options={[
              { value: 'annulation', label: 'Annulation de facture' },
              { value: 'retour',     label: 'Retour marchandise' },
              { value: 'commercial', label: 'Geste commercial' },
            ]}
          />
          <Select
            placeholder="Tous les clients"
            allowClear
            showSearch
            style={{ width: 240 }}
            value={filterClient}
            onChange={v => setFilterClient(v ?? null)}
            filterOption={(input, opt) => opt.label.toLowerCase().includes(input.toLowerCase())}
            options={clients.map(c => ({ value: c.id, label: c.nom }))}
          />
          {filtresActifs && (
            <Button icon={<ClearOutlined />} onClick={effacerFiltres}>Effacer les filtres</Button>
          )}
        </Space>

        <Table
          columns={columns}
          dataSource={filtered}
          rowKey="id"
          loading={loading}
          rowClassName={(r) => `ligne-cliquable${r.id === enAvant ? ' ligne-en-avant' : ''}`}
          onRow={(record) => ({ onClick: () => ouvrirFacture(record) })}
          scroll={{ x: 'max-content' }}
          pagination={{ pageSize: 20, showTotal: t => `${t} avoir(s)` }}
          locale={{ emptyText: filtresActifs ? 'Aucun avoir ne correspond aux filtres' : 'Aucun avoir enregistré' }}
          summary={() => filtered.length > 0 && (
            <Table.Summary.Row>
              <Table.Summary.Cell colSpan={5} align="right">
                <Text strong>Total affiché</Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell align="right">
                <Text strong>
                  {totalMontant.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} MAD
                </Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell align="right">
                <Text strong style={{ color: COULEURS.graphite }}>
                  {totalMontantTTC.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} MAD
                </Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell colSpan={2} />
            </Table.Summary.Row>
          )}
        />
      </div>

      <AvoirModal
        open={fenetre.open}
        facture={fenetre.facture}
        onClose={() => setFenetre(f => ({ ...f, open: false }))}
        onSaved={() => setVersion(v => v + 1)}
      />
    </div>
  )
}
