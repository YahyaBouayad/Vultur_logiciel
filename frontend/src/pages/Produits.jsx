import {
  Table, Button, Input, Space, Tag, Typography, Modal, Form,
  InputNumber, Drawer, Timeline, message, Tooltip,
  Card, Row, Col, Statistic, Segmented, Select, DatePicker, Checkbox, Descriptions,
} from 'antd'
import {
  PlusOutlined, SearchOutlined, EditOutlined, DeleteOutlined,
  PlusCircleOutlined, MinusCircleOutlined, HistoryOutlined, BellOutlined,
  ExclamationCircleOutlined, WarningOutlined, EyeInvisibleOutlined,
  AppstoreOutlined, RiseOutlined, FilePdfOutlined, FileExcelOutlined, BarChartOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons'
import { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { pdf } from '@react-pdf/renderer'
import dayjs from 'dayjs'
import api from '../api/axios'
import { useSettings } from '../context/SettingsContext'
import EtatStockPDF from '../components/pdf/EtatStockPDF'
import RowActions from '../components/RowActions'
import PageEnTete from '../components/PageEnTete'
import useActionUrl from '../hooks/useActionUrl'
import usePersistentState from '../hooks/usePersistentState'
import { COULEURS, POLICE_TITRE, TONS_STATUT } from '../theme'
import { MOTIFS_STOCK, motifLabel, etatStockCsv, telechargerCsv, telechargerBlob, fmtDateHeure } from '../utils/stock'

const { Text } = Typography
const { Option } = Select

// Indicateurs : carte blanche, libellé en texte secondaire, valeur en Lexend graphite
const STYLE_KPI = {
  title:   { fontSize: 16, color: COULEURS.texteSecond },
  content: { fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 26, color: COULEURS.graphite },
}

const SEUIL = 5
const UNITES = ['unité', 'kg', 'g', 'L', 'mL']
const FILTRES = ['all', 'rupture', 'faible', 'ignore', 'hulio']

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

// Produit à réapprovisionner : rupture ou stock faible, alerte non ignorée
const enAlerte = (p) => !p.alerte_ignoree && Number(p.stock) <= SEUIL

// Quantité proposée pour une demande d'achat : de quoi remonter à 2 × le seuil d'alerte
// (simple proposition, modifiable dans la demande d'achat)
const quantiteProposee = (p) => Math.max(1, Math.ceil(2 * SEUIL - Math.max(0, Number(p.stock) || 0)))

export default function Produits() {
  const navigate = useNavigate()
  const [produits, setProduits]           = useState([])
  const [loading, setLoading]             = useState(true)
  const [charge, setCharge]               = useState(false)
  const [search, setSearch]               = useState('')
  const [filtre, setFiltre]               = usePersistentState('produits:filtre', 'all')
  const [filtreType, setFiltreType]       = usePersistentState('produits:type', null)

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
  const [drawerId, setDrawerId]           = useState(null)

  const [etatModal, setEtatModal]         = useState(false)
  const [etatLoading, setEtatLoading]     = useState(null)
  const [etatForm]                        = Form.useForm()
  const { settings }                      = useSettings()

  const [form] = Form.useForm()

  const fetchProduits = () => {
    setLoading(true)
    return api.get('/produits')
      .then(res => setProduits(res.data))
      .finally(() => { setLoading(false); setCharge(true) })
  }

  useEffect(() => {
    let actif = true
    api.get('/produits')
      .then(res => { if (actif) setProduits(res.data) })
      .finally(() => { if (actif) { setLoading(false); setCharge(true) } })
    return () => { actif = false }
  }, [])

  // Le produit du tiroir est relu dans la liste (stock à jour après une entrée / sortie)
  const drawerProduit = useMemo(() => produits.find(p => p.id === drawerId) || null, [produits, drawerId])

  const kpis = useMemo(() => {
    const actifs = produits.filter(p => !p.alerte_ignoree)
    return {
      total:       produits.length,
      rupture:     actifs.filter(p => p.stock === 0).length,
      faible:      actifs.filter(p => p.stock > 0 && p.stock <= SEUIL).length,
      ignoree:     produits.filter(p => p.alerte_ignoree).length,
      hulio:       produits.filter(p => p.suivi_hulio).length,
      valeurStock: produits.reduce((s, p) => s + p.stock * Number(p.prix), 0),
    }
  }, [produits])

  const filtreActif = FILTRES.includes(filtre) ? filtre : 'all'

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    let base = produits.filter(p =>
      p.nom.toLowerCase().includes(q) || p.reference.toLowerCase().includes(q)
    )
    if (filtreActif === 'rupture') base = base.filter(p => p.stock === 0 && !p.alerte_ignoree)
    if (filtreActif === 'faible')  base = base.filter(p => p.stock > 0 && p.stock <= SEUIL && !p.alerte_ignoree)
    if (filtreActif === 'ignore')  base = base.filter(p => p.alerte_ignoree)
    if (filtreActif === 'hulio')   base = base.filter(p => p.suivi_hulio)
    if (filtreType)                base = base.filter(p => p.type_produit === filtreType)
    return base
  }, [search, produits, filtreActif, filtreType])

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

  const commander = (produit) => {
    navigate(`/demandes-achat?nouveau=1&produit=${produit.id}&quantite=${quantiteProposee(produit)}`)
  }

  const handleSave = async (values) => {
    setFormLoading(true)
    try {
      if (editingProduit) {
        await api.put(`/produits/${editingProduit.id}`, values)
        message.success(`Produit « ${values.nom} » modifié`)
      } else {
        await api.post('/produits', values)
        message.success(`Produit « ${values.nom} » ajouté au catalogue`)
      }
      setModalOpen(false)
      fetchProduits()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setFormLoading(false)
    }
  }

  const handleDelete = async (produit) => {
    try {
      await api.delete(`/produits/${produit.id}`)
      message.success(`Produit « ${produit.nom} » supprimé`)
      if (drawerId === produit.id) setDrawer(false)
      fetchProduits()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const toggleIgnore = async (produit) => {
    try {
      await api.put(`/produits/${produit.id}`, { alerte_ignoree: !produit.alerte_ignoree })
      message.success(produit.alerte_ignoree
        ? `Alerte de stock réactivée pour « ${produit.nom} »`
        : `Alerte de stock ignorée pour « ${produit.nom} »`)
      fetchProduits()
    } catch {
      message.error('Erreur')
    }
  }

  const chargerMouvements = async (id) => {
    try {
      const res = await api.get(`/stock/mouvements/${id}`)
      setMouvements(res.data)
    } catch {
      setMouvements([])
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
      message.success(`${fmtStock(values.quantite)} ${sortieProduit.unite || 'unité'} retiré(s) du stock de « ${sortieProduit.nom} »`)
      setSortieModal(false)
      fetchProduits()
      if (drawer && drawerId === sortieProduit.id) chargerMouvements(sortieProduit.id)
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
      message.success(`${fmtStock(values.quantite)} ${stockProduit.unite || 'unité'} ajouté(s) au stock de « ${stockProduit.nom} »`)
      setStockModal(false)
      fetchProduits()
      if (drawer && drawerId === stockProduit.id) chargerMouvements(stockProduit.id)
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setFormLoading(false)
    }
  }

  const openDrawer = (produit) => {
    setDrawerId(produit.id)
    setMouvements([])
    setDrawer(true)
    chargerMouvements(produit.id)
  }

  // ── Paramètres d'URL : ?ouvrir=<id>, ?nouveau=1, ?filtre=rupture|faible|hulio ──
  useActionUrl({
    pret: charge,
    onParams: (params) => {
      if (params.filtre && FILTRES.includes(params.filtre)) {
        // Filtre demandé explicitement : on retire les autres filtres pour tout montrer
        setFiltre(params.filtre)
        setFiltreType(null)
        setSearch('')
      }
    },
    onOuvrir: (id) => {
      const p = produits.find(x => x.id === id)
      if (p) openDrawer(p)
      else message.warning('Produit introuvable')
    },
    onNouveau: () => openAdd(),
  })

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

  // Actions d'un produit (tableau et tiroir) : au plus 2 visibles, le reste dans « Plus »
  const actionsProduit = (record) => {
    const alerte = enAlerte(record)
    const entree = { key: 'entree', label: 'Entrée', icon: <PlusCircleOutlined />, onClick: () => openStockModal(record), primary: !alerte }
    const sortie = {
      key: 'sortie', label: 'Sortie', icon: <MinusCircleOutlined />, onClick: () => openSortieModal(record),
      disabled: Number(record.stock) <= 0,
    }
    const cmd = { key: 'commander', label: 'Commander', icon: <ShoppingCartOutlined />, onClick: () => commander(record), primary: true }
    return {
      principales: alerte ? [cmd, entree] : [entree, sortie],
      autres: [
        alerte && sortie,
        { key: 'historique', label: 'Historique des mouvements', icon: <HistoryOutlined />, onClick: () => openDrawer(record) },
        { key: 'modifier', label: 'Modifier le produit', icon: <EditOutlined />, onClick: () => openEdit(record) },
        {
          key: 'alerte',
          label: record.alerte_ignoree ? 'Réactiver l\'alerte de stock' : 'Ignorer l\'alerte de stock',
          icon: record.alerte_ignoree ? <BellOutlined /> : <EyeInvisibleOutlined />,
          onClick: () => toggleIgnore(record),
        },
        {
          key: 'supprimer', label: 'Supprimer le produit', icon: <DeleteOutlined />, danger: true,
          onClick: () => handleDelete(record),
          confirm: {
            titre: `Supprimer « ${record.nom} » ?`,
            texte: 'Le produit sera retiré du catalogue. Cette action ne peut pas être annulée.',
            okText: 'Oui, supprimer',
          },
        },
      ],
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
      render: (v, r) => (
        <span>
          {v}
          {r.suivi_hulio && <Tag color="cyan" style={{ marginLeft: 8 }}>Hulio</Tag>}
        </span>
      ),
    },
    {
      title: 'Type',
      dataIndex: 'type_produit',
      key: 'type_produit',
      width: 200,
      render: (v) => v
        ? <Tag color={TYPE_COLOR[v] || 'default'}>{v}</Tag>
        : <Text type="secondary">—</Text>,
    },
    {
      title: 'Prix vente / achat',
      dataIndex: 'prix',
      key: 'prix',
      width: 160,
      sorter: (a, b) => Number(a.prix) - Number(b.prix),
      render: (v, r) => (
        <div style={{ lineHeight: 1.3 }}>
          <Text strong>{Number(v).toFixed(2)} MAD</Text>
          <br />
          <Tooltip title="Prix d'achat HT">
            {r.prix_achat !== null && r.prix_achat !== undefined
              ? <Text type="secondary" style={{ fontSize: 13 }}>Achat : {Number(r.prix_achat).toFixed(2)} MAD</Text>
              : <Text type="secondary" style={{ fontSize: 13, fontStyle: 'italic' }}>Achat : —</Text>}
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
      width: 290,
      render: (_, record) => <RowActions {...actionsProduit(record)} />,
    },
  ]

  const optionsFiltre = [
    { label: `Tous (${produits.length})`,       value: 'all' },
    { label: `Rupture (${kpis.rupture})`,       value: 'rupture' },
    { label: `Stock faible (${kpis.faible})`,   value: 'faible' },
    { label: `Ignorés (${kpis.ignoree})`,       value: 'ignore' },
    (kpis.hulio > 0 || filtreActif === 'hulio') && { label: `Hulio (${kpis.hulio})`, value: 'hulio' },
  ].filter(Boolean)

  const carteFiltre = (valeur) => ({
    cursor: 'pointer',
    outline: filtreActif === valeur ? `2px solid ${COULEURS.bleu}` : 'none',
  })

  return (
    <div>
      <PageEnTete
        titre="Produits & Stock"
        actions={<>
          <Button icon={<BarChartOutlined />} onClick={openEtatModal}>
            État du stock
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>
            Ajouter un produit
          </Button>
        </>}
      />

      {/* KPIs (cliquables : appliquent le filtre correspondant) */}
      <Row gutter={[12, 12]} style={{ marginBottom: 20 }}>
        <Col xs={12} sm={6}>
          <Card size="small" hoverable onClick={() => setFiltre('all')} className="vultur-tuile"
            style={{ borderRadius: 20, height: '100%', ...carteFiltre('all') }}>
            <Statistic
              title="Total produits"
              value={kpis.total}
              styles={STYLE_KPI}
              prefix={<AppstoreOutlined style={{ color: COULEURS.bleu }} />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small" hoverable onClick={() => setFiltre('rupture')} className="vultur-tuile"
            style={{ borderRadius: 20, height: '100%', ...carteFiltre('rupture') }}>
            <Statistic
              title="En rupture"
              value={kpis.rupture}
              styles={STYLE_KPI}
              prefix={<ExclamationCircleOutlined style={{ color: kpis.rupture > 0 ? TONS_STATUT.danger.couleur : COULEURS.texteSecond }} />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small" hoverable onClick={() => setFiltre('faible')} className="vultur-tuile"
            style={{ borderRadius: 20, height: '100%', ...carteFiltre('faible') }}>
            <Statistic
              title={<>Stock faible (≤ {SEUIL})</>}
              value={kpis.faible}
              styles={STYLE_KPI}
              prefix={<WarningOutlined style={{ color: kpis.faible > 0 ? TONS_STATUT.alerte.couleur : COULEURS.texteSecond }} />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small" style={{ borderRadius: 20, height: '100%' }}>
            <Statistic
              title="Valeur stock"
              value={kpis.valeurStock.toFixed(0)}
              suffix="MAD"
              styles={{ ...STYLE_KPI, content: { ...STYLE_KPI.content, fontSize: 22 } }}
              prefix={<RiseOutlined style={{ color: COULEURS.bleu }} />}
            />
          </Card>
        </Col>
      </Row>

      <div style={{ background: COULEURS.blanc, borderRadius: 20, padding: 20, border: `1px solid ${COULEURS.ligneDouce}` }}>
        {/* Barre recherche + filtres */}
        <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
            placeholder="Rechercher par nom ou référence..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ maxWidth: 300 }}
            allowClear
          />
          <Select
            placeholder="Filtrer par type"
            allowClear
            value={filtreType}
            onChange={(v) => setFiltreType(v ?? null)}
            style={{ minWidth: 230 }}
            options={TYPES_PRODUIT.map(t => ({
              value: t,
              label: <Tag color={TYPE_COLOR[t]} style={{ margin: 0 }}>{t}</Tag>,
            }))}
          />
          <Segmented
            value={filtreActif}
            onChange={setFiltre}
            options={optionsFiltre}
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
          onRow={(record) => ({ onClick: () => openDrawer(record), style: { cursor: 'pointer' } })}
        />
      </div>

      {/* Modal Ajouter / Modifier */}
      <Modal
        zIndex={1100}
        title={editingProduit ? 'Modifier le produit' : 'Nouveau produit'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText={editingProduit ? 'Enregistrer' : 'Ajouter le produit'}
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
        zIndex={1100}
        title={`Entrée de stock — ${stockProduit?.nom}`}
        open={stockModal}
        onCancel={() => setStockModal(false)}
        onOk={() => stockForm.submit()}
        okText="Ajouter au stock"
        cancelText="Annuler"
        confirmLoading={formLoading}
      >
        <Form form={stockForm} layout="vertical" onFinish={handleEntreeStock} style={{ marginTop: 16 }}>
          <Form.Item name="quantite" label={`Quantité à ajouter (${stockProduit?.unite || 'unité'}) — stock actuel : ${fmtStock(stockProduit?.stock ?? 0)}`}
            rules={[{ required: true, message: 'Quantité requise' }]}>
            <InputNumber min={0.001} step={0.001} style={{ width: '100%' }} autoFocus />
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
        zIndex={1100}
        title={`Sortie de stock — ${sortieProduit?.nom}`}
        open={sortieModal}
        onCancel={() => setSortieModal(false)}
        onOk={() => sortieForm.submit()}
        okText="Retirer du stock"
        okButtonProps={{ danger: true }}
        cancelText="Annuler"
        confirmLoading={formLoading}
      >
        <Form form={sortieForm} layout="vertical" onFinish={handleSortieStock} style={{ marginTop: 16 }}>
          <Form.Item name="quantite" label={`Quantité à retirer (${sortieProduit?.unite || 'unité'}) — stock actuel : ${fmtStock(sortieProduit?.stock ?? 0)}`}
            rules={[{ required: true, message: 'Quantité requise' }]}>
            <InputNumber min={0.001} step={0.001} max={sortieProduit?.stock} style={{ width: '100%' }} autoFocus />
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
        zIndex={1100}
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
            disabled={!!etatLoading && etatLoading !== 'pdf'} onClick={() => exporterEtat('pdf')}>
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

      {/* Tiroir : détail du produit + historique des mouvements */}
      <Drawer
        title={drawerProduit ? drawerProduit.nom : 'Produit'}
        open={drawer}
        onClose={() => setDrawer(false)}
        size={460}
      >
        {drawerProduit && (
          <>
            <Descriptions column={1} size="small" bordered style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Référence"><Text code>{drawerProduit.reference}</Text></Descriptions.Item>
              <Descriptions.Item label="Stock">
                {stockTag(drawerProduit.stock, drawerProduit.unite || 'unité', drawerProduit.alerte_ignoree)}
              </Descriptions.Item>
              <Descriptions.Item label="Prix de vente">{Number(drawerProduit.prix).toFixed(2)} MAD</Descriptions.Item>
              <Descriptions.Item label="Prix d'achat HT">
                {drawerProduit.prix_achat !== null && drawerProduit.prix_achat !== undefined
                  ? `${Number(drawerProduit.prix_achat).toFixed(2)} MAD` : '—'}
              </Descriptions.Item>
              {drawerProduit.type_produit && (
                <Descriptions.Item label="Type">
                  <Tag color={TYPE_COLOR[drawerProduit.type_produit] || 'default'}>{drawerProduit.type_produit}</Tag>
                </Descriptions.Item>
              )}
            </Descriptions>

            <Space wrap style={{ marginBottom: 20 }}>
              {enAlerte(drawerProduit) && (
                <Button type="primary" icon={<ShoppingCartOutlined />} onClick={() => commander(drawerProduit)}>
                  Commander
                </Button>
              )}
              <Button type={enAlerte(drawerProduit) ? 'default' : 'primary'} icon={<PlusCircleOutlined />}
                onClick={() => openStockModal(drawerProduit)}>
                Entrée de stock
              </Button>
              <Button icon={<MinusCircleOutlined />} disabled={Number(drawerProduit.stock) <= 0}
                onClick={() => openSortieModal(drawerProduit)}>
                Sortie de stock
              </Button>
              <Button icon={<EditOutlined />} onClick={() => openEdit(drawerProduit)}>
                Modifier
              </Button>
            </Space>
          </>
        )}

        <Text strong style={{ display: 'block', marginBottom: 12 }}>Historique des mouvements</Text>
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
                content: (
                  <div>
                    <Text strong style={{ color: isEntree ? TONS_STATUT.succes.couleur : TONS_STATUT.danger.couleur }}>
                      {isEntree ? '+' : '−'}{fmtStock(m.quantite)} {drawerProduit?.unite || 'unité'}
                    </Text>
                    {m.motif && (
                      <Tag color={m.motif === 'inventaire' ? 'blue' : 'orange'} style={{ marginLeft: 8 }}>
                        {motifLabel(m.motif)}
                      </Tag>
                    )}
                    <br />
                    <Text style={{ fontSize: 15, color: COULEURS.texteSecond }}>{source}</Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 13 }}>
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
