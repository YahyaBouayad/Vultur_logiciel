import { Card, Col, Row, Statistic, Typography, Table, Tabs, Button, Empty, Dropdown, Modal, Tooltip, Tag } from 'antd'
import { DownloadOutlined, FilePdfOutlined, FileZipOutlined, DownOutlined } from '@ant-design/icons'
import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import quarterOfYear from 'dayjs/plugin/quarterOfYear'
import { DatePicker } from 'antd'
import { pdf } from '@react-pdf/renderer'
import JSZip from 'jszip'
import api from '../api/axios'
import { useSettings } from '../context/SettingsContext'
import FacturePDF from '../components/pdf/FacturePDF'
import AllFacturesPDF from '../components/pdf/AllFacturesPDF'
import FactureHulioPDF from '../components/pdf/FactureHulioPDF'
import NomCellule from '../components/NomCellule'
import PageEnTete from '../components/PageEnTete'
import StatutPill from '../components/StatutPill'
import { COULEURS, POLICE_TITRE, TONS_STATUT } from '../theme'

dayjs.extend(quarterOfYear)

const { Text } = Typography
const { RangePicker } = DatePicker

// Indicateurs : carte blanche, libellé en texte secondaire, valeur en Lexend graphite
const STYLE_KPI = {
  title:   { fontSize: 16, color: COULEURS.texteSecond },
  content: { fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 20, color: COULEURS.graphite },
}

const rangePresets = [
  { label: 'Ce mois',             value: [dayjs().startOf('month'),                      dayjs().endOf('month')] },
  { label: 'Mois précédent',      value: [dayjs().subtract(1,'month').startOf('month'),   dayjs().subtract(1,'month').endOf('month')] },
  { label: 'Ce trimestre',        value: [dayjs().startOf('quarter'),                     dayjs().endOf('quarter')] },
  { label: 'Trimestre précédent', value: [dayjs().subtract(1,'quarter').startOf('quarter'), dayjs().subtract(1,'quarter').endOf('quarter')] },
  { label: 'Cette année',         value: [dayjs().startOf('year'),                        dayjs().endOf('year')] },
  { label: 'Année précédente',    value: [dayjs().subtract(1,'year').startOf('year'),      dayjs().subtract(1,'year').endOf('year')] },
]

const fmt = (n) => Number(n || 0).toFixed(2)

function exportCSV(filename, headers, rows) {
  const lines = [
    headers.join(';'),
    ...rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')),
  ]
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export default function Comptabilite() {
  const [dateRange, setDateRange] = useState([dayjs().startOf('month'), dayjs().endOf('month')])
  const [factures,     setFactures]     = useState([])
  const [achats,       setAchats]       = useState([])
  const [clients,      setClients]      = useState([])
  const [fournisseurs, setFournisseurs] = useState([])
  const [produits,     setProduits]     = useState([])
  const [loading, setLoading] = useState(false)
  const { settings } = useSettings()
  const tauxTVA = Number(settings.tva) || 0

  useEffect(() => {
    api.get('/clients').then(r => setClients(r.data)).catch(() => {})
    api.get('/fournisseurs').then(r => setFournisseurs(r.data)).catch(() => {})
    api.get('/produits').then(r => setProduits(r.data)).catch(() => {})
    load([dayjs().startOf('month'), dayjs().endOf('month')])
  }, [])

  const load = async ([debut, fin]) => {
    setLoading(true)
    try {
      const [f, a] = await Promise.all([
        api.get('/factures', { params: { date_debut: debut.format('YYYY-MM-DD'), date_fin: fin.format('YYYY-MM-DD'), skip: 0, limit: 10000 } }),
        api.get('/bons-commande', { params: { date_debut: debut.format('YYYY-MM-DD'), date_fin: fin.format('YYYY-MM-DD') } }),
      ])
      setFactures(f.data.items || [])
      setAchats(a.data || [])
    } catch {
      setFactures([])
      setAchats([])
    } finally {
      setLoading(false)
    }
  }

  const handleRangeChange = (range) => {
    setDateRange(range)
    if (range?.[0] && range?.[1]) load(range)
  }

  const totalBC = (bc) =>
    bc.lignes.reduce((s, l) => s + l.quantite * Number(l.prix_unitaire), 0)

  // KPIs calculés
  const facturesActives = factures.filter(f => f.statut !== 'annulée')
  const achatsFiltres   = achats.filter(a => a.statut === 'reçu')
  // Montants calculés par le serveur (tva_incluse, taux propre aux factures Hulio, sinon taux des paramètres)
  const tauxFacture = (f) => f.taux_tva ?? tauxTVA
  const tvaFacture  = (f) => f.montant_tva || 0
  const ttcFacture  = (f) => f.montant_ttc || 0

  const caHT            = facturesActives.reduce((s, f) => s + (f.montant_ht || 0), 0)
  const achatsHT        = achatsFiltres.reduce((s, a) => s + totalBC(a), 0)
  const tvaCollectee    = facturesActives.reduce((s, f) => s + tvaFacture(f), 0)
  const tvaDeductible   = achatsHT * tauxTVA / 100
  const soldeTVA        = tvaCollectee - tvaDeductible
  const margeBrute      = caHT - achatsHT
  const tauxMarge       = caHT > 0 ? (margeBrute / caHT) * 100 : null

  // ─── Colonnes journal des ventes ────────────────────────
  const colVentes = [
    {
      title: 'Numéro', dataIndex: 'numero', width: 170,
      render: (v, r) => (
        <>
          <Text code style={{ fontWeight: 600 }}>{v}</Text>
          {r.type_facture === 'hulio' && <Tag color="magenta" style={{ marginLeft: 4 }}>Hulio</Tag>}
        </>
      ),
    },
    {
      title: 'Client', dataIndex: 'client_id',
      render: id => <NomCellule nom={clients.find(c => c.id === id)?.nom} strong={false} />,
    },
    {
      title: 'Date', dataIndex: 'date_emission', width: 110,
      render: v => new Date(v).toLocaleDateString('fr-FR'),
    },
    {
      title: 'Échéance', dataIndex: 'date_echeance', width: 110,
      render: v => v ? new Date(v).toLocaleDateString('fr-FR') : <Text type="secondary">—</Text>,
    },
    {
      title: 'HT', key: 'ht', width: 120,
      render: (_, r) => `${fmt(r.montant_ht)} MAD`,
    },
    {
      title: 'TVA', key: 'tva', width: 110,
      render: (_, r) => <Tooltip title={`${tauxFacture(r)} %`}>{`${fmt(tvaFacture(r))} MAD`}</Tooltip>,
    },
    {
      title: 'TTC', key: 'ttc', width: 130,
      render: (_, r) => <Text strong>{fmt(ttcFacture(r))} MAD</Text>,
    },
    {
      title: 'Statut', dataIndex: 'statut', width: 100,
      render: v => {
        const map = { émise: ['info','Émise'], payée: ['succes','Payée'], annulée: ['neutre','Annulée', '✕'] }
        const [ton, label, symbole] = map[v] || ['neutre', v]
        return <StatutPill ton={ton} symbole={symbole} taille="petit">{label}</StatutPill>
      },
    },
  ]

  // ─── Colonnes journal des achats ─────────────────────────
  const colAchats = [
    {
      title: 'N°', dataIndex: 'id', width: 60,
      render: v => <Text code>#{v}</Text>,
    },
    {
      title: 'Fournisseur', dataIndex: 'fournisseur_id',
      render: id => <NomCellule nom={fournisseurs.find(f => f.id === id)?.nom} strong={false} />,
    },
    {
      title: 'Date', dataIndex: 'date', width: 110,
      render: v => new Date(v).toLocaleDateString('fr-FR'),
    },
    {
      title: 'HT', key: 'ht', width: 120,
      render: (_, r) => `${fmt(totalBC(r))} MAD`,
    },
    {
      title: 'TVA', key: 'tva', width: 110,
      render: (_, r) => `${fmt(totalBC(r) * tauxTVA / 100)} MAD`,
    },
    {
      title: 'TTC', key: 'ttc', width: 130,
      render: (_, r) => <Text strong>{fmt(totalBC(r) * (1 + tauxTVA / 100))} MAD</Text>,
    },
    {
      title: 'Statut', dataIndex: 'statut', width: 100,
      render: v => {
        const map = { brouillon: ['neutre','Brouillon'], envoyé: ['info','Envoyé'], reçu: ['succes','Reçu'] }
        const [ton, label] = map[v] || ['neutre', v]
        return <StatutPill ton={ton} taille="petit">{label}</StatutPill>
      },
    },
  ]

  const [exportLoading, setExportLoading] = useState(false)

  const fetchAllBL = async () => {
    const bls = await Promise.all(
      // Les factures Hulio n'ont pas de BL : leur détail est déjà dans la facture
      facturesActives.map(f => f.type_facture === 'hulio'
        ? Promise.resolve(null)
        : api.get(`/bons-livraison/${f.bon_livraison_id}`).then(r => r.data)
      )
    )
    return facturesActives.map((f, i) => ({ facture: f, bl: bls[i] }))
  }

  const downloadMergedPDF = async () => {
    if (facturesActives.length === 0) return
    setExportLoading(true)
    try {
      const invoices = await fetchAllBL()
      const blob = await pdf(
        <AllFacturesPDF
          invoices={invoices}
          produits={produits}
          clients={clients}
          entreprise={settings}
        />
      ).toBlob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `factures-${dateRange[0].format('YYYY-MM-DD')}_${dateRange[1].format('YYYY-MM-DD')}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      Modal.error({ title: 'Erreur', content: 'Impossible de générer le PDF fusionné.' })
    } finally {
      setExportLoading(false)
    }
  }

  const downloadZip = async () => {
    if (facturesActives.length === 0) return
    setExportLoading(true)
    try {
      const invoices = await fetchAllBL()
      const zip = new JSZip()
      await Promise.all(
        invoices.map(async ({ facture, bl }) => {
          const blob = await pdf(facture.type_facture === 'hulio'
            ? <FactureHulioPDF facture={facture} entreprise={settings} />
            : (
              <FacturePDF
                facture={facture}
                client={clients.find(c => c.id === facture.client_id)}
                bl={bl}
                produits={produits}
                entreprise={settings}
              />
            )
          ).toBlob()
          zip.file(`${facture.numero.replace(/\//g, '-')}.pdf`, blob)
        })
      )
      const content = await zip.generateAsync({ type: 'blob' })
      const url = URL.createObjectURL(content)
      const a = document.createElement('a')
      a.href = url
      a.download = `factures-${dateRange[0].format('YYYY-MM-DD')}_${dateRange[1].format('YYYY-MM-DD')}.zip`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      Modal.error({ title: 'Erreur', content: 'Impossible de générer le dossier ZIP.' })
    } finally {
      setExportLoading(false)
    }
  }

  const exportMenuItems = [
    {
      key: 'pdf',
      icon: <FilePdfOutlined style={{ color: TONS_STATUT.danger.couleur }} />,
      label: 'Un seul PDF fusionné',
      onClick: downloadMergedPDF,
    },
    {
      key: 'zip',
      icon: <FileZipOutlined style={{ color: COULEURS.graphite }} />,
      label: 'Dossier ZIP (PDF séparés)',
      onClick: downloadZip,
    },
  ]

  const exportVentes = () => {
    exportCSV(
      `journal-ventes-${dateRange[0].format('YYYY-MM-DD')}_${dateRange[1].format('YYYY-MM-DD')}.csv`,
      ['Numéro', 'Client', 'Date émission', 'Échéance', 'Montant HT', 'Taux TVA', 'TVA', 'Montant TTC', 'Statut'],
      facturesActives.map(f => [
        f.numero,
        clients.find(c => c.id === f.client_id)?.nom || '',
        new Date(f.date_emission).toLocaleDateString('fr-FR'),
        f.date_echeance ? new Date(f.date_echeance).toLocaleDateString('fr-FR') : '',
        fmt(f.montant_ht),
        `${tauxFacture(f)} %`,
        fmt(tvaFacture(f)),
        fmt(ttcFacture(f)),
        f.statut,
      ])
    )
  }

  const exportAchats = () => {
    exportCSV(
      `journal-achats-${dateRange[0].format('YYYY-MM-DD')}_${dateRange[1].format('YYYY-MM-DD')}.csv`,
      ['N°', 'Fournisseur', 'Date', 'Montant HT', `TVA ${tauxTVA}%`, 'Montant TTC', 'Statut'],
      achatsFiltres.map(a => [
        `#${a.id}`,
        fournisseurs.find(f => f.id === a.fournisseur_id)?.nom || '',
        new Date(a.date).toLocaleDateString('fr-FR'),
        fmt(totalBC(a)),
        fmt(totalBC(a) * tauxTVA / 100),
        fmt(totalBC(a) * (1 + tauxTVA / 100)),
        a.statut,
      ])
    )
  }

  const tabItems = [
    {
      key: 'ventes',
      label: `Journal des ventes (${facturesActives.length})`,
      children: (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
            <Button icon={<DownloadOutlined />} onClick={exportVentes} disabled={facturesActives.length === 0}>
              Exporter CSV
            </Button>
          </div>
          {facturesActives.length === 0 && !loading
            ? <Empty description="Aucune facture sur cette période" />
            : (
              <Table
                columns={colVentes}
                dataSource={facturesActives}
                rowKey="id"
                size="small"
                loading={loading}
                pagination={{ pageSize: 20, showTotal: t => `${t} facture(s)` }}
                summary={() => (
                  <Table.Summary fixed>
                    <Table.Summary.Row style={{ background: '#f7f8fa' }}>
                      <Table.Summary.Cell colSpan={4} align="right">
                        <Text strong>Totaux période</Text>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell>
                        <Text strong>{fmt(caHT)} MAD</Text>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell>
                        <Text strong>{fmt(tvaCollectee)} MAD</Text>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell>
                        <Text strong style={{ color: COULEURS.graphite }}>
                          {fmt(caHT + tvaCollectee)} MAD
                        </Text>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell />
                    </Table.Summary.Row>
                  </Table.Summary>
                )}
              />
            )
          }
        </>
      ),
    },
    {
      key: 'achats',
      label: `Journal des achats (${achatsFiltres.length})`,
      children: (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
            <Button icon={<DownloadOutlined />} onClick={exportAchats} disabled={achatsFiltres.length === 0}>
              Exporter CSV
            </Button>
          </div>
          {achatsFiltres.length === 0 && !loading
            ? <Empty description="Aucun achat reçu sur cette période" />
            : (
              <Table
                columns={colAchats}
                dataSource={achatsFiltres}
                rowKey="id"
                size="small"
                loading={loading}
                pagination={{ pageSize: 20, showTotal: t => `${t} achat(s)` }}
                summary={() => (
                  <Table.Summary fixed>
                    <Table.Summary.Row style={{ background: '#f7f8fa' }}>
                      <Table.Summary.Cell colSpan={3} align="right">
                        <Text strong>Totaux période</Text>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell>
                        <Text strong>{fmt(achatsHT)} MAD</Text>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell>
                        <Text strong>{fmt(tvaDeductible)} MAD</Text>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell>
                        <Text strong style={{ color: COULEURS.graphite }}>
                          {fmt(achatsHT * (1 + tauxTVA / 100))} MAD
                        </Text>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell />
                    </Table.Summary.Row>
                  </Table.Summary>
                )}
              />
            )
          }
        </>
      ),
    },
  ]

  return (
    <div>
      {/* En-tête */}
      <PageEnTete
        titre="Comptabilité"
        sousTitre="Journaux des ventes et des achats, TVA et marge sur la période choisie."
        actions={
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <RangePicker
            value={dateRange}
            onChange={handleRangeChange}
            format="DD/MM/YYYY"
            presets={rangePresets}
            size="large"
            allowClear={false}
          />
          <Dropdown
            menu={{ items: exportMenuItems }}
            disabled={facturesActives.length === 0 || exportLoading}
            trigger={['click']}
          >
            <Button
              size="large"
              icon={<DownloadOutlined />}
              loading={exportLoading}
              style={{ background: COULEURS.graphite, borderColor: COULEURS.graphite, color: COULEURS.blanc }}
            >
              Factures PDF <DownOutlined />
            </Button>
          </Dropdown>
        </div>
        }
      />

      {/* KPIs */}
      <Row gutter={[12, 12]} style={{ marginBottom: 24 }}>
        <Col xs={24} sm={12} lg={4}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="CA HT"
              value={fmt(caHT)}
              suffix="MAD"
              styles={STYLE_KPI}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>{facturesActives.length} facture(s)</Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={4}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="Achats HT"
              value={fmt(achatsHT)}
              suffix="MAD"
              styles={STYLE_KPI}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>{achatsFiltres.length} commande(s)</Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={4}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="Marge brute HT"
              value={fmt(margeBrute)}
              suffix="MAD"
              styles={STYLE_KPI}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>
              {tauxMarge !== null ? `${tauxMarge.toFixed(1)}% du CA` : '—'}
            </Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={4}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="TVA collectée"
              value={fmt(tvaCollectee)}
              suffix="MAD"
              styles={STYLE_KPI}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>Sur ventes HT</Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={4}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title={`TVA déductible (${tauxTVA}%)`}
              value={fmt(tvaDeductible)}
              suffix="MAD"
              styles={STYLE_KPI}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>Sur achats HT</Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={4}>
          <Card style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="Solde TVA"
              value={fmt(Math.abs(soldeTVA))}
              suffix="MAD"
              styles={STYLE_KPI}
            />
            <Text type="secondary" style={{ fontSize: 15 }}>
              {soldeTVA > 0 ? 'À reverser' : soldeTVA < 0 ? 'Crédit TVA' : 'Équilibré'}
            </Text>
          </Card>
        </Col>
      </Row>

      {/* Journaux */}
      <div style={{ background: COULEURS.blanc, borderRadius: 20, padding: 20, border: `1px solid ${COULEURS.ligneDouce}` }}>
        <Tabs items={tabItems} />
      </div>
    </div>
  )
}
