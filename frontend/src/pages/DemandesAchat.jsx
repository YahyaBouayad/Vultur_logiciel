import {
  Table, Button, Input, Space, Typography, Modal, Form,
  Select, InputNumber, Popconfirm, message, Drawer,
  Divider, Empty, DatePicker, Tabs, Tooltip,
} from 'antd'
import {
  PlusOutlined, SearchOutlined, EditOutlined, DeleteOutlined,
  CheckCircleOutlined, SendOutlined, StopOutlined,
  FilePdfOutlined, MinusCircleOutlined, ArrowRightOutlined,
} from '@ant-design/icons'
import { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import { pdf } from '@react-pdf/renderer'
import api from '../api/axios'
import { useSettings } from '../context/SettingsContext'
import DemandeAchatPDF from '../components/pdf/DemandeAchatPDF'
import RowActions from '../components/RowActions'
import PageEnTete from '../components/PageEnTete'
import useActionUrl, { versEntier } from '../hooks/useActionUrl'
import usePersistentState from '../hooks/usePersistentState'
import NomCellule from '../components/NomCellule'
import StatutPill from '../components/StatutPill'
import { COULEURS, TONS_STATUT, POLICE_TITRE } from '../theme'

const { Text } = Typography

const STATUT_TON = {
  brouillon: { ton: 'neutre' },
  envoyée:   { ton: 'info' },
  validée:   { ton: 'succes' },
  annulée:   { ton: 'neutre', symbole: '✕' },
}
const STATUT_LABEL = {
  brouillon: 'Brouillon',
  envoyée:   'Envoyée',
  validée:   'Validée',
  annulée:   'Annulée',
}

const totalDA = (da) =>
  (da.lignes || []).reduce((s, l) => s + Number(l.quantite_demandee) * Number(l.prix_unitaire), 0)

const fmt = (n, devise = 'MAD') => {
  const p = Number(n).toFixed(2).split('.')
  p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return p.join(',') + ' ' + devise
}
const fmtQte = (n, unite = '') => {
  const v = Number(n)
  const s = v % 1 === 0 ? String(v) : v.toFixed(3).replace(/\.?0+$/, '')
  return unite ? `${s} ${unite}` : s
}
const numBC = (id) => String(id).padStart(4, '0')

// Bouton d'action du tiroir : libellé visible + confirmation en français simple si demandée
function BoutonAction({ item }) {
  const bouton = (
    <Button
      size="large"
      type={item.primary ? 'primary' : 'default'}
      danger={item.danger}
      icon={item.icon}
      onClick={item.confirm ? undefined : item.onClick}
      block={item.primary}
      style={item.primary ? { height: 56, fontSize: 19 } : undefined}
    >
      {item.label}
    </Button>
  )
  if (!item.confirm) return bouton
  return (
    <Popconfirm
      title={item.confirm.titre}
      description={item.confirm.texte ? <div style={{ maxWidth: 300, fontSize: 15 }}>{item.confirm.texte}</div> : null}
      okText={item.confirm.okText || 'Oui, confirmer'}
      cancelText="Non, revenir"
      okButtonProps={{ danger: !!item.danger, size: 'middle' }}
      cancelButtonProps={{ size: 'middle' }}
      onConfirm={item.onClick}
    >
      {bouton}
    </Popconfirm>
  )
}

export default function DemandesAchat() {
  const { settings } = useSettings()
  const navigate = useNavigate()
  const devise = settings.devise || 'MAD'

  const [demandes, setDemandes]   = useState([])
  const [loading, setLoading]     = useState(true)
  const [charge, setCharge]       = useState(false) // premières données reçues (pour les liens ?ouvrir= / ?nouveau=)
  const [search, setSearch]       = useState('')
  const [ongletMemo, setActiveTab] = usePersistentState('demandes-achat:onglet', 'actives')
  const activeTab = ['actives', 'archivees'].includes(ongletMemo) ? ongletMemo : 'actives'

  const [fournisseurs, setFournisseurs] = useState([])
  const [produits, setProduits]         = useState([])

  // Modal création / édition
  const [modalOpen, setModalOpen]     = useState(false)
  const [modalMode, setModalMode]     = useState('create')
  const [editingId, setEditingId]     = useState(null)
  const [formLoading, setFormLoading] = useState(false)
  const [lignes, setLignes]           = useState([{ produit_id: null, quantite_demandee: 1, prix_unitaire: 0 }])
  const [tvaActive, setTvaActive]     = useState(false)
  const [form] = Form.useForm()

  // Drawer détail
  const [drawer, setDrawer]   = useState(false)
  const [selected, setSelected] = useState(null)

  // Modal validation
  const [validerOpen, setValiderOpen]         = useState(false)
  const [validerDA, setValiderDA]             = useState(null)
  const [validerLignes, setValiderLignes]     = useState([])
  const [tvaValiderActive, setTvaValiderActive] = useState(false)
  const [validerForm] = Form.useForm()
  const [validerLoading, setValiderLoading]   = useState(false)

  // referentiels=false : après une action sur une DA, seules les DA sont rechargées
  // (fournisseurs et produits ne sont pas modifiés depuis cette page)
  const fetchAll = async ({ referentiels = true } = {}) => {
    try {
      const [da, f, p] = await Promise.all([
        api.get('/demandes-achat'),
        referentiels ? api.get('/fournisseurs') : null,
        referentiels ? api.get('/produits') : null,
      ])
      setDemandes(da.data)
      if (f) setFournisseurs(f.data)
      if (p) setProduits(p.data)
      // Rafraîchit le drawer si une DA était sélectionnée
      setSelected(prev => {
        if (!prev) return prev
        return da.data.find(d => d.id === prev.id) || prev
      })
      setCharge(true)
    } catch {
      message.error('Impossible de charger les demandes d\'achat')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchAll() }, [])

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return demandes.filter(d => (
      d.numero.toLowerCase().includes(q) ||
      (d.fournisseur_nom || '').toLowerCase().includes(q)
    ))
  }, [search, demandes])

  const actives = useMemo(
    () => filtered.filter(d => d.statut !== 'validée' && d.statut !== 'annulée'),
    [filtered]
  )
  const archivees = useMemo(
    () => filtered.filter(d => d.statut === 'validée' || d.statut === 'annulée'),
    [filtered]
  )

  /* ── Actions API ── */
  // prefill (lien ?nouveau=1&produit=&quantite=&fournisseur=) : { produit_id, quantite, fournisseur_id }
  const openCreate = (prefill = null) => {
    setModalMode('create')
    setEditingId(null)
    const produit = prefill?.produit_id ? produits.find(p => p.id === prefill.produit_id) : null
    setLignes([{
      produit_id: produit ? produit.id : null,
      quantite_demandee: prefill?.quantite || 1,
      prix_unitaire: produit ? (Number(produit.prix) || 0) : 0,
    }])
    setTvaActive(false)
    form.resetFields()
    const fournisseurOk = prefill?.fournisseur_id && fournisseurs.some(f => f.id === prefill.fournisseur_id)
    form.setFieldsValue({ date: dayjs(), ...(fournisseurOk ? { fournisseur_id: prefill.fournisseur_id } : {}) })
    setModalOpen(true)
  }

  const openEdit = (da) => {
    setDrawer(false) // une seule fenêtre à la fois
    setModalMode('edit')
    setEditingId(da.id)
    const ls = da.lignes.map(l => ({
      produit_id: l.produit_id,
      quantite_demandee: l.quantite_demandee,
      prix_unitaire: l.prix_unitaire,
    }))
    setLignes(ls)
    setTvaActive(da.tva_estimee || false)
    form.setFieldsValue({
      fournisseur_id: da.fournisseur_id,
      date: da.date ? dayjs(da.date) : dayjs(),
      notes: da.notes,
    })
    setModalOpen(true)
  }

  const openDetail = (da) => {
    setSelected(da)
    setDrawer(true)
  }

  /* ── Liens : ?ouvrir=<id>, ?nouveau=1&produit=<id>&quantite=<n>&fournisseur=<id> ── */
  useActionUrl({
    pret: charge,
    onOuvrir: (id) => {
      const da = demandes.find(d => d.id === id)
      if (da) {
        if (da.statut === 'validée' || da.statut === 'annulée') setActiveTab('archivees')
        else setActiveTab('actives')
        openDetail(da)
      } else {
        message.warning('Cette demande d\'achat est introuvable (elle a peut-être été supprimée ou archivée)')
      }
    },
    onNouveau: (params) => {
      const q = Number(String(params.quantite ?? '').replace(',', '.'))
      openCreate({
        produit_id: versEntier(params.produit),
        quantite: Number.isFinite(q) && q > 0 ? q : null,
        fournisseur_id: versEntier(params.fournisseur),
      })
    },
  })

  const handleSubmit = async (values) => {
    if (lignes.some(l => !l.produit_id)) {
      message.error('Sélectionnez un produit pour chaque ligne')
      return
    }
    setFormLoading(true)
    try {
      const lignesPayload = lignes.map(l => ({
        produit_id: l.produit_id,
        quantite_demandee: l.quantite_demandee,
        prix_unitaire: l.prix_unitaire,  // TVA = affichage seul sur les DA
      }))
      if (modalMode === 'create') {
        const res = await api.post('/demandes-achat', {
          fournisseur_id: values.fournisseur_id,
          date: values.date?.format('YYYY-MM-DD'),
          notes: values.notes || null,
          tva_estimee: tvaActive,
          lignes: lignesPayload,
        })
        message.success(`Demande ${res.data?.numero || ''} créée en brouillon. Pensez à l'envoyer au fournisseur.`)
        setActiveTab('actives')
      } else {
        await api.put(`/demandes-achat/${editingId}`, {
          notes: values.notes || null,
          tva_estimee: tvaActive,
          lignes: lignesPayload,
        })
        message.success('Demande mise à jour')
      }
      setModalOpen(false)
      fetchAll({ referentiels: false })
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setFormLoading(false)
    }
  }

  const handleEnvoyer = async (da) => {
    try {
      await api.post(`/demandes-achat/${da.id}/envoyer`)
      message.success(`Demande ${da.numero} marquée comme envoyée au fournisseur`)
      fetchAll({ referentiels: false })
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const handleAnnuler = async (da) => {
    try {
      await api.post(`/demandes-achat/${da.id}/annuler`)
      message.success(`Demande ${da.numero} annulée`)
      fetchAll({ referentiels: false })
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const handleDelete = async (da) => {
    try {
      await api.delete(`/demandes-achat/${da.id}`)
      message.success(`Demande ${da.numero} supprimée`)
      if (selected?.id === da.id) setDrawer(false)
      fetchAll({ referentiels: false })
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  /* ── Validation ── */
  const openValider = (da) => {
    setDrawer(false) // une seule fenêtre à la fois
    setValiderDA(da)
    const ls = da.lignes.map(l => ({
      produit_id: l.produit_id,
      produit_nom: l.produit_nom,
      produit_unite: l.produit_unite,
      quantite_demandee: l.quantite_demandee,
      quantite_confirmee: l.quantite_demandee,
      prix_unitaire: l.prix_unitaire,
    }))
    setValiderLignes(ls)
    setTvaValiderActive(da.tva_estimee || false)  // pré-rempli depuis la DA
    validerForm.setFieldsValue({
      date_bc: dayjs(),
      notes_bc: '',
    })
    setValiderOpen(true)
  }

  const handleValider = async (values) => {
    setValiderLoading(true)
    try {
      const res = await api.post(`/demandes-achat/${validerDA.id}/valider`, {
        lignes: validerLignes.map(l => ({
          produit_id: l.produit_id,
          quantite_confirmee: l.quantite_confirmee,
          prix_unitaire: tvaValiderActive
            ? Math.round((l.prix_unitaire || 0) * 1.2 * 100) / 100
            : l.prix_unitaire,
        })),
        date_bc: values.date_bc?.format('YYYY-MM-DD'),
        notes_bc: values.notes_bc || null,
        tva_incluse: tvaValiderActive,
      })
      const bcId = res.data?.bon_commande_id
      message.success(
        bcId
          ? `Demande ${validerDA.numero} validée — bon de commande n° ${numBC(bcId)} créé (à retrouver dans « Bons de commande »)`
          : `Demande ${validerDA.numero} validée — bon de commande créé`,
        5,
      )
      setValiderOpen(false)
      fetchAll({ referentiels: false })
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setValiderLoading(false)
    }
  }

  /* ── Export PDF ── */
  const handlePDF = async (da) => {
    const entreprise = {
      nom:             settings.nom,
      adresse:         settings.adresse,
      ville:           settings.ville,
      telephone:       settings.telephone,
      ice:             settings.ice,
      rc:              settings.rc,
      logo:            settings.logo,
      signature:       settings.signature,
      cachet:          settings.cachet,
      couleurPrimaire: settings.couleurPrimaire,
      couleurAccent:   settings.couleurAccent,
      devise:          settings.devise,
      piedDePage:      settings.piedDePage,
      mentionsLegales: settings.mentionsLegales,
    }
    const blob = await pdf(<DemandeAchatPDF demande={da} entreprise={entreprise} />).toBlob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${da.numero.replace(/\//g, '-')}.pdf`
    a.click()
    URL.revokeObjectURL(url)
  }

  /* ── Actions d'une demande (mêmes actions dans le tableau et dans le détail) ──
     Action principale selon le statut : brouillon → « Envoyer », envoyée → « Valider → BC »,
     validée → « Voir le bon de commande ». */
  const actionsDA = (da) => {
    const ouverte   = da.statut === 'brouillon' || da.statut === 'envoyée'
    const envoyer = da.statut === 'brouillon' && {
      key: 'envoyer', label: 'Envoyer', icon: <SendOutlined />,
      onClick: () => handleEnvoyer(da),
    }
    const valider = ouverte && {
      key: 'valider', label: 'Valider → BC', icon: <CheckCircleOutlined />,
      onClick: () => openValider(da),
    }
    const voirBC = da.statut === 'validée' && da.bon_commande_id && {
      key: 'voir-bc', label: `Voir le BC n° ${numBC(da.bon_commande_id)}`, icon: <ArrowRightOutlined />,
      onClick: () => { setDrawer(false); navigate(`/achats?ouvrir=${da.bon_commande_id}`) },
    }
    const modifier = ouverte && {
      key: 'modifier', label: 'Modifier', icon: <EditOutlined />,
      onClick: () => openEdit(da),
    }
    const pdfItem = {
      key: 'pdf', label: 'Télécharger le PDF', icon: <FilePdfOutlined />,
      onClick: () => handlePDF(da),
    }
    const annuler = ouverte && {
      key: 'annuler', label: 'Annuler la demande', icon: <StopOutlined />, danger: true,
      onClick: () => handleAnnuler(da),
      confirm: {
        titre: `Annuler la demande ${da.numero} ?`,
        texte: 'Elle restera visible dans « Validées & annulées » mais ne pourra plus être envoyée ni transformée en bon de commande.',
        okText: 'Oui, annuler la demande',
      },
    }
    const supprimer = da.statut !== 'validée' && {
      key: 'supprimer', label: 'Supprimer', icon: <DeleteOutlined />, danger: true,
      onClick: () => handleDelete(da),
      confirm: {
        titre: `Supprimer la demande ${da.numero} ?`,
        texte: 'Elle sera effacée définitivement. Cette action ne peut pas être annulée.',
        okText: 'Oui, supprimer',
      },
    }

    let principale = null
    if (da.statut === 'brouillon') principale = envoyer
    else if (da.statut === 'envoyée') principale = valider
    else if (da.statut === 'validée') principale = voirBC
    if (principale) principale = { ...principale, primary: true }

    const autres = [envoyer, valider, voirBC, modifier, pdfItem, annuler, supprimer]
      .filter(Boolean)
      .filter(i => i.key !== principale?.key)
    return { principale, autres }
  }

  /* ── Colonnes ── */
  const columns = [
    {
      title: 'N°',
      dataIndex: 'numero',
      render: v => <Text strong style={{ color: COULEURS.bleuAction }}>{v}</Text>,
    },
    {
      title: 'Fournisseur',
      dataIndex: 'fournisseur_nom',
      render: v => <NomCellule nom={v} />,
    },
    {
      title: 'Date',
      dataIndex: 'date',
      render: v => v ? new Date(v).toLocaleDateString('fr-FR') : '—',
    },
    {
      title: 'Statut',
      dataIndex: 'statut',
      render: v => <StatutPill ton={STATUT_TON[v]?.ton} symbole={STATUT_TON[v]?.symbole} taille="petit">{STATUT_LABEL[v] || v}</StatutPill>,
    },
    {
      title: 'Articles',
      render: (_, r) => `${(r.lignes || []).length} ligne${(r.lignes || []).length > 1 ? 's' : ''}`,
    },
    {
      title: 'Total estimé',
      render: (_, r) => <Text strong style={{ color: COULEURS.texte }}>{fmt(totalDA(r), devise)}</Text>,
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, r) => {
        const { principale, autres } = actionsDA(r)
        return <RowActions principales={[principale]} autres={autres} />
      },
    },
  ]

  const tableProps = {
    columns,
    rowKey: 'id',
    loading,
    pagination: { pageSize: 20, showSizeChanger: false },
    onRow: (r) => ({ onClick: () => openDetail(r), style: { cursor: 'pointer' } }),
  }

  const tabItems = [
    {
      key: 'actives',
      label: (
        <span>
          Demandes en cours
          {actives.length > 0 && (
            <span style={{
              background: COULEURS.bleu, color: COULEURS.blanc, borderRadius: 10,
              fontSize: 13, fontWeight: 700, padding: '1px 8px', marginLeft: 6,
            }}>{actives.length}</span>
          )}
        </span>
      ),
      children: (
        <Table
          {...tableProps}
          dataSource={actives}
          locale={{ emptyText: <Empty description="Aucune demande en cours" /> }}
        />
      ),
    },
    {
      key: 'archivees',
      label: 'Validées & annulées',
      children: (
        <Table
          {...tableProps}
          dataSource={archivees}
          locale={{ emptyText: <Empty description="Aucune demande archivée" /> }}
        />
      ),
    },
  ]

  /* ── Ligne helper ── */
  const updateLigne = (i, field, val) => {
    setLignes(prev => {
      const next = [...prev]
      next[i] = { ...next[i], [field]: val }
      if (field === 'produit_id' && val) {
        const p = produits.find(x => x.id === val)
        if (p && !next[i].prix_unitaire) next[i].prix_unitaire = Number(p.prix) || 0
      }
      return next
    })
  }

  const totalLignes = lignes.reduce((s, l) => s + Number(l.quantite_demandee || 0) * Number(l.prix_unitaire || 0), 0)
  const totalValider = validerLignes.reduce((s, l) => s + Number(l.quantite_confirmee || 0) * Number(l.prix_unitaire || 0), 0)


  return (
    <div>
      {/* ── En-tête ── */}
      <PageEnTete
        titre="Demandes d'achat"
        sousTitre="Créez vos demandes, envoyez-les aux fournisseurs et validez-les en bons de commande"
        actions={
          <Button type="primary" size="large" icon={<PlusOutlined />}
            onClick={() => openCreate()}>
            Nouvelle demande
          </Button>
        }
      />

      {/* ── Barre de recherche ── */}
      <div style={{ marginBottom: 16 }}>
        <Input
          prefix={<SearchOutlined style={{ color: COULEURS.texteSecond }} />}
          placeholder="Rechercher par numéro ou fournisseur…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          allowClear
          style={{ maxWidth: 360 }}
        />
      </div>

      {/* ── Onglets ── */}
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={tabItems}
        style={{ background: COULEURS.blanc, borderRadius: 20, padding: '12px 20px', border: `1px solid ${COULEURS.ligneDouce}` }}
      />

      {/* ── Modal Création / Édition ── */}
      <Modal
        zIndex={1100}
        title={modalMode === 'create' ? 'Nouvelle demande d\'achat' : 'Modifier la demande'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={formLoading}
        okText={modalMode === 'create' ? 'Créer' : 'Enregistrer'}
        width={760}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <div style={{ display: 'flex', gap: 16 }}>
            <Form.Item name="fournisseur_id" label="Fournisseur" rules={[{ required: true }]} style={{ flex: 1 }}>
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="Sélectionner un fournisseur"
                disabled={modalMode === 'edit'}
                options={fournisseurs.map(f => ({ value: f.id, label: f.nom }))}
              />
            </Form.Item>
            <Form.Item name="date" label="Date" style={{ width: 160 }}>
              <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
            </Form.Item>
          </div>
          <Form.Item name="notes" label="Notes">
            <Input.TextArea rows={2} placeholder="Remarques, délai souhaité, etc." />
          </Form.Item>
        </Form>

        <Divider>Articles demandés</Divider>
        {lignes.map((ligne, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Produit"
              style={{ flex: 2 }}
              value={ligne.produit_id}
              onChange={v => updateLigne(i, 'produit_id', v)}
              options={produits.map(p => ({ value: p.id, label: `${p.nom} (${p.reference})` }))}
            />
            <InputNumber
              min={0.001} step={0.001} precision={3}
              value={ligne.quantite_demandee}
              onChange={v => updateLigne(i, 'quantite_demandee', v)}
              style={{ width: 110 }}
              placeholder="Quantité"
            />
            <InputNumber
              min={0} step={0.01} precision={2}
              value={ligne.prix_unitaire}
              onChange={v => updateLigne(i, 'prix_unitaire', v)}
              style={{ width: 120 }}
              placeholder="Prix U."
              suffix={settings.devise || 'MAD'}
            />
            <Button
              type="text" danger icon={<MinusCircleOutlined />}
              onClick={() => setLignes(prev => prev.filter((_, j) => j !== i))}
              disabled={lignes.length <= 1}
            />
          </div>
        ))}
        <Button
          type="dashed" icon={<PlusOutlined />} block
          onClick={() => setLignes(prev => [...prev, { produit_id: null, quantite_demandee: 1, prix_unitaire: 0 }])}
          style={{ marginTop: 4 }}
        >
          Ajouter un article
        </Button>
        <div style={{ marginTop: 12 }}>
          {tvaActive && (
            <div style={{
              display: 'grid', gridTemplateColumns: '1fr 1fr 1fr',
              gap: 1, marginBottom: 1, borderRadius: '12px 12px 0 0', overflow: 'hidden',
              border: `1px solid ${COULEURS.ligneDouce}`, borderBottom: 'none',
            }}>
              <div style={{ background: '#f7f8fa', padding: '10px 14px', textAlign: 'center' }}>
                <div style={{ color: COULEURS.texteSecond, fontSize: 14, fontWeight: 700 }}>Total HT</div>
                <div style={{ fontWeight: 700, fontSize: 16, color: COULEURS.graphite, marginTop: 3 }}>{fmt(totalLignes, devise)}</div>
              </div>
              <div style={{ background: TONS_STATUT.alerte.fond, padding: '10px 14px', textAlign: 'center', borderLeft: `1px solid ${COULEURS.ligneDouce}`, borderRight: `1px solid ${COULEURS.ligneDouce}` }}>
                <div style={{ color: TONS_STATUT.alerte.couleur, fontSize: 14, fontWeight: 700 }}>TVA 20%</div>
                <div style={{ fontWeight: 700, fontSize: 16, color: TONS_STATUT.alerte.couleur, marginTop: 3 }}>{fmt(totalLignes * 0.2, devise)}</div>
              </div>
              <div style={{ background: TONS_STATUT.succes.fond, padding: '10px 14px', textAlign: 'center' }}>
                <div style={{ color: TONS_STATUT.succes.couleur, fontSize: 14, fontWeight: 700 }}>Total TTC</div>
                <div style={{ fontWeight: 700, fontSize: 16, color: TONS_STATUT.succes.couleur, marginTop: 3 }}>{fmt(totalLignes * 1.2, devise)}</div>
              </div>
            </div>
          )}
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '10px 14px', background: '#f7f8fa',
            borderRadius: tvaActive ? '0 0 12px 12px' : 12,
            border: tvaActive ? `1px solid ${COULEURS.ligneDouce}` : 'none',
          }}>
            <Tooltip title="Estimation informative — les prix de la demande ne sont pas modifiés. La TVA sera appliquée si activée lors de la validation en Bon de commande.">
              <Button
                size="small"
                type={tvaActive ? 'primary' : 'default'}
                style={tvaActive ? { background: TONS_STATUT.alerte.couleur, borderColor: TONS_STATUT.alerte.couleur } : {}}
                onClick={() => setTvaActive(v => !v)}
              >
                TVA 20% {tvaActive ? '(estimation)' : ''}
              </Button>
            </Tooltip>
            <Text strong style={{ fontSize: 15 }}>
              {tvaActive ? 'Estimé HT' : 'Total estimé'} : {fmt(totalLignes, devise)}
            </Text>
          </div>
        </div>
      </Modal>

      {/* ── Modal Validation ── */}
      <Modal
        zIndex={1100}
        title="Valider la demande → Bon de commande"
        open={validerOpen}
        onCancel={() => setValiderOpen(false)}
        onOk={() => validerForm.submit()}
        confirmLoading={validerLoading}
        okText="Valider et créer le BC"
        width={720}
        destroyOnHidden
      >
        <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
          Vérifiez et ajustez les quantités et prix avant de créer le bon de commande.
        </Text>
        <Form form={validerForm} layout="inline" onFinish={handleValider} style={{ marginBottom: 16 }}>
          <Form.Item name="date_bc" label="Date du BC">
            <DatePicker format="DD/MM/YYYY" />
          </Form.Item>
          <Form.Item name="notes_bc" label="Notes BC">
            <Input placeholder="Notes pour le BC" style={{ width: 200 }} />
          </Form.Item>
        </Form>

        <Divider>Articles à confirmer</Divider>
        {validerLignes.map((l, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
            <Text style={{ flex: 2 }}>{l.produit_nom}</Text>
            <Text type="secondary" style={{ width: 120, textAlign: 'right', fontSize: 13 }}>
              Demandé : {fmtQte(l.quantite_demandee, l.produit_unite)}
            </Text>
            <InputNumber
              min={0.001} step={0.001} precision={3}
              value={l.quantite_confirmee}
              onChange={v => setValiderLignes(prev => {
                const next = [...prev]; next[i] = { ...next[i], quantite_confirmee: v }; return next
              })}
              style={{ width: 110 }}
              suffix={l.produit_unite}
            />
            <InputNumber
              min={0} step={0.01} precision={2}
              value={l.prix_unitaire}
              onChange={v => setValiderLignes(prev => {
                const next = [...prev]; next[i] = { ...next[i], prix_unitaire: v }; return next
              })}
              style={{ width: 120 }}
              suffix={settings.devise || 'MAD'}
            />
          </div>
        ))}
        <div style={{ marginTop: 12 }}>
          {tvaValiderActive && (
            <div style={{
              display: 'grid', gridTemplateColumns: '1fr 1fr 1fr',
              gap: 1, marginBottom: 1, borderRadius: '12px 12px 0 0', overflow: 'hidden',
              border: `1px solid ${COULEURS.ligneDouce}`, borderBottom: 'none',
            }}>
              <div style={{ background: '#f7f8fa', padding: '10px 14px', textAlign: 'center' }}>
                <div style={{ color: COULEURS.texteSecond, fontSize: 14, fontWeight: 700 }}>Total HT</div>
                <div style={{ fontWeight: 700, fontSize: 16, color: COULEURS.graphite, marginTop: 3 }}>{fmt(totalValider, devise)}</div>
              </div>
              <div style={{ background: TONS_STATUT.alerte.fond, padding: '10px 14px', textAlign: 'center', borderLeft: `1px solid ${COULEURS.ligneDouce}`, borderRight: `1px solid ${COULEURS.ligneDouce}` }}>
                <div style={{ color: TONS_STATUT.alerte.couleur, fontSize: 14, fontWeight: 700 }}>TVA 20%</div>
                <div style={{ fontWeight: 700, fontSize: 16, color: TONS_STATUT.alerte.couleur, marginTop: 3 }}>{fmt(totalValider * 0.2, devise)}</div>
              </div>
              <div style={{ background: TONS_STATUT.succes.fond, padding: '10px 14px', textAlign: 'center' }}>
                <div style={{ color: TONS_STATUT.succes.couleur, fontSize: 14, fontWeight: 700 }}>Total TTC</div>
                <div style={{ fontWeight: 700, fontSize: 16, color: TONS_STATUT.succes.couleur, marginTop: 3 }}>{fmt(totalValider * 1.2, devise)}</div>
              </div>
            </div>
          )}
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '10px 14px', background: '#f7f8fa',
            borderRadius: tvaValiderActive ? '0 0 12px 12px' : 12,
            border: tvaValiderActive ? `1px solid ${COULEURS.ligneDouce}` : 'none',
          }}>
            <Tooltip title={tvaValiderActive ? "Désactiver l'affichage TVA" : 'Afficher le détail HT / TVA 20% / TTC'}>
              <Button
                size="small"
                type={tvaValiderActive ? 'primary' : 'default'}
                style={tvaValiderActive ? { background: TONS_STATUT.alerte.couleur, borderColor: TONS_STATUT.alerte.couleur } : {}}
                onClick={() => setTvaValiderActive(v => !v)}
              >
                TVA 20%
              </Button>
            </Tooltip>
            <Text strong style={{ fontSize: 15 }}>
              {tvaValiderActive ? 'Total HT' : 'Total BC estimé'} : {fmt(totalValider, devise)}
            </Text>
          </div>
        </div>
      </Modal>

      {/* ── Drawer Détail : point central, toutes les actions libellées ── */}
      <Drawer
        title={selected ? `Demande d'achat ${selected.numero}` : ''}
        open={drawer}
        onClose={() => setDrawer(false)}
        size={540}
      >
        {selected && (() => {
          const { principale, autres } = actionsDA(selected)
          return (
            <>
              <div style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <StatutPill ton={STATUT_TON[selected.statut]?.ton} symbole={STATUT_TON[selected.statut]?.symbole}>
                  {STATUT_LABEL[selected.statut]}
                </StatutPill>
                {selected.statut === 'brouillon' && (
                  <Text type="secondary" style={{ fontSize: 15 }}>Étape suivante : l'envoyer au fournisseur</Text>
                )}
                {selected.statut === 'envoyée' && (
                  <Text type="secondary" style={{ fontSize: 15 }}>Étape suivante : la valider en bon de commande</Text>
                )}
              </div>

              {/* Actions */}
              <div style={{ marginBottom: 20 }}>
                {principale && (
                  <div style={{ marginBottom: autres.length ? 12 : 0 }}>
                    <BoutonAction item={principale} />
                  </div>
                )}
                <Space wrap size={8}>
                  {autres.map(item => <BoutonAction key={item.key} item={item} />)}
                </Space>
              </div>

              <div style={{ marginBottom: 16, fontSize: 15, lineHeight: 1.8 }}>
                <Text strong>Fournisseur : </Text><Text>{selected.fournisseur_nom}</Text><br />
                <Text strong>Date : </Text><Text>{selected.date ? new Date(selected.date).toLocaleDateString('fr-FR') : '—'}</Text><br />
                {selected.notes && <><Text strong>Notes : </Text><Text>{selected.notes}</Text></>}
              </div>
              <Divider>Articles</Divider>
              {(selected.lignes || []).map((l, i) => (
                <div key={i} style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  padding: '10px 0', borderBottom: `1px solid ${COULEURS.ligneDouce}`,
                }}>
                  <div>
                    <Text strong>{l.produit_nom}</Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 13 }}>{l.produit_reference}</Text>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <Text>Demandé : {fmtQte(l.quantite_demandee, l.produit_unite)}</Text>
                    {l.quantite_confirmee != null && (
                      <><br /><Text type="success">Confirmé : {fmtQte(l.quantite_confirmee, l.produit_unite)}</Text></>
                    )}
                    <br />
                    <Text type="secondary" style={{ fontSize: 13 }}>
                      {fmt(l.prix_unitaire, devise)} / {l.produit_unite}
                    </Text>
                  </div>
                </div>
              ))}
              <div style={{ marginTop: 20, background: COULEURS.bleuTeinte, border: `2px solid ${COULEURS.bleuBordure}`, borderRadius: 16, padding: '18px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700 }}>Total</span>
                <span style={{ fontFamily: POLICE_TITRE, fontSize: 30, fontWeight: 600, color: COULEURS.bleuActionFonce, whiteSpace: 'nowrap' }}>
                  {fmt(totalDA(selected), devise)}
                </span>
              </div>
            </>
          )
        })()}
      </Drawer>
    </div>
  )
}
