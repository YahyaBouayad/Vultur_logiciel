import {
  Table, Button, Input, Space, Typography, Modal, Form,
  Select, InputNumber, Popconfirm, message, Tooltip, Drawer,
  Divider, DatePicker, Upload, Popover, Segmented,
} from 'antd'
import {
  PlusOutlined, SearchOutlined, EditOutlined, DeleteOutlined,
  CheckCircleOutlined, SendOutlined, MinusCircleOutlined,
  FilePdfOutlined, UploadOutlined
} from '@ant-design/icons'
import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import api from '../api/axios'
import RowActions from '../components/RowActions'
import PageEnTete from '../components/PageEnTete'
import useActionUrl from '../hooks/useActionUrl'
import usePersistentState from '../hooks/usePersistentState'
import NomCellule from '../components/NomCellule'
import StatutPill from '../components/StatutPill'
import { COULEURS, TONS_STATUT, POLICE_TITRE } from '../theme'

const { Text } = Typography

const CYCLE       = ['brouillon', 'envoyé', 'reçu']
const statutTon   = { brouillon: 'neutre', envoyé: 'info', reçu: 'succes' }
const statutLabel = { brouillon: 'Brouillon', envoyé: 'Envoyé', reçu: 'Reçu' }

const nextAction = {
  brouillon: { label: 'Marquer envoyé', icon: <SendOutlined /> },
  envoyé:    { label: 'Marquer reçu',   icon: <CheckCircleOutlined /> },
}

const totalLigne = (l) =>
  (l.quantite || 0) * (l.prix_unitaire || 0) * (1 - (l.remise || 0) / 100)

const totalBC = (bc) =>
  bc.lignes.reduce((s, l) => s + l.quantite * Number(l.prix_unitaire) * (1 - Number(l.remise || 0) / 100), 0)

const numBC = (id) => String(id).padStart(4, '0')

const stop = (e) => e?.stopPropagation?.()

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
      okButtonProps={{ danger: !!item.danger }}
      onConfirm={item.onClick}
    >
      {bouton}
    </Popconfirm>
  )
}

export default function Achats() {
  const [bons, setBons]         = useState([])
  const [loading, setLoading]   = useState(true)
  const [charge, setCharge]     = useState(false) // premières données reçues (pour les liens ?ouvrir= / ?nouveau=)
  const [search, setSearch]     = useState('')
  const [filtreStatut, setFiltreStatut] = usePersistentState('achats:statut', 'tous')

  const [fournisseurs, setFournisseurs] = useState([])
  const [produits, setProduits]         = useState([])

  const [modalOpen, setModalOpen]           = useState(false)
  const [modalMode, setModalMode]           = useState('create')
  const [editingId, setEditingId]           = useState(null)
  const [formLoading, setFormLoading]       = useState(false)
  const [lignes, setLignes]                 = useState([{ produit_id: null, quantite: 1, prix_unitaire: 0, remise: 0 }])
  const [pdfBase64, setPdfBase64]           = useState(null)  // nouveau PDF choisi dans la modale
  const [pdfExistant, setPdfExistant]       = useState(false) // le BC édité a déjà un PDF en base
  const [tvaActive, setTvaActive]           = useState(false)
  const [originalTvaIncluse, setOriginalTvaIncluse] = useState(false)

  const [drawer, setDrawer]     = useState(false)
  const [selected, setSelected] = useState(null)
  const [noteEdit, setNoteEdit] = useState({ id: null, value: '' })

  const [form] = Form.useForm()

  // Index par id (évite des recherches linéaires répétées dans les rendus et les colonnes)
  const fournisseursById = useMemo(() => new Map(fournisseurs.map(f => [f.id, f])), [fournisseurs])
  const produitsById     = useMemo(() => new Map(produits.map(p => [p.id, p])), [produits])

  // referentiels=false : après une action sur un BC, seuls les BC sont rechargés
  // (fournisseurs et produits ne sont pas modifiés depuis cette page)
  const fetchAll = async ({ referentiels = true } = {}) => {
    try {
      const [bc, f, p] = await Promise.all([
        api.get('/bons-commande'),
        referentiels ? api.get('/fournisseurs') : null,
        referentiels ? api.get('/produits') : null,
      ])
      setBons(bc.data)
      if (f) setFournisseurs(f.data)
      if (p) setProduits(p.data)
      // Rafraîchit le drawer si un BC était sélectionné
      setSelected(prev => {
        if (!prev) return prev
        return bc.data.find(b => b.id === prev.id) || prev
      })
      setCharge(true)
    } catch {
      message.error('Impossible de charger les bons de commande')
    } finally {
      setLoading(false)
    }
  }

  // Chargement initial (différé d'un tour : pas de mise à jour d'état synchrone dans l'effet)
  useEffect(() => {
    const t = setTimeout(() => { fetchAll() }, 0)
    return () => clearTimeout(t)
  }, [])

  // Recherche (N° ou fournisseur) — appliquée avant le filtre de statut pour les compteurs
  const trouves = useMemo(() => {
    const q = search.toLowerCase().replace(/^#/, '')
    return bons.filter(b => {
      const fourn = fournisseursById.get(b.fournisseur_id)
      return (
        String(b.id).includes(q) ||
        (fourn?.nom || '').toLowerCase().includes(q)
      )
    })
  }, [search, bons, fournisseursById])

  const compte = useMemo(() => {
    const c = { tous: trouves.length, brouillon: 0, envoyé: 0, reçu: 0 }
    trouves.forEach(b => { if (c[b.statut] != null) c[b.statut] += 1 })
    return c
  }, [trouves])

  const filtered = useMemo(
    () => (filtreStatut === 'tous' ? trouves : trouves.filter(b => b.statut === filtreStatut)),
    [trouves, filtreStatut]
  )

  const openAdd = () => {
    form.resetFields()
    form.setFieldsValue({ date: dayjs() })
    setLignes([{ produit_id: null, quantite: 1, prix_unitaire: 0, remise: 0 }])
    setPdfBase64(null)
    setPdfExistant(false)
    setTvaActive(false)
    setOriginalTvaIncluse(false)
    setModalMode('create')
    setEditingId(null)
    setModalOpen(true)
  }

  const openEdit = (record) => {
    setDrawer(false) // une seule fenêtre à la fois
    form.setFieldsValue({
      fournisseur_id: record.fournisseur_id,
      date: dayjs(record.date),
      notes: record.notes || '',
    })
    setLignes(record.lignes.map(l => ({
      produit_id:    l.produit_id,
      quantite:      l.quantite,
      prix_unitaire: Number(l.prix_unitaire),
      remise:        Number(l.remise || 0),
    })))
    setPdfBase64(null)
    setPdfExistant(!!record.has_pdf)
    setTvaActive(record.tva_incluse || false)
    setOriginalTvaIncluse(record.tva_incluse || false)
    setModalMode('edit')
    setEditingId(record.id)
    setModalOpen(true)
  }

  const openDetail = (record) => {
    setSelected(record)
    setDrawer(true)
  }

  /* ── Liens : ?ouvrir=<id>, ?nouveau=1 ── */
  useActionUrl({
    pret: charge,
    onOuvrir: (id) => {
      const bc = bons.find(b => b.id === id)
      if (bc) {
        // Le filtre mémorisé ne doit pas cacher le bon ouvert depuis un lien
        if (filtreStatut !== 'tous' && filtreStatut !== bc.statut) setFiltreStatut('tous')
        openDetail(bc)
      } else {
        message.warning(`Le bon de commande n° ${numBC(id)} est introuvable`)
      }
    },
    onNouveau: () => openAdd(),
  })

  const handleSave = async (values) => {
    if (lignes.some(l => !l.produit_id)) {
      message.error('Sélectionnez un produit pour chaque ligne')
      return
    }
    setFormLoading(true)
    try {
      // TVA : appliquer ×1,2 seulement si activation nouvelle (pas déjà incluse)
      //       retirer ÷1,2 si l'utilisateur désactive sur un BC déjà en TTC
      const applyTva  = tvaActive && !originalTvaIncluse
      const removeTva = !tvaActive && originalTvaIncluse

      const payload = {
        fournisseur_id: Number(values.fournisseur_id),
        date: values.date ? values.date.format('YYYY-MM-DD') : null,
        notes: values.notes || null,
        tva_incluse: tvaActive,
        lignes: lignes.map(l => {
          const pu = Number(l.prix_unitaire ?? 0)
          const puFinal = applyTva
            ? Math.round(pu * 1.2 * 100) / 100
            : removeTva
              ? Math.round(pu / 1.2 * 100) / 100
              : pu
          return {
            produit_id:    Number(l.produit_id),
            quantite:      Math.max(1, Math.round(Number(l.quantite ?? 1))),
            prix_unitaire: puFinal,
            remise:        Number(l.remise ?? 0),
          }
        }),
      }
      // pdf_base64 n'est envoyé que s'il change : nouveau fichier, ou suppression de l'existant
      if (pdfBase64) payload.pdf_base64 = pdfBase64
      else if (modalMode === 'edit' && !pdfExistant) payload.pdf_base64 = null
      if (modalMode === 'edit') {
        await api.put(`/bons-commande/${editingId}`, payload)
        message.success(`Bon de commande n° ${numBC(editingId)} modifié`)
      } else {
        const res = await api.post('/bons-commande', payload)
        message.success(
          res.data?.id
            ? `Bon de commande n° ${numBC(res.data.id)} créé en brouillon. Pensez à le marquer envoyé une fois transmis au fournisseur.`
            : 'Bon de commande créé',
          5,
        )
      }
      setModalOpen(false)
      fetchAll({ referentiels: false })
    } catch (e) {
      const detail = e.response?.data?.detail
      console.error('Erreur API:', e.response?.data)
      if (Array.isArray(detail)) {
        const msg = detail.map(d => `${d.loc?.slice(1).join('.')} : ${d.msg}`).join(' | ')
        message.error(msg, 6)
      } else {
        message.error(detail || 'Erreur')
      }
    } finally {
      setFormLoading(false)
    }
  }

  const handleAvancer = async (bc) => {
    const idx = CYCLE.indexOf(bc.statut)
    if (idx >= CYCLE.length - 1) return
    const suivant = CYCLE[idx + 1]
    try {
      await api.put(`/bons-commande/${bc.id}/statut`, { statut: suivant })
      message.success(
        suivant === 'reçu'
          ? `Bon de commande n° ${numBC(bc.id)} marqué reçu — le stock des produits a été augmenté`
          : `Bon de commande n° ${numBC(bc.id)} marqué envoyé au fournisseur`,
        4,
      )
      fetchAll({ referentiels: false })
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/bons-commande/${id}`)
      message.success(`Bon de commande n° ${numBC(id)} supprimé`)
      if (selected?.id === id) setDrawer(false)
      fetchAll({ referentiels: false })
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const updateLigne = (idx, field, value) => {
    const updated = [...lignes]
    updated[idx] = { ...updated[idx], [field]: value }
    if (field === 'produit_id') {
      const produit = produits.find(p => p.id === value)
      if (produit) updated[idx].prix_unitaire = Number(produit.prix)
    }
    setLignes(updated)
  }

  const addLigne    = () => setLignes([...lignes, { produit_id: null, quantite: 1, prix_unitaire: 0, remise: 0 }])
  const removeLigne = (idx) => setLignes(lignes.filter((_, i) => i !== idx))

  const handlePdfUpload = (file) => {
    if (file.size > 5 * 1024 * 1024) {
      message.error('Le fichier PDF ne doit pas dépasser 5 Mo')
      return false
    }
    const reader = new FileReader()
    reader.onload = (e) => setPdfBase64(e.target.result.split(',')[1])
    reader.readAsDataURL(file)
    return false
  }

  const removePdfFromBC = async (bc) => {
    try {
      const res = await api.put(`/bons-commande/${bc.id}`, { pdf_base64: null })
      message.success('PDF supprimé')
      setSelected(res.data)
      fetchAll({ referentiels: false })
    } catch {
      message.error('Erreur lors de la suppression du PDF')
    }
  }

  const saveNote = async (bc, value) => {
    try {
      await api.put(`/bons-commande/${bc.id}`, { notes: value || null })
      message.success('Note mise à jour')
      setNoteEdit({ id: null, value: '' })
      fetchAll({ referentiels: false })
    } catch {
      message.error('Erreur lors de la sauvegarde')
    }
  }

  const handlePdfUploadDirect = (file, bc) => {
    if (file.size > 5 * 1024 * 1024) {
      message.error('Le fichier PDF ne doit pas dépasser 5 Mo')
      return false
    }
    const reader = new FileReader()
    reader.onload = async (e) => {
      const base64 = e.target.result.split(',')[1]
      try {
        const res = await api.put(`/bons-commande/${bc.id}`, { pdf_base64: base64 })
        message.success('PDF ajouté')
        setSelected(res.data)
        fetchAll({ referentiels: false })
      } catch {
        message.error("Erreur lors de l'ajout du PDF")
      }
    }
    reader.readAsDataURL(file)
    return false
  }

  const downloadPdf = async (bc) => {
    try {
      const res = await api.get(`/bons-commande/${bc.id}/pdf`)
      const link = document.createElement('a')
      link.href = `data:application/pdf;base64,${res.data.pdf_base64}`
      link.download = `BC-${numBC(bc.id)}.pdf`
      link.click()
    } catch {
      message.error('Erreur lors du téléchargement du PDF')
    }
  }

  /* ── Action suivante selon le statut : brouillon → « Marquer envoyé », envoyé → « Marquer reçu » ── */
  const actionSuivante = (bc) => {
    const na = nextAction[bc.statut]
    if (!na) return null
    const item = {
      key: 'avancer', label: na.label, icon: na.icon, primary: true,
      onClick: () => handleAvancer(bc),
    }
    if (bc.statut === 'envoyé') {
      // Réception = entrée en stock définitive : on explique la conséquence avant d'agir
      const nb = bc.lignes.length
      item.confirm = {
        titre: `Marquer le bon n° ${numBC(bc.id)} comme reçu ?`,
        texte: `Le stock ${nb > 1 ? `des ${nb} produits` : 'du produit'} sera augmenté des quantités commandées et le prix d'achat mis à jour. Cette action ne peut pas être annulée.`,
        okText: 'Oui, marchandise reçue',
      }
    }
    return item
  }

  const itemSupprimer = (bc) => bc.statut === 'brouillon' && {
    key: 'supprimer', label: 'Supprimer', icon: <DeleteOutlined />, danger: true,
    onClick: () => handleDelete(bc.id),
    confirm: {
      titre: `Supprimer le bon de commande n° ${numBC(bc.id)} ?`,
      texte: 'Il sera effacé définitivement. Cette action ne peut pas être annulée.',
      okText: 'Oui, supprimer',
    },
  }

  const columns = [
    {
      title: 'N°',
      dataIndex: 'id',
      key: 'id',
      width: 90,
      render: (v) => <Text strong style={{ color: COULEURS.bleuAction }}>#{numBC(v)}</Text>,
    },
    {
      title: 'Fournisseur',
      dataIndex: 'fournisseur_id',
      key: 'fournisseur_id',
      render: (id) => {
        const f = fournisseursById.get(id)
        return <NomCellule nom={f?.nom} />
      },
    },
    {
      title: 'Date',
      dataIndex: 'date',
      key: 'date',
      width: 120,
      render: (v) => new Date(v).toLocaleDateString('fr-FR'),
    },
    {
      title: 'Statut',
      dataIndex: 'statut',
      key: 'statut',
      width: 120,
      render: (v) => <StatutPill ton={statutTon[v]} taille="petit">{statutLabel[v] ?? v}</StatutPill>,
    },
    {
      title: 'Total',
      key: 'total',
      width: 140,
      render: (_, r) => <Text strong>{totalBC(r).toFixed(2)} MAD</Text>,
    },
    {
      title: 'Notes',
      key: 'notes',
      render: (_, record) => (
        // Le clic sur la note ne doit pas ouvrir le détail de la ligne
        // (les événements de la bulle remontent jusqu'à la ligne à travers le portail)
        <div onClick={stop}>
          <Popover
            open={noteEdit.id === record.id}
            onOpenChange={(open) => {
              if (open) setNoteEdit({ id: record.id, value: record.notes || '' })
              else setNoteEdit({ id: null, value: '' })
            }}
            trigger="click"
            title={<span style={{ fontWeight: 600 }}>Note — BC #{record.id}</span>}
            content={
              <div style={{ width: 280 }}>
                <Input.TextArea
                  rows={3}
                  value={noteEdit.value}
                  onChange={(e) => setNoteEdit((prev) => ({ ...prev, value: e.target.value }))}
                  placeholder="Ajouter une note de suivi..."
                  autoFocus
                />
                <div style={{ display: 'flex', gap: 8, marginTop: 8, justifyContent: 'flex-end' }}>
                  <Button onClick={() => setNoteEdit({ id: null, value: '' })}>
                    Annuler
                  </Button>
                  <Button type="primary"
                    onClick={() => saveNote(record, noteEdit.value)}>
                    Enregistrer
                  </Button>
                </div>
              </div>
            }
          >
            <div style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, maxWidth: 200 }}>
              {record.notes ? (
                <Text style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 180 }}>
                  {record.notes}
                </Text>
              ) : (
                <Text type="secondary" style={{ fontSize: 14, fontStyle: 'italic' }}>Ajouter une note…</Text>
              )}
              <EditOutlined style={{ color: '#94a3b8', fontSize: 14, flexShrink: 0 }} />
            </div>
          </Popover>
        </div>
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, record) => (
        <RowActions
          principales={[actionSuivante(record)]}
          autres={[
            record.statut === 'brouillon' && {
              key: 'modifier', label: 'Modifier', icon: <EditOutlined />,
              onClick: () => openEdit(record),
            },
            record.has_pdf && {
              key: 'pdf', label: 'Télécharger le PDF joint', icon: <FilePdfOutlined />,
              onClick: () => downloadPdf(record),
            },
            itemSupprimer(record),
          ]}
        />
      ),
    },
  ]

  const totalFormulaire = lignes.reduce((s, l) => s + totalLigne(l), 0)

  return (
    <div>
      <PageEnTete
        titre="Bons de commande"
        sousTitre="Commandes passées aux fournisseurs : brouillon → envoyé → reçu (le stock augmente à la réception)"
        actions={
          <Button type="primary" size="large" icon={<PlusOutlined />} onClick={openAdd}>
            Nouveau bon de commande
          </Button>
        }
      />

      <div style={{ background: COULEURS.blanc, borderRadius: 20, padding: 20, border: `1px solid ${COULEURS.ligneDouce}` }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
          <Input
            prefix={<SearchOutlined style={{ color: COULEURS.texteSecond }} />}
            placeholder="Rechercher par N° ou fournisseur..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ maxWidth: 360 }}
            allowClear
          />
          <Segmented
            value={filtreStatut}
            onChange={setFiltreStatut}
            options={[
              { value: 'tous',      label: `Tous (${compte.tous})` },
              { value: 'brouillon', label: `Brouillons (${compte.brouillon})` },
              { value: 'envoyé',    label: `Envoyés (${compte.envoyé})` },
              { value: 'reçu',      label: `Reçus (${compte.reçu})` },
            ]}
          />
        </div>
        <Table
          columns={columns}
          dataSource={filtered}
          rowKey="id"
          loading={loading}
          pagination={{ pageSize: 10, showTotal: (t) => `${t} bon(s)` }}
          locale={{ emptyText: 'Aucun bon de commande' }}
          onRow={(r) => ({ onClick: () => openDetail(r), style: { cursor: 'pointer' } })}
        />
      </div>

      {/* Modal création / modification */}
      <Modal
        zIndex={1100}
        title={modalMode === 'edit' ? `Modifier le BC #${editingId}` : 'Nouveau bon de commande'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText={modalMode === 'edit' ? 'Enregistrer' : 'Créer'}
        cancelText="Annuler"
        confirmLoading={formLoading}
        width={920}
      >
        <Form form={form} layout="vertical" onFinish={handleSave} style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', gap: 16 }}>
            <Form.Item name="fournisseur_id" label="Fournisseur"
              rules={[{ required: true, message: 'Fournisseur requis' }]}
              style={{ flex: 2 }}>
              <Select
                placeholder="Sélectionner un fournisseur"
                options={fournisseurs.map(f => ({ value: f.id, label: f.nom }))}
                showSearch
                filterOption={(input, opt) => opt.label.toLowerCase().includes(input.toLowerCase())}
              />
            </Form.Item>
            <Form.Item name="date" label="Date" rules={[{ required: true, message: 'Date requise' }]} style={{ flex: 1 }}>
              <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
            </Form.Item>
          </div>

          <Form.Item name="notes" label="Notes">
            <Input.TextArea rows={2} placeholder="Remarques optionnelles..." />
          </Form.Item>

          <Form.Item label="PDF du bon de commande (optionnel)">
            <Upload beforeUpload={handlePdfUpload} accept=".pdf" maxCount={1} showUploadList={false}>
              <Button icon={<UploadOutlined />}>
                {(pdfBase64 || pdfExistant) ? '✓ PDF chargé — cliquer pour remplacer' : 'Joindre un PDF'}
              </Button>
            </Upload>
            {(pdfBase64 || pdfExistant) && (
              <Button type="link" danger size="small" style={{ marginLeft: 8 }}
                onClick={() => { setPdfBase64(null); setPdfExistant(false) }}>
                Supprimer
              </Button>
            )}
          </Form.Item>

          <Divider titlePlacement="start" style={{ fontSize: 14 }}>Lignes de commande</Divider>

          {/* En-tête colonnes */}
          <div style={{ display: 'grid', gridTemplateColumns: '3fr 70px 130px 100px 120px 32px', gap: 8, marginBottom: 6, padding: '0 2px' }}>
            <Text type="secondary" style={{ fontSize: 14 }}>Produit</Text>
            <Text type="secondary" style={{ fontSize: 14 }}>Qté</Text>
            <Text type="secondary" style={{ fontSize: 14 }}>Prix unitaire</Text>
            <Text type="secondary" style={{ fontSize: 14 }}>Remise</Text>
            <Text type="secondary" style={{ fontSize: 14, textAlign: 'right' }}>Sous-total</Text>
            <div />
          </div>

          {lignes.map((ligne, idx) => (
            <div key={idx} style={{ display: 'grid', gridTemplateColumns: '3fr 70px 130px 100px 120px 32px', gap: 8, marginBottom: 10, alignItems: 'center', minWidth: 0 }}>
              <div style={{ minWidth: 0, overflow: 'hidden' }}>
                <Select
                  placeholder="Produit"
                  value={ligne.produit_id}
                  onChange={(v) => updateLigne(idx, 'produit_id', v)}
                  options={produits.map(p => ({ value: p.id, label: `${p.reference} — ${p.nom}` }))}
                  showSearch
                  filterOption={(input, opt) => opt.label.toLowerCase().includes(input.toLowerCase())}
                  style={{ width: '100%' }}
                />
              </div>
              <InputNumber
                min={1} value={ligne.quantite}
                onChange={(v) => updateLigne(idx, 'quantite', v)}
                style={{ width: '100%' }}
              />
              <InputNumber
                min={0} precision={2} value={ligne.prix_unitaire}
                onChange={(v) => updateLigne(idx, 'prix_unitaire', v)}
                style={{ width: '100%' }} suffix="MAD"
              />
              <InputNumber
                min={-100} max={100} precision={1} value={ligne.remise ?? 0}
                onChange={(v) => updateLigne(idx, 'remise', v ?? 0)}
                style={{ width: '100%' }} suffix="%"
              />
              <div style={{ textAlign: 'right', fontWeight: 700, fontSize: 14, color: COULEURS.texte, whiteSpace: 'nowrap' }}>
                {totalLigne(ligne).toFixed(2)} MAD
              </div>
              <Button icon={<MinusCircleOutlined />} danger
                disabled={lignes.length === 1} onClick={() => removeLigne(idx)} />
            </div>
          ))}

          <Button type="dashed" onClick={addLigne} icon={<PlusOutlined />} block>
            Ajouter une ligne
          </Button>

          {(() => {
            // Si les prix stockés sont déjà TTC (originalTvaIncluse), on décompose en sens inverse
            const pricesAreTTC = originalTvaIncluse
            const displayHT  = pricesAreTTC ? totalFormulaire / 1.2 : totalFormulaire
            const displayTVA = pricesAreTTC ? totalFormulaire - totalFormulaire / 1.2 : totalFormulaire * 0.2
            const displayTTC = pricesAreTTC ? totalFormulaire : totalFormulaire * 1.2
            const toggleLabel = originalTvaIncluse
              ? (tvaActive ? 'TVA incluse ✓' : 'Retirer TVA')
              : 'TVA 20%'
            const toggleTooltip = originalTvaIncluse
              ? (tvaActive
                  ? 'Les prix sont déjà en TTC — désactiver retirera la TVA des prix à la sauvegarde (÷1,2)'
                  : 'Réactiver pour garder les prix TTC')
              : (tvaActive
                  ? 'Désactiver — les prix resteront HT à la sauvegarde'
                  : 'Afficher la décomposition HT / TVA 20% / TTC et sauvegarder en TTC')
            return (
              <div style={{ marginTop: 14 }}>
                {tvaActive && (
                  <div style={{
                    display: 'grid', gridTemplateColumns: '1fr 1fr 1fr',
                    gap: 1, marginBottom: 1, borderRadius: '12px 12px 0 0', overflow: 'hidden',
                    border: `1px solid ${COULEURS.ligneDouce}`, borderBottom: 'none',
                  }}>
                    <div style={{ background: '#f7f8fa', padding: '10px 14px', textAlign: 'center' }}>
                      <div style={{ color: COULEURS.texteSecond, fontSize: 14, fontWeight: 700 }}>Total HT</div>
                      <div style={{ fontWeight: 700, fontSize: 16, color: COULEURS.graphite, marginTop: 3 }}>
                        {displayHT.toFixed(2)} <span style={{ fontSize: 13, color: COULEURS.texteSecond }}>MAD</span>
                      </div>
                    </div>
                    <div style={{ background: TONS_STATUT.alerte.fond, padding: '10px 14px', textAlign: 'center', borderLeft: `1px solid ${COULEURS.ligneDouce}`, borderRight: `1px solid ${COULEURS.ligneDouce}` }}>
                      <div style={{ color: TONS_STATUT.alerte.couleur, fontSize: 14, fontWeight: 700 }}>TVA 20%</div>
                      <div style={{ fontWeight: 700, fontSize: 16, color: TONS_STATUT.alerte.couleur, marginTop: 3 }}>
                        {displayTVA.toFixed(2)} <span style={{ fontSize: 13, color: TONS_STATUT.alerte.couleur }}>MAD</span>
                      </div>
                    </div>
                    <div style={{ background: TONS_STATUT.succes.fond, padding: '10px 14px', textAlign: 'center' }}>
                      <div style={{ color: TONS_STATUT.succes.couleur, fontSize: 14, fontWeight: 700 }}>Total TTC</div>
                      <div style={{ fontWeight: 700, fontSize: 16, color: TONS_STATUT.succes.couleur, marginTop: 3 }}>
                        {displayTTC.toFixed(2)} <span style={{ fontSize: 13, color: TONS_STATUT.succes.couleur }}>MAD</span>
                      </div>
                    </div>
                  </div>
                )}
                <div style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  padding: '10px 14px', background: '#f7f8fa',
                  borderRadius: tvaActive ? '0 0 12px 12px' : 12,
                  border: tvaActive ? `1px solid ${COULEURS.ligneDouce}` : 'none',
                }}>
                  <Tooltip title={toggleTooltip}>
                    <Button
                      size="small"
                      type={tvaActive ? 'primary' : 'default'}
                      style={tvaActive ? { background: originalTvaIncluse ? TONS_STATUT.succes.couleur : TONS_STATUT.alerte.couleur, borderColor: originalTvaIncluse ? TONS_STATUT.succes.couleur : TONS_STATUT.alerte.couleur } : {}}
                      onClick={() => setTvaActive(v => !v)}
                    >
                      {toggleLabel}
                    </Button>
                  </Tooltip>
                  <Text strong style={{ fontSize: 15 }}>
                    {pricesAreTTC ? 'Total TTC' : tvaActive ? 'Total HT' : 'Total'} : {totalFormulaire.toFixed(2)} MAD
                  </Text>
                </div>
              </div>
            )
          })()}
        </Form>
      </Modal>

      {/* Drawer détail */}
      <Drawer
        title={null}
        open={drawer}
        onClose={() => setDrawer(false)}
        size={560}
        styles={{ body: { padding: 0 } }}
      >
        {selected && (
          <>
            {/* En-tête */}
            <div style={{ padding: '24px 24px 0' }}>
              <div style={{ color: COULEURS.texteSecond, fontSize: 15 }}>Bon de commande</div>
              <h2 style={{ margin: '2px 0 0', fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 28, color: COULEURS.graphite }}>
                #{String(selected.id).padStart(4, '0')}
              </h2>
              <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <StatutPill ton={statutTon[selected.statut]}>{statutLabel[selected.statut]}</StatutPill>
                {selected.tva_incluse && (
                  <StatutPill ton="succes">TVA 20% incluse</StatutPill>
                )}
              </div>
            </div>

            {/* Corps */}
            <div style={{ padding: 24 }}>

              {/* Total : encart bleu (style « Reste à payer ») */}
              <div style={{ background: COULEURS.bleuTeinte, border: `2px solid ${COULEURS.bleuBordure}`, borderRadius: 16, padding: '18px 20px', marginBottom: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700 }}>{selected.tva_incluse ? 'Total TTC' : 'Total HT'}</span>
                  <span style={{ fontFamily: POLICE_TITRE, fontSize: 30, fontWeight: 600, color: COULEURS.bleuActionFonce, whiteSpace: 'nowrap' }}>
                    {totalBC(selected).toFixed(2)} MAD
                  </span>
                </div>
                {selected.tva_incluse && (
                  <div style={{ color: COULEURS.texteSecond, fontSize: 15, marginTop: 6 }}>
                    HT : {(totalBC(selected) / 1.2).toFixed(2)} · TVA : {(totalBC(selected) - totalBC(selected) / 1.2).toFixed(2)}
                  </div>
                )}
              </div>

              {/* Actions : l'étape suivante est mise en avant */}
              {(() => {
                const suivante = actionSuivante(selected)
                const sup = itemSupprimer(selected)
                return (
                  <div style={{ marginBottom: 20 }}>
                    {suivante ? (
                      <div style={{ marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <Text type="secondary" style={{ fontSize: 15 }}>
                          {selected.statut === 'brouillon'
                            ? 'Une fois le bon transmis au fournisseur'
                            : 'Quand la marchandise est arrivée'}
                        </Text>
                        <BoutonAction item={suivante} />
                      </div>
                    ) : (
                      <div style={{ marginBottom: 12, fontSize: 16, color: TONS_STATUT.succes.couleur, fontWeight: 700, background: TONS_STATUT.succes.fond, borderRadius: 12, padding: '12px 16px' }}>
                        <CheckCircleOutlined /> Marchandise reçue — stock déjà mis à jour
                      </div>
                    )}
                    <Space wrap size={8}>
                      <BoutonAction item={{
                        key: 'modifier', label: 'Modifier', icon: <EditOutlined />,
                        onClick: () => openEdit(selected),
                      }} />
                      {sup && <BoutonAction item={sup} />}
                    </Space>
                  </div>
                )
              })()}

              {/* Infos principales */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
                <div style={{ background: '#f7f8fa', border: `1px solid ${COULEURS.ligneDouce}`, borderRadius: 12, padding: '12px 16px' }}>
                  <div style={{ color: COULEURS.texteSecond, fontSize: 15 }}>Fournisseur</div>
                  <div style={{ fontWeight: 700, color: COULEURS.texte, marginTop: 4, fontSize: 16 }}>
                    {fournisseursById.get(selected.fournisseur_id)?.nom || '—'}
                  </div>
                </div>
                <div style={{ background: '#f7f8fa', border: `1px solid ${COULEURS.ligneDouce}`, borderRadius: 12, padding: '12px 16px' }}>
                  <div style={{ color: COULEURS.texteSecond, fontSize: 15 }}>Date</div>
                  <div style={{ fontWeight: 700, color: COULEURS.texte, marginTop: 4, fontSize: 16 }}>
                    {new Date(selected.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
                  </div>
                </div>
              </div>

              {/* Notes */}
              {selected.notes && (
                <div style={{ background: TONS_STATUT.alerte.fond, borderRadius: 12, padding: '12px 16px', marginBottom: 20 }}>
                  <div style={{ color: TONS_STATUT.alerte.couleur, fontSize: 15, fontWeight: 700, marginBottom: 4 }}>Notes</div>
                  <div style={{ color: COULEURS.texte, fontSize: 16 }}>{selected.notes}</div>
                </div>
              )}

              {/* PDF */}
              <div style={{ marginBottom: 20 }}>
                {selected.has_pdf ? (
                  <Space>
                    <Button icon={<FilePdfOutlined />}
                      onClick={() => downloadPdf(selected)}>
                      Télécharger le PDF joint
                    </Button>
                    <Popconfirm
                      title="Supprimer le PDF joint ?"
                      description="Le fichier joint sera retiré de ce bon de commande."
                      onConfirm={() => removePdfFromBC(selected)}
                      okText="Oui, supprimer le PDF" cancelText="Non, revenir" okButtonProps={{ danger: true }}>
                      <Button icon={<DeleteOutlined />} danger>Supprimer le PDF</Button>
                    </Popconfirm>
                  </Space>
                ) : (
                  <Upload beforeUpload={(file) => handlePdfUploadDirect(file, selected)} accept=".pdf" maxCount={1} showUploadList={false}>
                    <Button icon={<UploadOutlined />} type="dashed" style={{ borderColor: COULEURS.ligne, color: COULEURS.texteSecond }}>
                      Joindre un PDF à ce bon
                    </Button>
                  </Upload>
                )}
              </div>

              {/* Lignes */}
              <div style={{ marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontFamily: POLICE_TITRE, fontWeight: 600, color: COULEURS.graphite, fontSize: 19 }}>
                  {selected.lignes.length} ligne{selected.lignes.length > 1 ? 's' : ''} de commande
                </Text>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                {selected.lignes.map((l) => {
                  const p = produitsById.get(l.produit_id)
                  const sousTotal = l.quantite * Number(l.prix_unitaire) * (1 - Number(l.remise || 0) / 100)
                  return (
                    <div key={l.id} style={{ background: COULEURS.blanc, border: `1px solid ${COULEURS.ligneDouce}`, borderRadius: 12, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 12 }}>
                      {/* Infos produit */}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, color: COULEURS.texte, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {p ? p.nom : `Produit #${l.produit_id}`}
                        </div>
                        <div style={{ color: COULEURS.texteSecond, fontSize: 14, marginTop: 2 }}>
                          {p?.reference && <span style={{ marginRight: 6 }}>{p.reference} ·</span>}
                          {Number(l.prix_unitaire).toFixed(2)} MAD / u.
                          {Number(l.remise || 0) !== 0 && (
                            <span style={{ marginLeft: 8, fontWeight: 600, color: Number(l.remise) > 0 ? TONS_STATUT.alerte.couleur : COULEURS.bleuAction }}>
                              {Number(l.remise) > 0 ? `−${Number(l.remise).toFixed(1)}%` : `+${Math.abs(Number(l.remise)).toFixed(1)}%`}
                            </span>
                          )}
                        </div>
                      </div>
                      {/* Badge quantité */}
                      <div style={{ flexShrink: 0, width: 48, height: 48, borderRadius: 12, background: COULEURS.bleuTeinte, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                        <span style={{ color: COULEURS.bleuActionFonce, fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 17, lineHeight: 1 }}>{l.quantite}</span>
                        <span style={{ color: COULEURS.texteSecond, fontSize: 11, fontWeight: 600, marginTop: 2 }}>unité{l.quantite > 1 ? 's' : ''}</span>
                      </div>
                      {/* Sous-total */}
                      <div style={{ fontWeight: 700, color: COULEURS.texte, fontSize: 15, whiteSpace: 'nowrap', textAlign: 'right', minWidth: 90 }}>
                        {sousTotal.toFixed(2)} MAD
                      </div>
                    </div>
                  )
                })}
              </div>

            </div>
          </>
        )}
      </Drawer>
    </div>
  )
}
