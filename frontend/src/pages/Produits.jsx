import {
  Table, Button, Input, Space, Tag, Typography, Modal, Form,
  InputNumber, Drawer, Timeline, Popconfirm, message, Tooltip,
  Card, Row, Col, Statistic, Segmented, Select, DatePicker, Checkbox
} from 'antd'
import {
  PlusOutlined, SearchOutlined, EditOutlined, DeleteOutlined,
  PlusCircleOutlined, MinusCircleOutlined, HistoryOutlined, BellOutlined,
  ExclamationCircleOutlined, WarningOutlined, EyeInvisibleOutlined,
  AppstoreOutlined, RiseOutlined, FilePdfOutlined, FileExcelOutlined, BarChartOutlined,
} from '@ant-design/icons'
import { useEffect, useState, useMemo } from 'react'
import { pdf } from '@react-pdf/renderer'
import dayjs from 'dayjs'
import api from '../api/axios'
import { useSettings } from '../context/SettingsContext'
import EtatStockPDF from '../components/pdf/EtatStockPDF'
import { MOTIFS_STOCK, motifLabel, etatStockCsv, telechargerCsv, telechargerBlob, fmtDateHeure } from '../utils/stock'

const { Title, Text } = Typography
const { Option } = Select

const SEUIL = 5
const UNITES = ['unité', 'kg', 'g', 'L', 'mL']

const TYPES_PRODUIT = [
  'Dispositif médical classé 1',
  'Dispositif médical classé 2',
  'Dispositif médical classé 3',
  'Cosmétique',
]

const TYPE_COLOR = {
  'Dispositif médical classé 1': 'blue',
  'Dispositif médical classé 2': 'orange',
  'Dispositif médical classé 3': 'red',
  'Cosmétique':                  'purple',
}

function fmtStock(stock) {
  const n = parseFloat(stock)
  return n % 1 === 0 ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
}

function stockTag(stock, unite, ignoree) {
  const n = parseFloat(stock)
  const label = `${fmtStock(n)} ${unite}`
  if (ignoree)    return <Tag color="default"   style={{ fontWeight: 500 }}>{label} — ignoré</Tag>
  if (n === 0)    return <Tag color="error"     style={{ fontWeight: 600 }}>Rupture</Tag>
  if (n <= SEUIL) return <Tag color="warning"   style={{ fontWeight: 600 }}>{label}</Tag>
  return               <Tag color="success"     style={{ fontWeight: 600 }}>{label}</Tag>
}

export default function Produits() {
  const [produits, setProduits]           = useState([])
  const [filtered, setFiltered]           = useState([])
  const [loading, setLoading]             = useState(false)
  const [search, setSearch]               = useState('')
  const [filtre, setFiltre]               = useState('all')
  const [filtreType, setFiltreType]       = useState(null)

  const [modalOpen, setModalOpen]         = useState(false)
  const [editingProduit, setEditing]      = useState(null)
  const [formLoading, setFormLoading]     = useState(false)

  const [stockModal, setStockModal]       = useState(false)
  const [stockProduit, setStockProduit]   = useState(null)
  const [stockForm]                       = Form.useForm()

  const [sortieModal, setSortieModal]     = useState(false)
  const [sortieProduit, setSortieProduit] = useState(null)
  const [sortieForm]                      = Form.useForm()

  const [drawer, setDrawer]               = useState(false)
  const [mouvements, setMouvements]       = useState([])
  const [drawerProduit, setDrawerProduit] = useState(null)

  const [etatModal, setEtatModal]         = useState(false)
  const [etatLoading, setEtatLoading]     = useState(null)
  const [etatForm]                        = Form.useForm()
  const { settings }                      = useSettings()

  const [form] = Form.useForm()

  const fetchProduits = async () => {
    setLoading(true)
    try {
      const res = await api.get('/produits')
      setProduits(res.data)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchProduits() }, [])

  const kpis = useMemo(() => {
    const actifs = produits.filter(p => !p.alerte_ignoree)
    return {
      total:       produits.length,
      rupture:     actifs.filter(p => p.stock === 0).length,
      faible:      actifs.filter(p => p.stock > 0 && p.stock <= SEUIL).length,
      ignoree:     produits.filter(p => p.alerte_ignoree).length,
      valeurStock: produits.reduce((s, p) => s + p.stock * Number(p.prix), 0),
    }
  }, [produits])

  useEffect(() => {
    const q = search.toLowerCase()
    let base = produits.filter(p =>
      p.nom.toLowerCase().includes(q) || p.reference.toLowerCase().includes(q)
    )
    if (filtre === 'rupture') base = base.filter(p => p.stock === 0 && !p.alerte_ignoree)
    if (filtre === 'faible')  base = base.filter(p => p.stock > 0 && p.stock <= SEUIL && !p.alerte_ignoree)
    if (filtre === 'ignore')  base = base.filter(p => p.alerte_ignoree)
    if (filtreType)           base = base.filter(p => p.type_produit === filtreType)
    setFiltered(base)
  }, [search, produits, filtre, filtreType])

  const openAdd = () => {
    setEditing(null)
    form.resetFields()
    setModalOpen(true)
  }

  const openEdit = (produit) => {
    setEditing(produit)
    form.setFieldsValue(produit)
    setModalOpen(true)
  }

  const handleSave = async (values) => {
    setFormLoading(true)
    try {
      if (editingProduit) {
        await api.put(`/produits/${editingProduit.id}`, values)
        message.success('Produit modifié')
      } else {
        await api.post('/produits', values)
        message.success('Produit ajouté')
      }
      setModalOpen(false)
      fetchProduits()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setFormLoading(false)
    }
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/produits/${id}`)
      message.success('Produit supprimé')
      fetchProduits()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const toggleIgnore = async (produit) => {
    try {
      await api.put(`/produits/${produit.id}`, { alerte_ignoree: !produit.alerte_ignoree })
      message.success(produit.alerte_ignoree ? 'Alerte réactivée' : 'Alerte de rupture ignorée')
      fetchProduits()
    } catch {
      message.error('Erreur')
    }
  }

  const openStockModal = (produit) => {
    setStockProduit(produit)
    stockForm.resetFields()
    setStockModal(true)
  }

  const openSortieModal = (produit) => {
    setSortieProduit(produit)
    sortieForm.resetFields()
    setSortieModal(true)
  }

  const handleSortieStock = async (values) => {
    setFormLoading(true)
    try {
      await api.post('/stock/sortie', {
        produit_id: sortieProduit.id, quantite: values.quantite,
        motif: values.motif || null, notes: values.notes || null,
      })
      message.success(`−${values.quantite} unités retirées`)
      setSortieModal(false)
      fetchProduits()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setFormLoading(false)
    }
  }

  const handleEntreeStock = async (values) => {
    setFormLoading(true)
    try {
      await api.post('/stock/entree', {
        produit_id: stockProduit.id, quantite: values.quantite,
        motif: values.motif || null, notes: values.notes || null,
      })
      message.success(`+${values.quantite} unités ajoutées`)
      setStockModal(false)
      fetchProduits()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setFormLoading(false)
    }
  }

  const openDrawer = async (produit) => {
    setDrawerProduit(produit)
    setDrawer(true)
    try {
      const res = await api.get(`/stock/mouvements/${produit.id}`)
      setMouvements(res.data)
    } catch {
      setMouvements([])
    }
  }

  // ── État du stock (PDF / CSV) ──────────────────────────────────────
  const openEtatModal = () => {
    etatForm.setFieldsValue({ date: dayjs(), type_produit: undefined, exclure_zero: false, alertes_seulement: false })
    setEtatModal(true)
  }

  const chargerEtat = async () => {
    const v = await etatForm.validateFields()
    const date = (v.date || dayjs()).format('YYYY-MM-DD')
    const params = { date, exclure_zero: !!v.exclure_zero, alertes_seulement: !!v.alertes_seulement }
    if (v.type_produit) params.type_produit = v.type_produit
    const res = await api.get('/stock/etat', { params })
    const filtres = { ...params, type_produit: v.type_produit, reconstitue: date < dayjs().format('YYYY-MM-DD') }
    return { etat: res.data, filtres, date }
  }

  const exporterEtat = async (format) => {
    setEtatLoading(format)
    try {
      const { etat, filtres, date } = await chargerEtat()
      if (format === 'pdf') {
        const blob = await pdf(<EtatStockPDF etat={etat} filtres={filtres} entreprise={settings} />).toBlob()
        telechargerBlob(blob, `Etat-stock-${date}.pdf`)
      } else {
        telechargerCsv(etatStockCsv(etat), `Etat-stock-${date}.csv`)
      }
      setEtatModal(false)
    } catch (e) {
      if (e?.errorFields) return // validation du formulaire
      message.error(e?.response?.data?.detail || 'Erreur lors de la génération de l\'état du stock')
    } finally {
      setEtatLoading(null)
    }
  }

  const columns = [
    {
      title: 'Référence',
      dataIndex: 'reference',
      key: 'reference',
      width: 140,
      render: (v) => <Text code>{v}</Text>,
    },
    {
      title: 'Nom',
      dataIndex: 'nom',
      key: 'nom',
    },
    {
      title: 'Type',
      dataIndex: 'type_produit',
      key: 'type_produit',
      width: 200,
      render: (v) => v
        ? <Tag color={TYPE_COLOR[v] || 'default'} style={{ fontSize: 11 }}>{v}</Tag>
        : <Text type="secondary" style={{ fontSize: 11 }}>—</Text>,
    },
    {
      title: 'Prix vente / achat',
      dataIndex: 'prix',
      key: 'prix',
      width: 150,
      sorter: (a, b) => Number(a.prix) - Number(b.prix),
      render: (v, r) => (
        <div style={{ lineHeight: 1.3 }}>
          <Text strong>{Number(v).toFixed(2)} MAD</Text>
          <br />
          <Tooltip title="Prix d'achat HT">
            {r.prix_achat !== null && r.prix_achat !== undefined
              ? <Text type="secondary" style={{ fontSize: 12 }}>Achat : {Number(r.prix_achat).toFixed(2)} MAD</Text>
              : <Text type="secondary" style={{ fontSize: 11, fontStyle: 'italic' }}>Achat : —</Text>}
          </Tooltip>
        </div>
      ),
    },
    {
      title: 'Stock',
      dataIndex: 'stock',
      key: 'stock',
      width: 130,
      sorter: (a, b) => a.stock - b.stock,
      render: (v, r) => stockTag(v, r.unite || 'unité', r.alerte_ignoree),
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 190,
      render: (_, record) => (
        <Space size={4}>
          <Tooltip title="Entrée de stock">
            <Button icon={<PlusCircleOutlined />} size="small" type="primary" ghost
              onClick={() => openStockModal(record)} />
          </Tooltip>
          <Tooltip title="Sortie de stock">
            <Button icon={<MinusCircleOutlined />} size="small" danger ghost
              onClick={() => openSortieModal(record)} />
          </Tooltip>
          <Tooltip title="Historique mouvements">
            <Button icon={<HistoryOutlined />} size="small"
              onClick={() => openDrawer(record)} />
          </Tooltip>
          <Tooltip title="Modifier">
            <Button icon={<EditOutlined />} size="small"
              onClick={() => openEdit(record)} />
          </Tooltip>
          <Tooltip title={record.alerte_ignoree ? 'Réactiver l\'alerte rupture' : 'Ignorer l\'alerte rupture'}>
            <Button
              icon={record.alerte_ignoree ? <BellOutlined /> : <EyeInvisibleOutlined />}
              size="small"
              onClick={() => toggleIgnore(record)}
              style={record.alerte_ignoree
                ? { color: '#10b981', borderColor: '#10b981' }
                : { color: '#94a3b8', borderColor: '#e2e8f0' }}
            />
          </Tooltip>
          <Tooltip title="Supprimer">
            <Popconfirm title="Supprimer ce produit ?"
              onConfirm={() => handleDelete(record.id)}
              okText="Oui" cancelText="Non">
              <Button icon={<DeleteOutlined />} size="small" danger />
            </Popconfirm>
          </Tooltip>
        </Space>
      ),
    },
  ]

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <Title level={4} style={{ margin: 0, color: '#1e293b' }}>Produits & Stock</Title>
        <Space>
          <Button icon={<BarChartOutlined />} onClick={openEtatModal}>
            État du stock
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}
            style={{ background: '#1e293b', borderColor: '#1e293b' }}>
            Ajouter un produit
          </Button>
        </Space>
      </div>

      {/* KPIs */}
      <Row gutter={[12, 12]} style={{ marginBottom: 20 }}>
        <Col xs={12} sm={6}>
          <Card size="small" style={{ borderRadius: 10, borderTop: '3px solid #3b82f6' }}>
            <Statistic
              title={<span style={{ fontSize: 12 }}>Total produits</span>}
              value={kpis.total}
              valueStyle={{ fontSize: 24, fontWeight: 700, color: '#3b82f6' }}
              prefix={<AppstoreOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small" style={{ borderRadius: 10, borderTop: `3px solid ${kpis.rupture > 0 ? '#ef4444' : '#e2e8f0'}` }}>
            <Statistic
              title={<span style={{ fontSize: 12 }}>En rupture</span>}
              value={kpis.rupture}
              valueStyle={{ fontSize: 24, fontWeight: 700, color: kpis.rupture > 0 ? '#ef4444' : '#94a3b8' }}
              prefix={<ExclamationCircleOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small" style={{ borderRadius: 10, borderTop: `3px solid ${kpis.faible > 0 ? '#f59e0b' : '#e2e8f0'}` }}>
            <Statistic
              title={<span style={{ fontSize: 12 }}>Stock faible (≤ {SEUIL})</span>}
              value={kpis.faible}
              valueStyle={{ fontSize: 24, fontWeight: 700, color: kpis.faible > 0 ? '#f59e0b' : '#94a3b8' }}
              prefix={<WarningOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small" style={{ borderRadius: 10, borderTop: '3px solid #8b5cf6' }}>
            <Statistic
              title={<span style={{ fontSize: 12 }}>Valeur stock</span>}
              value={kpis.valeurStock.toFixed(0)}
              suffix="MAD"
              valueStyle={{ fontSize: 20, fontWeight: 700, color: '#8b5cf6' }}
              prefix={<RiseOutlined />}
            />
          </Card>
        </Col>
      </Row>

      <div style={{ background: '#fff', borderRadius: 10, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
        {/* Barre recherche + filtres */}
        <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
            placeholder="Rechercher par nom ou référence..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ maxWidth: 280 }}
            allowClear
          />
          <Select
            placeholder="Filtrer par type"
            allowClear
            value={filtreType}
            onChange={setFiltreType}
            style={{ minWidth: 230 }}
            options={TYPES_PRODUIT.map(t => ({
              value: t,
              label: <Tag color={TYPE_COLOR[t]} style={{ margin: 0 }}>{t}</Tag>,
            }))}
          />
          <Segmented
            value={filtre}
            onChange={setFiltre}
            options={[
              { label: `Tous (${produits.length})`,       value: 'all' },
              { label: `Rupture (${kpis.rupture})`,       value: 'rupture' },
              { label: `Stock faible (${kpis.faible})`,   value: 'faible' },
              { label: `Ignorés (${kpis.ignoree})`,       value: 'ignore' },
            ]}
          />
        </div>

        <Table
          columns={columns}
          dataSource={filtered}
          rowKey="id"
          loading={loading}
          pagination={{ pageSize: 15, showTotal: (t) => `${t} produit(s)` }}
          locale={{ emptyText: 'Aucun produit dans cette catégorie' }}
          rowClassName={(r) => r.stock === 0 && !r.alerte_ignoree ? 'row-rupture' : ''}
        />
      </div>

      {/* Modal Ajouter / Modifier */}
      <Modal
        title={editingProduit ? 'Modifier le produit' : 'Nouveau produit'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText={editingProduit ? 'Modifier' : 'Ajouter'}
        cancelText="Annuler"
        confirmLoading={formLoading}
      >
        <Form form={form} layout="vertical" onFinish={handleSave} style={{ marginTop: 16 }}>
          <Form.Item name="nom" label="Nom" rules={[{ required: true, message: 'Nom requis' }]}>
            <Input placeholder="Ex : Amoxicilline 500mg" />
          </Form.Item>
          <Form.Item name="reference" label="Référence" rules={[{ required: true, message: 'Référence requise' }]}>
            <Input placeholder="Ex : AMX-500" />
          </Form.Item>
          <Form.Item name="type_produit" label="Type de produit">
            <Select
              placeholder="Sélectionner un type (optionnel)"
              allowClear
              options={TYPES_PRODUIT.map(t => ({
                value: t,
                label: <span><Tag color={TYPE_COLOR[t]} style={{ margin: 0, marginRight: 6 }}>{t.charAt(0)}</Tag>{t}</span>,
              }))}
            />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="prix" label="Prix de vente (MAD)" rules={[{ required: true, message: 'Prix requis' }]}>
                <InputNumber min={0} precision={2} style={{ width: '100%' }} placeholder="0.00" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="unite" label="Unité" initialValue="unité" rules={[{ required: true }]}>
                <Select>
                  {UNITES.map(u => <Option key={u} value={u}>{u}</Option>)}
                </Select>
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="prix_achat" label="Prix d'achat HT (MAD)"
                tooltip="Optionnel. Mis à jour automatiquement à la réception d'un bon de commande ou à la fin d'un ordre de fabrication. Sert à la valorisation du stock au prix d'achat.">
                <InputNumber min={0} step={0.01} style={{ width: '100%' }} placeholder="Optionnel" />
              </Form.Item>
            </Col>
            {!editingProduit && (
              <Col span={12}>
                <Form.Item name="stock" label="Stock initial" initialValue={0}>
                  <InputNumber min={0} step={0.001} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
            )}
          </Row>
        </Form>
      </Modal>

      {/* Modal Entrée de stock */}
      <Modal
        title={`Entrée de stock — ${stockProduit?.nom}`}
        open={stockModal}
        onCancel={() => setStockModal(false)}
        onOk={() => stockForm.submit()}
        okText="Confirmer"
        cancelText="Annuler"
        confirmLoading={formLoading}
      >
        <Form form={stockForm} layout="vertical" onFinish={handleEntreeStock} style={{ marginTop: 16 }}>
          <Form.Item name="quantite" label={`Quantité à ajouter (${stockProduit?.unite || 'unité'})`}
            rules={[{ required: true, message: 'Quantité requise' }]}>
            <InputNumber min={0.001} step={0.001} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="motif" label="Motif (optionnel)">
            <Select allowClear placeholder="Aucun" options={MOTIFS_STOCK} />
          </Form.Item>
          <Form.Item name="notes" label="Provenance (optionnel)">
            <Input placeholder="Ex : Achat fournisseur, Retour client…" />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal Sortie de stock */}
      <Modal
        title={`Sortie de stock — ${sortieProduit?.nom}`}
        open={sortieModal}
        onCancel={() => setSortieModal(false)}
        onOk={() => sortieForm.submit()}
        okText="Confirmer"
        okButtonProps={{ danger: true }}
        cancelText="Annuler"
        confirmLoading={formLoading}
      >
        <Form form={sortieForm} layout="vertical" onFinish={handleSortieStock} style={{ marginTop: 16 }}>
          <Form.Item name="quantite" label={`Quantité à retirer (${sortieProduit?.unite || 'unité'}) — stock actuel : ${fmtStock(sortieProduit?.stock ?? 0)}`}
            rules={[{ required: true, message: 'Quantité requise' }]}>
            <InputNumber min={0.001} step={0.001} max={sortieProduit?.stock} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="motif" label="Motif" rules={[{ required: true, message: 'Motif requis' }]}>
            <Select placeholder="Choisir un motif" options={MOTIFS_STOCK} />
          </Form.Item>
          <Form.Item name="notes" label="Commentaire (optionnel)">
            <Input placeholder="Ex : Usage interne, lot n°…" />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal État du stock */}
      <Modal
        title="État du stock"
        open={etatModal}
        onCancel={() => setEtatModal(false)}
        footer={[
          <Button key="annuler" onClick={() => setEtatModal(false)}>Annuler</Button>,
          <Button key="csv" icon={<FileExcelOutlined />} loading={etatLoading === 'csv'}
            disabled={!!etatLoading && etatLoading !== 'csv'} onClick={() => exporterEtat('csv')}>
            Exporter CSV
          </Button>,
          <Button key="pdf" type="primary" icon={<FilePdfOutlined />} loading={etatLoading === 'pdf'}
            disabled={!!etatLoading && etatLoading !== 'pdf'} onClick={() => exporterEtat('pdf')}
            style={{ background: '#1e293b', borderColor: '#1e293b' }}>
            Télécharger le PDF
          </Button>,
        ]}
      >
        <Form form={etatForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="date" label="Date" rules={[{ required: true, message: 'Date requise' }]}
            extra="Une date passée donne le stock reconstitué à la fin de ce jour, à partir des mouvements enregistrés.">
            <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} allowClear={false}
              disabledDate={(d) => d && d.isAfter(dayjs(), 'day')} />
          </Form.Item>
          <Form.Item name="type_produit" label="Type de produit">
            <Select
              placeholder="Tous les types"
              allowClear
              options={[
                ...TYPES_PRODUIT.map(t => ({
                  value: t,
                  label: <Tag color={TYPE_COLOR[t]} style={{ margin: 0 }}>{t}</Tag>,
                })),
                { value: 'Sans type', label: <Tag style={{ margin: 0 }}>Sans type</Tag> },
              ]}
            />
          </Form.Item>
          <Form.Item name="exclure_zero" valuePropName="checked" style={{ marginBottom: 8 }}>
            <Checkbox>Exclure les produits à zéro</Checkbox>
          </Form.Item>
          <Form.Item name="alertes_seulement" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Checkbox>Ruptures / stocks faibles seulement (≤ {SEUIL})</Checkbox>
          </Form.Item>
        </Form>
      </Modal>

      {/* Drawer historique */}
      <Drawer
        title={`Historique — ${drawerProduit?.nom}`}
        open={drawer}
        onClose={() => setDrawer(false)}
        width={380}
      >
        {mouvements.length === 0 ? (
          <Text type="secondary">Aucun mouvement enregistré.</Text>
        ) : (
          <Timeline
            items={mouvements.map((m) => {
              const isEntree = m.type === 'entrée'
              const source = m.bon_livraison_id
                ? `BL #${m.bon_livraison_id}`
                : m.notes || (m.inventaire_id ? 'Inventaire' : isEntree ? 'Entrée manuelle' : 'Sortie manuelle')
              return {
                color: isEntree ? 'green' : 'red',
                children: (
                  <div>
                    <Text strong style={{ color: isEntree ? '#10b981' : '#ef4444' }}>
                      {isEntree ? '+' : '−'}{fmtStock(m.quantite)} {drawerProduit?.unite || 'unité'}
                    </Text>
                    {m.motif && (
                      <Tag color={m.motif === 'inventaire' ? 'blue' : 'orange'} style={{ marginLeft: 8, fontSize: 11 }}>
                        {motifLabel(m.motif)}
                      </Tag>
                    )}
                    <br />
                    <Text style={{ fontSize: 12, color: '#64748b' }}>{source}</Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {fmtDateHeure(m.date) /* date UTC naïve du backend → heure locale */}
                    </Text>
                  </div>
                ),
              }
            })}
          />
        )}
      </Drawer>
    </div>
  )
}
