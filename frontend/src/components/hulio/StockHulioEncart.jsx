import { useState } from 'react'
import {
  Card, Table, Button, Modal, Form, InputNumber, Input, Select, Drawer, Tag, Typography, Space, Tooltip, message,
} from 'antd'
import {
  PlusOutlined, EditOutlined, HistoryOutlined, MinusCircleOutlined, InboxOutlined, AppstoreOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import api from '../../api/axios'
import RowActions from '../RowActions'
import { fmt } from './hulioUtils'
import { COULEURS, POLICE_TITRE, TONS_STATUT } from '../../theme'

const { Text } = Typography

// Encart « Stock Hulio » : résumé du stock des produits suivis (besoin, rupture prévue),
// avec les actions qui n'existent que dans ce module (liste des produits suivis, prix PPM/PBR)
// et les raccourcis entrée de stock / mouvements. « Gérer le stock » mène à la page Produits.
export default function StockHulioEncart({ stockHulio, produits, loading, ajoutOuvert, setAjoutOuvert, onChange }) {
  const navigate = useNavigate()

  const [ajoutProduitId, setAjoutProduitId] = useState(null)
  const [entreeProduit, setEntreeProduit] = useState(null)
  const [entreeSaving, setEntreeSaving] = useState(false)
  const [entreeForm] = Form.useForm()
  const [mvtProduit, setMvtProduit] = useState(null)
  const [mouvements, setMouvements] = useState([])
  const [mvtLoading, setMvtLoading] = useState(false)
  const [prixProduit, setPrixProduit] = useState(null)
  const [prixSaving, setPrixSaving] = useState(false)
  const [prixForm] = Form.useForm()

  const setSuiviHulio = async (produitId, actif) => {
    try {
      await api.put(`/produits/${produitId}`, { suivi_hulio: actif })
      const nom = produits.find(p => p.id === produitId)?.nom || 'Produit'
      message.success(actif ? `${nom} ajouté au suivi Hulio` : `${nom} retiré du suivi Hulio`)
      setAjoutOuvert(false)
      setAjoutProduitId(null)
      onChange()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const openPrix = (p) => {
    prixForm.setFieldsValue({ prix: parseFloat(p.prix), pbr: p.pbr !== null && p.pbr !== undefined ? parseFloat(p.pbr) : null })
    setPrixProduit(p)
  }

  const savePrix = async (values) => {
    setPrixSaving(true)
    try {
      await api.put(`/produits/${prixProduit.id}`, { prix: values.prix, pbr: values.pbr ?? null })
      message.success(`Prix de ${prixProduit.nom} mis à jour (nouvelles factures)`)
      setPrixProduit(null)
      onChange()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setPrixSaving(false)
    }
  }

  const openEntree = (p) => {
    entreeForm.resetFields()
    entreeForm.setFieldsValue({ notes: 'Réception fournisseur' })
    setEntreeProduit(p)
  }

  const saveEntree = async (values) => {
    setEntreeSaving(true)
    try {
      await api.post('/stock/entree', { produit_id: entreeProduit.id, quantite: values.quantite, notes: values.notes || null })
      message.success(`${values.quantite} boîte(s) de ${entreeProduit.nom} ajoutée(s) au stock`)
      setEntreeProduit(null)
      onChange()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setEntreeSaving(false)
    }
  }

  const openMouvements = async (p) => {
    setMvtProduit(p)
    setMvtLoading(true)
    try {
      const r = await api.get(`/stock/mouvements/${p.id}`)
      setMouvements(r.data)
    } catch {
      message.error('Erreur lors du chargement des mouvements')
    } finally {
      setMvtLoading(false)
    }
  }

  const columns = [
    {
      title: 'Produit', key: 'nom',
      render: (_, p) => <div><Text strong>{p.nom}</Text><div><Text type="secondary">{p.reference}</Text></div></div>,
    },
    {
      title: 'Stock actuel', key: 'stock', align: 'center',
      render: (_, p) => <Text strong style={{ fontSize: 18, color: p.stockNum <= 0 ? TONS_STATUT.danger.couleur : COULEURS.graphite, fontFamily: POLICE_TITRE, fontWeight: 600 }}>{p.stockNum}</Text>,
    },
    {
      title: 'Besoin 30 j', key: 'b30', align: 'center',
      render: (_, p) => <Text style={{ color: p.besoin30 > p.stockNum ? TONS_STATUT.danger.couleur : undefined }}>{p.besoin30}</Text>,
    },
    {
      title: <Tooltip title="Après toutes les livraisons prévues des traitements en cours">Après livraisons prévues</Tooltip>,
      key: 'apres', align: 'center',
      render: (_, p) => (
        <Tooltip title={`${p.reserve} boîte(s) réservée(s) · ${p.patients} patient(s) en cours`}>
          {p.apres < 0
            ? <Tag color="error" style={{ fontSize: 14 }}>Manque {-p.apres}</Tag>
            : <Tag color="success" style={{ fontSize: 14 }}>{p.apres} disponible(s)</Tag>}
        </Tooltip>
      ),
    },
    {
      title: 'Rupture prévue', key: 'rupture',
      render: (_, p) => p.dateRupture
        ? <Tag color={dayjs(p.dateRupture).diff(dayjs(), 'day') <= 30 ? 'error' : 'warning'} style={{ fontSize: 14 }}>le {fmt(p.dateRupture)}</Tag>
        : <Text type="secondary">—</Text>,
    },
    {
      title: <Tooltip title="Prix public Maroc / Prix base de remboursement, repris sur les nouvelles factures">PPM / PBR</Tooltip>,
      key: 'prix',
      render: (_, p) => (
        <Space size={4}>
          <Text>{parseFloat(p.prix).toFixed(2)}</Text>
          <Text type="secondary">/</Text>
          {p.pbr !== null && p.pbr !== undefined
            ? <Text>{parseFloat(p.pbr).toFixed(2)}</Text>
            : <Tag color="warning" style={{ margin: 0 }}>PBR ?</Tag>}
        </Space>
      ),
    },
    {
      title: '', key: 'actions', align: 'right',
      render: (_, p) => (
        <RowActions
          principales={[{ key: 'entree', label: 'Entrée de stock', icon: <PlusOutlined />, onClick: () => openEntree(p) }]}
          autres={[
            { key: 'prix', label: 'Modifier les prix (PPM / PBR)', icon: <EditOutlined />, onClick: () => openPrix(p) },
            { key: 'mvt', label: 'Voir les mouvements de stock', icon: <HistoryOutlined />, onClick: () => openMouvements(p) },
            {
              key: 'retirer', label: 'Retirer du suivi Hulio', icon: <MinusCircleOutlined />, danger: true,
              onClick: () => setSuiviHulio(p.id, false),
              confirm: {
                titre: `Retirer ${p.nom} du suivi Hulio ?`,
                texte: p.patients
                  ? 'Les traitements existants le conservent, mais il ne sera plus proposé pour les nouveaux traitements.'
                  : 'Il ne sera plus proposé pour les nouveaux traitements. Le stock ne change pas.',
                okText: 'Oui, retirer',
              },
            },
          ]}
        />
      ),
    },
  ]

  return (
    <Card
      size="small"
      style={{ borderRadius: 20, marginBottom: 20 }}
      title={<Space style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 20, color: COULEURS.graphite }}><InboxOutlined style={{ color: COULEURS.bleu }} /> Stock Hulio</Space>}
      extra={
        <Space wrap>
          <Button icon={<PlusOutlined />} onClick={() => { setAjoutProduitId(null); setAjoutOuvert(true) }}>
            Ajouter un produit suivi
          </Button>
          <Button icon={<AppstoreOutlined />} onClick={() => navigate('/produits?filtre=hulio')}>
            Gérer le stock
          </Button>
        </Space>
      }
    >
      <Table
        columns={columns}
        dataSource={stockHulio}
        rowKey="id"
        loading={loading}
        pagination={false}
        size="small"
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: 'Aucun produit suivi. Cliquez sur « Ajouter un produit suivi » pour choisir le produit Hulio dans votre stock.' }}
      />

      {/* Ajout d'un produit au suivi */}
      <Modal
        zIndex={1100}
        title="Ajouter un produit au suivi Hulio"
        open={ajoutOuvert}
        onCancel={() => setAjoutOuvert(false)}
        onOk={() => ajoutProduitId && setSuiviHulio(ajoutProduitId, true)}
        okText="Ajouter"
        okButtonProps={{ disabled: !ajoutProduitId, size: 'large' }}
        cancelButtonProps={{ size: 'large' }}
        cancelText="Annuler"
        width={500}
      >
        <Text type="secondary" style={{ display: 'block', margin: '12px 0', fontSize: 15 }}>
          Choisissez un produit existant de votre stock. Il sera proposé dans les traitements Hulio.
        </Text>
        <Select
          showSearch optionFilterProp="label" placeholder="Rechercher un produit" style={{ width: '100%' }} size="large"
          value={ajoutProduitId} onChange={setAjoutProduitId}
          options={produits.filter(p => !p.suivi_hulio).map(p => ({
            value: p.id, label: `${p.nom} — ${p.reference} (stock ${parseFloat(p.stock)})`,
          }))}
        />
      </Modal>

      {/* Entrée de stock */}
      <Modal
        zIndex={1100}
        title={`Entrée de stock — ${entreeProduit?.nom || ''}`}
        open={!!entreeProduit}
        onCancel={() => setEntreeProduit(null)}
        onOk={() => entreeForm.submit()}
        okText="Ajouter au stock"
        cancelText="Annuler"
        okButtonProps={{ size: 'large' }}
        cancelButtonProps={{ size: 'large' }}
        confirmLoading={entreeSaving}
        width={420}
        forceRender
      >
        <Form form={entreeForm} layout="vertical" onFinish={saveEntree} style={{ marginTop: 16 }} size="large">
          <Form.Item name="quantite" label="Nombre de boîtes reçues" rules={[{ required: true, message: 'Requis' }]}>
            <InputNumber min={1} style={{ width: '100%' }} autoFocus />
          </Form.Item>
          <Form.Item name="notes" label="Provenance / note">
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      {/* Prix PPM / PBR */}
      <Modal
        zIndex={1100}
        title={`Prix — ${prixProduit?.nom || ''}`}
        open={!!prixProduit}
        onCancel={() => setPrixProduit(null)}
        onOk={() => prixForm.submit()}
        okText="Enregistrer"
        cancelText="Annuler"
        okButtonProps={{ size: 'large' }}
        cancelButtonProps={{ size: 'large' }}
        confirmLoading={prixSaving}
        width={420}
        forceRender
      >
        <Form form={prixForm} layout="vertical" onFinish={savePrix} style={{ marginTop: 16 }} size="large">
          <Form.Item name="prix" label="PPM — prix public Maroc (TTC)" rules={[{ required: true, message: 'Requis' }]}>
            <InputNumber min={0} step={0.01} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="pbr" label="PBR — prix base de remboursement">
            <InputNumber min={0} step={0.01} style={{ width: '100%' }} />
          </Form.Item>
          <Text type="secondary">
            Les factures déjà émises gardent leurs prix ; modifiez-les si besoin avec « Compléter » sur la facture.
          </Text>
        </Form>
      </Modal>

      {/* Mouvements de stock d'un produit */}
      <Drawer
        title={`Mouvements — ${mvtProduit?.nom || ''}`}
        open={!!mvtProduit}
        onClose={() => setMvtProduit(null)}
        size={560}
      >
        <Table
          size="small"
          loading={mvtLoading}
          dataSource={mouvements}
          rowKey="id"
          pagination={{ pageSize: 20, hideOnSinglePage: true }}
          columns={[
            { title: 'Date', key: 'date', width: 110, render: (_, m) => fmt(m.date) },
            {
              title: 'Mouvement', key: 'type', width: 100,
              render: (_, m) => m.type === 'entrée'
                ? <Tag color="success">+{parseFloat(m.quantite)}</Tag>
                : <Tag color="error">−{parseFloat(m.quantite)}</Tag>,
            },
            {
              title: 'Origine', key: 'notes',
              render: (_, m) => m.notes || (m.bon_livraison_id ? `BL #${m.bon_livraison_id}` : '—'),
            },
          ]}
        />
      </Drawer>
    </Card>
  )
}
