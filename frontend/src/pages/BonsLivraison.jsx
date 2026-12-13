import {
  Table, Button, Input, Space, Typography, Modal, Form,
  Select, InputNumber, message, Tooltip, Drawer,
  Divider, Empty, Tag, DatePicker, Card, Alert,
} from 'antd'
import {
  PlusOutlined, SearchOutlined, DeleteOutlined,
  CheckCircleOutlined, SendOutlined, MinusCircleOutlined,
  FileDoneOutlined, FilePdfOutlined, EditOutlined, CreditCardOutlined,
  CopyOutlined, ThunderboltOutlined, CloseCircleOutlined, FileTextOutlined,
  UndoOutlined, ClearOutlined,
} from '@ant-design/icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useImpayes } from '../context/ImpayesContext'
import { pdf } from '@react-pdf/renderer'
import dayjs from 'dayjs'
import api from '../api/axios'
import { useSettings } from '../context/SettingsContext'
import BLPDF from '../components/pdf/BLPDF'
import RowActions from '../components/RowActions'
import PageEnTete from '../components/PageEnTete'
import useActionUrl, { versEntier } from '../hooks/useActionUrl'
import usePersistentState from '../hooks/usePersistentState'
import NomCellule from '../components/NomCellule'
import StatutPill from '../components/StatutPill'
import { STATUT_BL } from '../utils/statuts'
import { COULEURS, TONS_STATUT, POLICE_TITRE } from '../theme'

const { Text } = Typography

const PAGE_SIZE   = 50
const MODES_LABEL = { espèces: 'Espèces', virement: 'Virement', chèque: 'Chèque', carte: 'Carte bancaire' }

const LIGNE_VIDE = () => ({ produit_id: null, quantite: 1, prix_unitaire: 0, remise: 0 })
const erreurApi  = (e) => e?.response?.data?.detail || 'Erreur'

const totalBL = (bl) =>
  bl.lignes.reduce((s, l) => s + l.quantite * Number(l.prix_unitaire) * (1 - Number(l.remise || 0) / 100), 0)

export default function BonsLivraison() {
  const [bons, setBons]       = useState([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [loading, setLoading] = useState(true)

  // Filtres mémorisés par page (statut et client) ; la recherche texte reste éphémère
  const [search, setSearch]             = useState('')
  // (valeurs mémorisées contrôlées : une valeur inattendue est ignorée)
  const [statutMemo, setFilterStatut] = usePersistentState('bons-livraison:statut', null)
  const [clientMemo, setFilterClient] = usePersistentState('bons-livraison:client', null)
  const filterStatut = ['brouillon', 'validé', 'livré'].includes(statutMemo) ? statutMemo : null
  const filterClient = Number.isInteger(clientMemo) ? clientMemo : null

  const [clients, setClients]   = useState([])
  const [produits, setProduits] = useState([])
  const [refsPretes, setRefsPretes] = useState(false)

  // Index par id (évite des recherches linéaires répétées dans les rendus et les colonnes)
  const clientsById  = useMemo(() => new Map(clients.map(c => [c.id, c])), [clients])
  const produitsById = useMemo(() => new Map(produits.map(p => [p.id, p])), [produits])

  const [modalOpen, setModalOpen]     = useState(false)
  const [modalMode, setModalMode]     = useState('create')
  const [editingId, setEditingId]     = useState(null)
  const [formLoading, setFormLoading] = useState(false)
  const [lignes, setLignes]           = useState([LIGNE_VIDE()])

  const [drawer, setDrawer]       = useState(false)
  const [selected, setSelected]   = useState(null)
  const [encModal, setEncModal]   = useState(false)
  const [encBL, setEncBL]         = useState(null)
  const [encSubmitting, setEncSubmitting] = useState(false)
  const [encForm] = Form.useForm()

  // « Livrer et facturer » : { bl, enCours, rapport: null | { fait, echec, raison, reste } }
  const [lef, setLef] = useState(null)
  const [facturantId, setFacturantId] = useState(null)

  const navigate = useNavigate()
  const { settings } = useSettings()
  const { refresh: refreshImpayes } = useImpayes()
  const [form] = Form.useForm()
  const searchTimer = useRef(null)
  const [pdfLoadingId, setPdfLoadingId] = useState(null)

  // Génère le PDF au clic uniquement (évite de rendre un PDF par ligne du tableau)
  const telechargerPDF = async (bl) => {
    setPdfLoadingId(bl.id)
    try {
      const blob = await pdf(
        <BLPDF
          bl={bl}
          client={clients.find(c => c.id === bl.client_id)}
          produits={produits}
          entreprise={settings}
        />
      ).toBlob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `BL-${String(bl.id).padStart(4, '0')}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      message.error('Erreur lors de la génération du PDF')
    } finally {
      setPdfLoadingId(null)
    }
  }

  const rechargerProduits = () => api.get('/produits').then(r => setProduits(r.data)).catch(() => {})

  // Charger clients et produits une seule fois (les actions d'URL attendent ce chargement)
  useEffect(() => {
    Promise.allSettled([
      api.get('/clients').then(r => setClients(r.data)),
      api.get('/produits').then(r => setProduits(r.data)),
    ]).then(() => setRefsPretes(true))
  }, [])

  // Requête de la liste (sans setState synchrone : utilisable directement dans un effet)
  const fetchBons = (pg, statut, clientId, q) => {
    const params = { skip: (pg - 1) * PAGE_SIZE, limit: PAGE_SIZE }
    if (statut)   params.statut    = statut
    if (clientId) params.client_id = clientId
    if (q)        params.q         = q
    return api.get('/bons-livraison', { params })
      .then(r => { setBons(r.data.items); setTotal(r.data.total) })
      .catch(() => { setBons([]); setTotal(0) })
      .finally(() => setLoading(false))
  }

  const loadBons = (pg, statut, clientId, q) => {
    setLoading(true)
    return fetchBons(pg, statut, clientId, q)
  }

  const recharger = () => loadBons(page, filterStatut, filterClient, search)

  // Chargement initial avec les filtres mémorisés
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchBons(1, filterStatut, filterClient, '') }, [])

  const handleStatutChange = (val) => {
    setFilterStatut(val ?? null)
    setPage(1)
    loadBons(1, val, filterClient, search)
  }

  const handleClientChange = (val) => {
    setFilterClient(val ?? null)
    setPage(1)
    loadBons(1, filterStatut, val, search)
  }

  const filtresActifs = !!(filterStatut || filterClient || search)
  const effacerFiltres = () => {
    clearTimeout(searchTimer.current)
    setSearch('')
    setFilterStatut(null)
    setFilterClient(null)
    setPage(1)
    loadBons(1, null, null, '')
  }

  const handleSearchChange = (val) => {
    setSearch(val)
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => {
      setPage(1)
      loadBons(1, filterStatut, filterClient, val)
    }, 400)
  }

  const handlePageChange = (pg) => {
    setPage(pg)
    loadBons(pg, filterStatut, filterClient, search)
  }

  const openAdd = (clientId = null) => {
    form.resetFields()
    if (clientId) form.setFieldsValue({ client_id: clientId })
    setLignes([LIGNE_VIDE()])
    setModalMode('create')
    setEditingId(null)
    setModalOpen(true)
  }

  // Nouveau BL prérempli à partir d'un BL existant (même client, mêmes lignes)
  const openDuplicate = (src) => {
    form.resetFields()
    form.setFieldsValue({ client_id: src.client_id, notes: src.notes || '' })
    setLignes((src.lignes?.length ? src.lignes : [LIGNE_VIDE()]).map(l => ({
      produit_id:    l.produit_id,
      quantite:      l.quantite,
      prix_unitaire: Number(l.prix_unitaire || 0),
      remise:        Number(l.remise || 0),
    })))
    setModalMode('create')
    setEditingId(null)
    setModalOpen(true)
  }

  const ouvrirDetail = (bl) => { setSelected(bl); setDrawer(true) }

  const ouvrirDetailParId = (id) => {
    api.get(`/bons-livraison/${id}`)
      .then(r => ouvrirDetail(r.data))
      .catch(() => message.error(`Bon de livraison #${id} introuvable`))
  }

  // Actions par URL : ?ouvrir=<id>, ?nouveau=1&client=<id>, ?client=<id> (filtre)
  // + anciens états de navigation : openAdd, openBL, duplicateBL
  useActionUrl({
    pret: refsPretes,
    onParams: (params, state) => {
      if (state?.openBL) ouvrirDetailParId(state.openBL)
      if (state?.duplicateBL) openDuplicate(state.duplicateBL)
      const clientId = versEntier(params.client)
      const nouveau = ['1', 'true', 'oui'].includes(String(params.nouveau ?? '').toLowerCase())
      if (clientId && !nouveau) handleClientChange(clientId)
    },
    onOuvrir: (id) => ouvrirDetailParId(id),
    onNouveau: (params) => openAdd(versEntier(params.client)),
  })

  const openEdit = (record) => {
    form.setFieldsValue({ client_id: record.client_id, notes: record.notes || '' })
    setLignes(record.lignes.map(l => ({
      produit_id:    l.produit_id,
      quantite:      l.quantite,
      prix_unitaire: Number(l.prix_unitaire),
      remise:        Number(l.remise || 0),
    })))
    setModalMode('edit')
    setEditingId(record.id)
    setModalOpen(true)
  }

  const handleSave = async (values) => {
    if (lignes.some(l => !l.produit_id)) {
      message.error('Sélectionnez un produit pour chaque ligne')
      return
    }
    setFormLoading(true)
    try {
      const payload = {
        client_id: values.client_id,
        notes: values.notes || null,
        lignes: lignes.map(l => ({
          produit_id:    l.produit_id,
          quantite:      l.quantite,
          prix_unitaire: l.prix_unitaire,
          remise:        l.remise || 0,
        })),
      }
      if (modalMode === 'edit') {
        const r = await api.put(`/bons-livraison/${editingId}`, payload)
        message.success(`Bon de livraison #${editingId} modifié`)
        setSelected(s => (s && s.id === editingId ? r.data : s))
      } else {
        const r = await api.post('/bons-livraison', payload)
        message.success(`Bon de livraison #${r.data.id} créé (brouillon). Prochaine étape : « Valider » ou « Livrer et facturer ».`)
      }
      setModalOpen(false)
      recharger()
    } catch (e) {
      message.error(erreurApi(e))
    } finally {
      setFormLoading(false)
    }
  }

  // Met à jour le détail ouvert si c'est le même BL
  const majSelected = (bl) => setSelected(s => (s && s.id === bl.id ? bl : s))

  const changerStatut = async (bl, statut) => {
    try {
      const r = await api.put(`/bons-livraison/${bl.id}/statut`, { statut })
      if (statut === 'validé') {
        message.success(`BL #${bl.id} validé. Prochaine étape : « Livrer et facturer ».`)
      } else {
        message.success(`BL #${bl.id} livré : les produits sont sortis du stock. Prochaine étape : « Facturer ».`)
        rechargerProduits()
      }
      majSelected(r.data)
      recharger()
    } catch (e) {
      message.error(erreurApi(e))
    }
  }

  const handleDelete = async (bl) => {
    try {
      await api.delete(`/bons-livraison/${bl.id}`)
      message.success(`Bon de livraison #${bl.id} supprimé`)
      if (selected?.id === bl.id) setDrawer(false)
      recharger()
    } catch (e) {
      message.error(erreurApi(e))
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

  const ouvrirReglement = (bl) => {
    setEncBL(bl)
    encForm.setFieldsValue({ date: dayjs(), mode: 'espèces' })
    setEncModal(true)
  }

  const encaisserBL = async (values) => {
    setEncSubmitting(true)
    try {
      const r = await api.put(`/bons-livraison/${encBL.id}/encaisser`, {
        mode_encaissement: values.mode,
        date_encaissement: values.date.format('YYYY-MM-DD'),
      })
      message.success(`BL #${encBL.id} marqué comme réglé (${totalBL(r.data).toFixed(2)} MAD, sans facture)`)
      setEncModal(false)
      encForm.resetFields()
      majSelected(r.data)
      recharger()
      refreshImpayes()
    } catch (e) {
      message.error(erreurApi(e))
    } finally {
      setEncSubmitting(false)
    }
  }

  const annulerEncaissement = async (bl) => {
    try {
      const r = await api.delete(`/bons-livraison/${bl.id}/encaisser`)
      message.success(`Règlement du BL #${bl.id} annulé : le BL est de nouveau à régler`)
      majSelected(r.data)
      recharger()
    } catch (e) {
      message.error(erreurApi(e))
    }
  }

  // POST /factures (route existante). BL réglé directement : le montant encaissé est TTC →
  // facture « TVA incluse » (imposé aussi par le serveur), le règlement converti la solde.
  const posterFacture = (bl) =>
    api.post('/factures', { bon_livraison_id: bl.id, tva_incluse: !!bl.encaisse }).then(r => r.data)

  const apresFacture = (bl, facture, prefixe = '') => {
    message.success(bl.encaisse
      ? `${prefixe}Facture ${facture.numero} créée et enregistrée comme payée (TVA incluse : montant réglé considéré TTC)`
      : `${prefixe}Facture ${facture.numero} créée pour le BL #${bl.id}`)
    refreshImpayes()
    setDrawer(false)
    navigate(`/factures?ouvrir=${facture.id}`)
  }

  const facturer = async (bl) => {
    setFacturantId(bl.id)
    try {
      const f = await posterFacture(bl)
      apresFacture(bl, f)
    } catch (e) {
      message.error(erreurApi(e))
    } finally {
      setFacturantId(null)
    }
  }

  // ── « Livrer et facturer » : enchaîne les routes existantes, s'arrête à la première erreur ──
  const ouvrirLivrerFacturer = (bl) => setLef({ bl, enCours: false, rapport: null })

  const lancerLivrerFacturer = async () => {
    let etat = lef.bl
    const fait = []
    const echec = (etape, e, reste) => {
      setLef({ bl: etat, enCours: false, rapport: { fait, echec: etape, raison: erreurApi(e), reste } })
      majSelected(etat)
      recharger()
    }
    setLef(l => ({ ...l, enCours: true, rapport: null }))

    if (etat.statut === 'brouillon') {
      try {
        etat = (await api.put(`/bons-livraison/${etat.id}/statut`, { statut: 'validé' })).data
        fait.push('Le BL a été validé.')
      } catch (e) {
        echec('La validation du BL n\'a pas pu être faite.', e,
          'Rien n\'a été modifié : le BL reste en brouillon, le stock n\'a pas bougé, aucune facture n\'a été créée.')
        return
      }
    }

    if (etat.statut === 'validé') {
      try {
        etat = (await api.put(`/bons-livraison/${etat.id}/statut`, { statut: 'livré' })).data
        fait.push('Le BL est livré : les produits sont sortis du stock.')
        rechargerProduits()
      } catch (e) {
        echec('La livraison n\'a pas pu être faite.', e,
          'Le BL reste « Validé ». Le stock n\'a pas bougé et aucune facture n\'a été créée. '
          + 'Corrigez le problème (par exemple le stock ou les quantités), puis cliquez de nouveau sur « Livrer et facturer ».')
        return
      }
    }

    try {
      const f = await posterFacture(etat)
      setLef(null)
      recharger()
      apresFacture(etat, f, `BL #${etat.id} livré. `)
    } catch (e) {
      // Le BL a peut-être déjà une facture (créée ailleurs) : on relit le BL avant d'expliquer
      try {
        const frais = (await api.get(`/bons-livraison/${etat.id}`)).data
        if (frais?.facture_id) {
          etat = frais
          setLef({
            bl: etat, enCours: false,
            rapport: {
              fait, echec: 'Ce BL a déjà une facture.', raison: erreurApi(e), factureId: frais.facture_id,
              reste: 'Rien d\'autre à faire : cliquez sur « Voir la facture » pour l\'ouvrir (encaisser, PDF…).',
            },
          })
          majSelected(etat)
          recharger()
          return
        }
      } catch { /* relecture impossible : compte rendu standard ci-dessous */ }
      echec('La facture n\'a pas pu être créée.', e,
        'Le BL est bien livré (les produits sont sortis du stock) mais il n\'est pas encore facturé. '
        + 'Vous pouvez réessayer maintenant ou plus tard avec le bouton « Facturer ».')
    }
  }

  const addLigne    = () => setLignes([...lignes, LIGNE_VIDE()])
  const removeLigne = (idx) => setLignes(lignes.filter((_, i) => i !== idx))

  // ── Actions disponibles pour un BL (partagées entre la ligne du tableau et le détail) ──
  const actionsBL = (bl) => {
    const nonLivre = bl.statut !== 'livré'
    const aRegler  = bl.statut === 'livré' && !bl.facture_id && !bl.encaisse
    const regle    = bl.statut === 'livré' && !bl.facture_id && bl.encaisse

    const valider = { key: 'valider', label: 'Valider', icon: <SendOutlined />, onClick: () => changerStatut(bl, 'validé') }
    const lefItem = {
      key: 'lef', label: 'Livrer et facturer', icon: <ThunderboltOutlined />,
      onClick: () => ouvrirLivrerFacturer(bl),
    }
    const livrerSeul = {
      key: 'livrer', label: 'Livrer sans facturer', icon: <CheckCircleOutlined />,
      onClick: () => changerStatut(bl, 'livré'),
      confirm: {
        titre: `Livrer le BL #${bl.id} sans facturer ?`,
        texte: 'Les produits vont sortir du stock. Aucune facture ne sera créée pour l\'instant : vous pourrez cliquer sur « Facturer » plus tard.',
        okText: 'Oui, livrer',
      },
    }
    const facturerItem = {
      key: 'facturer',
      label: regle ? 'Créer la facture payée' : 'Facturer',
      icon: <FileDoneOutlined />,
      onClick: () => facturer(bl),
      disabled: facturantId === bl.id,
    }
    const voirFacture = {
      key: 'voir-facture', label: 'Voir la facture', icon: <FileTextOutlined />,
      onClick: () => navigate(`/factures?ouvrir=${bl.facture_id}`),
    }
    const regler = {
      key: 'regler', label: 'Régler sans facture', icon: <CreditCardOutlined />,
      onClick: () => ouvrirReglement(bl),
    }
    const annulerRegl = {
      key: 'annuler-reglement', label: 'Annuler le règlement', icon: <UndoOutlined />, danger: true,
      onClick: () => annulerEncaissement(bl),
      confirm: {
        titre: `Annuler le règlement du BL #${bl.id} ?`,
        texte: 'Le BL redeviendra « à régler ». Aucune facture ni aucun stock ne sont modifiés.',
        okText: 'Oui, annuler le règlement',
      },
    }
    const modifier = nonLivre && {
      key: 'modifier', label: 'Modifier', icon: <EditOutlined />,
      onClick: () => { setDrawer(false); openEdit(bl) },
    }
    const pdfItem = {
      key: 'pdf', label: pdfLoadingId === bl.id ? 'PDF en cours…' : 'Télécharger le PDF', icon: <FilePdfOutlined />,
      onClick: () => telechargerPDF(bl), disabled: pdfLoadingId === bl.id,
    }
    const dupliquer = {
      key: 'dupliquer', label: 'Dupliquer (nouveau BL identique)', icon: <CopyOutlined />,
      onClick: () => { setDrawer(false); openDuplicate(bl) },
    }
    const supprimer = nonLivre && {
      key: 'supprimer', label: 'Supprimer', icon: <DeleteOutlined />, danger: true,
      onClick: () => handleDelete(bl),
      confirm: {
        titre: `Supprimer le BL #${bl.id} ?`,
        texte: 'Le bon de livraison sera effacé définitivement. Le stock n\'est pas concerné (BL pas encore livré).',
        okText: 'Oui, supprimer',
      },
    }

    if (bl.statut === 'brouillon') {
      return { principale: valider, suivantes: [lefItem], autres: [lefItem, modifier, pdfItem, dupliquer, supprimer] }
    }
    if (bl.statut === 'validé') {
      return { principale: lefItem, suivantes: [livrerSeul], autres: [livrerSeul, modifier, pdfItem, dupliquer, supprimer] }
    }
    if (aRegler) {
      return { principale: facturerItem, suivantes: [regler], autres: [regler, pdfItem, dupliquer] }
    }
    if (regle) {
      return { principale: facturerItem, suivantes: [annulerRegl], autres: [annulerRegl, pdfItem, dupliquer] }
    }
    // Livré et facturé
    return { principale: voirFacture, suivantes: [], autres: [pdfItem, dupliquer] }
  }

  const columns = [
    {
      title: 'N°',
      dataIndex: 'id',
      key: 'id',
      width: 90,
      render: (v) => <Text code style={{ fontSize: 14, whiteSpace: 'nowrap' }}>#{v}</Text>,
    },
    {
      title: 'Client',
      dataIndex: 'client_id',
      key: 'client_id',
      render: (id) => {
        const c = clientsById.get(id)
        return <NomCellule nom={c?.nom} />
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
      width: 190,
      render: (v, r) => (
        <Space size={4} wrap>
          <StatutPill ton={STATUT_BL[v]?.ton} taille="petit">{STATUT_BL[v]?.libelle ?? v}</StatutPill>
          {v === 'livré' && (r.facture_id
            ? <StatutPill ton="succes" taille="petit">Facturé</StatutPill>
            : r.encaisse
              ? <StatutPill ton="info" taille="petit">Réglé sans facture</StatutPill>
              : <StatutPill ton="alerte" taille="petit">À facturer</StatutPill>)}
        </Space>
      ),
    },
    {
      title: 'Articles',
      key: 'articles',
      width: 90,
      render: (_, r) => `${r.lignes.length} art.`,
    },
    {
      title: 'Total HT',
      key: 'total',
      width: 140,
      render: (_, r) => <Text strong>{totalBL(r).toFixed(2)} MAD</Text>,
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 300,
      fixed: 'right',
      render: (_, record) => {
        const a = actionsBL(record)
        return <RowActions principales={[{ ...a.principale, primary: true }]} autres={a.autres} />
      },
    },
  ]

  // Contenu de la fenêtre « Livrer et facturer »
  const blLef = lef?.bl
  const lefLignesStock = blLef ? blLef.lignes.map((l, i) => {
    const p = produitsById.get(l.produit_id)
    const manque = p && blLef.statut !== 'livré' && Number(p.stock) < l.quantite
    return { key: l.id || i, nom: p?.nom || `Produit ${l.produit_id}`, quantite: l.quantite, stock: p?.stock, manque }
  }) : []
  const lefManque = lefLignesStock.some(l => l.manque)

  const actionsSel = selected ? actionsBL(selected) : null

  return (
    <div>
      <PageEnTete
        titre="Bons de livraison"
        actions={
          <Button type="primary" size="large" icon={<PlusOutlined />} onClick={() => openAdd()}>
            Nouveau bon de livraison
          </Button>
        }
      />

      <div style={{ background: COULEURS.blanc, borderRadius: 20, padding: 20, border: `1px solid ${COULEURS.ligneDouce}` }}>
        <Space style={{ marginBottom: 16 }} wrap>
          <Input
            prefix={<SearchOutlined style={{ color: COULEURS.texteSecond }} />}
            placeholder="Rechercher par N°..."
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            style={{ width: 220 }}
            allowClear
            onClear={() => handleSearchChange('')}
          />
          <Select
            placeholder="Tous les statuts"
            allowClear
            style={{ width: 170 }}
            value={filterStatut}
            onChange={handleStatutChange}
            options={[
              { value: 'brouillon', label: 'Brouillon' },
              { value: 'validé',    label: 'Validé' },
              { value: 'livré',     label: 'Livré' },
            ]}
          />
          <Select
            placeholder="Tous les clients"
            allowClear
            style={{ width: 240 }}
            showSearch
            value={filterClient}
            onChange={handleClientChange}
            filterOption={(input, opt) => opt.label.toLowerCase().includes(input.toLowerCase())}
            options={clients.map(c => ({ value: c.id, label: c.nom }))}
          />
          {filtresActifs && (
            <Button icon={<ClearOutlined />} onClick={effacerFiltres}>Effacer les filtres</Button>
          )}
        </Space>
        <Table
          columns={columns}
          dataSource={bons}
          rowKey="id"
          loading={loading}
          scroll={{ x: 'max-content' }}
          onRow={(record) => ({
            onClick: () => ouvrirDetail(record),
            style: { cursor: 'pointer' },
          })}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: total,
            showTotal: (t) => `${t} bon(s)`,
            onChange: handlePageChange,
            showSizeChanger: false,
          }}
          locale={{ emptyText: 'Aucun bon de livraison' }}
        />
      </div>

      {/* Fenêtre « Livrer et facturer » : une seule confirmation, puis compte rendu en cas d'échec */}
      <Modal
        zIndex={1100}
        open={!!lef}
        title={
          <Space>
            <ThunderboltOutlined style={{ color: COULEURS.graphite }} />
            {lef?.rapport ? `Livrer et facturer — BL #${blLef?.id} : arrêté` : `Livrer et facturer le BL #${blLef?.id} ?`}
          </Space>
        }
        onCancel={() => { if (!lef?.enCours) setLef(null) }}
        mask={{ closable: !lef?.enCours }}
        width={560}
        destroyOnHidden
        footer={lef?.rapport ? [
          <Button key="fermer" size="large" onClick={() => setLef(null)}>Fermer</Button>,
          lef.rapport.factureId ? (
            <Button key="voir" size="large" type="primary"
              onClick={() => { const id = lef.rapport.factureId; setLef(null); setDrawer(false); navigate(`/factures?ouvrir=${id}`) }}>
              Voir la facture
            </Button>
          ) : blLef?.statut === 'livré' && (
            <Button key="reessayer" size="large" type="primary" loading={lef?.enCours} onClick={lancerLivrerFacturer}>
              Réessayer la facture
            </Button>
          ),
        ] : [
          <Button key="non" size="large" disabled={lef?.enCours} onClick={() => setLef(null)}>Non, revenir</Button>,
          <Button key="oui" size="large" type="primary" loading={lef?.enCours} onClick={lancerLivrerFacturer}>
            Oui, livrer et facturer
          </Button>,
        ]}
      >
        {blLef && !lef.rapport && (
          <div style={{ fontSize: 15 }}>
            <div style={{ background: '#f7f8fa', border: `1px solid ${COULEURS.ligneDouce}`, borderRadius: 12, padding: '10px 14px', marginBottom: 14 }}>
              <Text strong style={{ fontSize: 15 }}>{clientsById.get(blLef.client_id)?.nom || '—'}</Text>
              <Text type="secondary" style={{ fontSize: 15 }}> · Total {totalBL(blLef).toFixed(2)} MAD HT</Text>
            </div>
            <Text style={{ fontSize: 15, display: 'block', marginBottom: 8 }}>Voici ce qui va se passer :</Text>
            <ol style={{ paddingLeft: 22, margin: '0 0 12px', lineHeight: 1.7 }}>
              {blLef.statut === 'brouillon' && <li>Le BL sera validé.</li>}
              {blLef.statut !== 'livré' && (
                <li>
                  Le BL sera marqué livré et <b>ces produits sortiront du stock</b> :
                  <ul style={{ paddingLeft: 18, margin: '4px 0' }}>
                    {lefLignesStock.map(l => (
                      <li key={l.key} style={{ color: l.manque ? TONS_STATUT.danger.couleur : undefined }}>
                        {l.nom} : {l.quantite}
                        {l.stock != null && <Text type={l.manque ? 'danger' : 'secondary'}> (en stock : {l.stock})</Text>}
                      </li>
                    ))}
                  </ul>
                </li>
              )}
              <li>
                Une <b>facture</b> sera créée pour ce client
                {blLef.encaisse ? ' et enregistrée comme payée (TVA incluse).' : '. Vous arriverez ensuite sur la facture.'}
              </li>
            </ol>
            {lefManque && (
              <Alert
                type="warning"
                showIcon
                title="Le stock semble insuffisant pour au moins un produit : la livraison sera probablement refusée. Rien ne sera alors modifié."
              />
            )}
          </div>
        )}

        {blLef && lef.rapport && (
          <div style={{ fontSize: 15 }}>
            {lef.rapport.fait.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <Text strong style={{ fontSize: 15, display: 'block', marginBottom: 4 }}>Ce qui a été fait :</Text>
                {lef.rapport.fait.map((f, i) => (
                  <div key={i} style={{ color: TONS_STATUT.succes.couleur, marginBottom: 2 }}>
                    <CheckCircleOutlined style={{ marginRight: 8 }} />{f}
                  </div>
                ))}
              </div>
            )}
            <div style={{ background: TONS_STATUT.danger.fond, borderRadius: 12, padding: '10px 14px', marginBottom: 12 }}>
              <div style={{ color: TONS_STATUT.danger.couleur, fontWeight: 700 }}>
                <CloseCircleOutlined style={{ marginRight: 8 }} />{lef.rapport.echec}
              </div>
              <div style={{ color: TONS_STATUT.danger.couleur, marginTop: 4 }}>Raison : {lef.rapport.raison}</div>
            </div>
            <Text strong style={{ fontSize: 15, display: 'block', marginBottom: 4 }}>Ce qu'il reste à faire :</Text>
            <Text style={{ fontSize: 15 }}>{lef.rapport.reste}</Text>
          </div>
        )}
      </Modal>

      {/* Modal règlement sans facture */}
      <Modal
        zIndex={1100}
        title={
          <Space>
            <CreditCardOutlined style={{ color: COULEURS.texteSecond }} />
            Régler sans facture — BL #{encBL?.id}
          </Space>
        }
        open={encModal}
        onCancel={() => setEncModal(false)}
        onOk={() => encForm.submit()}
        okText="Confirmer le règlement"
        cancelText="Annuler"
        confirmLoading={encSubmitting}
        forceRender
        width={440}
      >
        <div style={{ background: '#f7f8fa', border: `1px solid ${COULEURS.ligneDouce}`, borderRadius: 12, padding: '8px 14px', marginBottom: 16 }}>
          <Text type="secondary" style={{ fontSize: 14 }}>
            Montant total : <Text strong>{encBL ? totalBL(encBL).toFixed(2) : '—'} MAD</Text>
          </Text>
          <br />
          <Text type="secondary" style={{ fontSize: 13, fontStyle: 'italic' }}>
            Aucune facture ne sera créée. Cette option est réservée aux arrangements exceptionnels.
          </Text>
        </div>
        <Form form={encForm} layout="vertical" onFinish={encaisserBL}>
          <Form.Item name="date" label="Date du règlement" rules={[{ required: true, message: 'Date requise' }]}>
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
          <Form.Item name="mode" label="Mode de paiement" rules={[{ required: true, message: 'Mode requis' }]}>
            <Select options={[
              { value: 'espèces',  label: 'Espèces' },
              { value: 'virement', label: 'Virement bancaire' },
              { value: 'chèque',   label: 'Chèque' },
              { value: 'carte',    label: 'Carte bancaire' },
            ]} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modale création / modification */}
      <Modal
        zIndex={1100}
        title={modalMode === 'edit' ? `Modifier le BL #${editingId}` : 'Nouveau bon de livraison'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText={modalMode === 'edit' ? 'Enregistrer' : 'Créer'}
        cancelText="Annuler"
        confirmLoading={formLoading}
        forceRender
        width={900}
      >
        <Form form={form} layout="vertical" onFinish={handleSave} style={{ marginTop: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
            <Form.Item name="client_id" label="Client" rules={[{ required: true, message: 'Client requis' }]}>
              <Select
                placeholder="Sélectionner un client"
                options={clients.map(c => ({ value: c.id, label: c.nom }))}
                showSearch
                filterOption={(input, opt) => opt.label.toLowerCase().includes(input.toLowerCase())}
              />
            </Form.Item>
            <Form.Item name="notes" label="Notes">
              <Input.TextArea placeholder="Remarques optionnelles..." autoSize={{ minRows: 1, maxRows: 3 }} />
            </Form.Item>
          </div>

          <Divider titlePlacement="left" style={{ fontSize: 14 }}>Lignes du bon</Divider>

          {/* En-têtes colonnes */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 72px 150px 105px 110px 32px',
            gap: 8,
            paddingBottom: 6,
            borderBottom: `1px solid ${COULEURS.ligne}`,
            marginBottom: 8,
          }}>
            {['Produit', 'Qté', 'Prix unitaire', 'Remise', 'Sous-total', ''].map((h, i) => (
              <Text key={i} type="secondary" style={{ fontSize: 13, textAlign: i >= 1 && i <= 4 ? 'right' : 'left' }}>
                {h}
              </Text>
            ))}
          </div>

          {lignes.map((ligne, idx) => {
            const sousTotal = (ligne.quantite || 0) * (ligne.prix_unitaire || 0) * (1 - (ligne.remise || 0) / 100)
            return (
              <div key={idx} style={{
                display: 'grid',
                gridTemplateColumns: '1fr 72px 150px 105px 110px 32px',
                gap: 8,
                marginBottom: 8,
                alignItems: 'center',
              }}>
                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                  <Select
                    placeholder="Sélectionner un produit..."
                    style={{ width: '100%' }}
                    value={ligne.produit_id}
                    onChange={(v) => updateLigne(idx, 'produit_id', v)}
                    options={produits.map(p => ({
                      value: p.id,
                      label: `${p.reference} — ${p.nom} (stock: ${p.stock})`,
                    }))}
                    showSearch
                    filterOption={(input, opt) => opt.label.toLowerCase().includes(input.toLowerCase())}
                  />
                </div>
                <InputNumber
                  min={1}
                  value={ligne.quantite}
                  onChange={(v) => updateLigne(idx, 'quantite', v)}
                  style={{ width: '100%' }}
                />
                <InputNumber
                  min={0}
                  precision={2}
                  value={ligne.prix_unitaire}
                  onChange={(v) => updateLigne(idx, 'prix_unitaire', v)}
                  style={{ width: '100%' }}
                  suffix="MAD"
                />
                <InputNumber
                  min={-100}
                  max={100}
                  precision={1}
                  value={ligne.remise ?? 0}
                  onChange={(v) => updateLigne(idx, 'remise', v ?? 0)}
                  style={{ width: '100%' }}
                  suffix="%"
                />
                <div style={{ textAlign: 'right' }}>
                  <Text strong style={{ fontSize: 14 }}>{sousTotal.toFixed(2)}</Text>
                  <Text type="secondary" style={{ fontSize: 12 }}> MAD</Text>
                </div>
                <Tooltip title="Retirer cette ligne">
                  <Button
                    icon={<MinusCircleOutlined />}
                    danger
                    size="small"
                    disabled={lignes.length === 1}
                    onClick={() => removeLigne(idx)}
                  />
                </Tooltip>
              </div>
            )
          })}

          <Button type="dashed" onClick={addLigne} icon={<PlusOutlined />} block style={{ marginTop: 4 }}>
            Ajouter une ligne
          </Button>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14, paddingRight: 40 }}>
            <div style={{ background: COULEURS.bleuTeinte, border: `2px solid ${COULEURS.bleuBordure}`, borderRadius: 16, padding: '10px 18px' }}>
              <Text style={{ fontSize: 15, fontWeight: 700, marginRight: 10 }}>Total :</Text>
              <Text style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 20, color: COULEURS.bleuActionFonce }}>
                {lignes.reduce((s, l) => s + (l.quantite || 0) * (l.prix_unitaire || 0) * (1 - (l.remise || 0) / 100), 0).toFixed(2)} MAD
              </Text>
            </div>
          </div>
        </Form>
      </Modal>

      {/* Drawer détail : point central, toutes les actions du BL avec libellés */}
      <Drawer
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Text style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 22, color: COULEURS.graphite }}>BL #{selected?.id}</Text>
            {selected && (
              <StatutPill ton={STATUT_BL[selected.statut]?.ton}>
                {STATUT_BL[selected.statut]?.libelle ?? selected.statut}
              </StatutPill>
            )}
            {selected?.statut === 'livré' && selected.facture_id && <StatutPill ton="succes">Facturé</StatutPill>}
          </div>
        }
        open={drawer}
        onClose={() => setDrawer(false)}
        size={720}
        styles={{ body: { padding: 0, background: '#f7f8fa' } }}
        extra={
          selected && (
            <Space wrap>
              <Button icon={<FilePdfOutlined />} loading={pdfLoadingId === selected.id}
                onClick={() => telechargerPDF(selected)}>
                PDF
              </Button>
              {selected.statut !== 'livré' && (
                <Button icon={<EditOutlined />}
                  onClick={() => { openEdit(selected); setDrawer(false) }}>
                  Modifier
                </Button>
              )}
              <Button icon={<CopyOutlined />} onClick={() => { setDrawer(false); openDuplicate(selected) }}>
                Dupliquer
              </Button>
            </Space>
          )
        }
      >
        {selected && (() => {
          const client     = clientsById.get(selected.client_id)
          const total      = totalBL(selected)
          const qtyTotale  = selected.lignes.reduce((s, l) => s + l.quantite, 0)
          const hasRemise  = selected.lignes.some(l => Number(l.remise || 0) !== 0)
          const principale = actionsSel.principale
          return (
            <>
              {/* ── Barre d'actions : l'action suivante logique est mise en avant ── */}
              <div style={{ background: COULEURS.blanc, borderBottom: `1px solid ${COULEURS.ligne}`, padding: '14px 20px', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <Text type="secondary" style={{ fontSize: 14, marginRight: 4 }}>Étape suivante :</Text>
                {/* RowActions : boutons libellés, confirmation intégrée et bouton grisé pendant
                    l'envoi (évite un double clic qui enverrait deux fois la même étape) */}
                <RowActions size="large" principales={[{ ...principale, primary: true }, ...actionsSel.suivantes]} />
                {selected.statut !== 'livré' && (
                  <div style={{ marginLeft: 'auto' }}>
                    <RowActions size="large" principales={[actionsSel.autres.find(a => a && a.key === 'supprimer')]} />
                  </div>
                )}
              </div>

              {/* ── En-tête client ── */}
              <div style={{ background: COULEURS.blanc, borderBottom: `1px solid ${COULEURS.ligneDouce}`, padding: '20px 24px 22px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px 24px' }}>
                  <div>
                    <div style={{ color: COULEURS.texteSecond, fontSize: 15, marginBottom: 4 }}>Client</div>
                    <div style={{ color: COULEURS.graphite, fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 20, lineHeight: 1.2 }}>{client?.nom || '—'}</div>
                  </div>
                  <div>
                    <div style={{ color: COULEURS.texteSecond, fontSize: 15, marginBottom: 4 }}>Date</div>
                    <div style={{ color: COULEURS.texte, fontWeight: 700, fontSize: 17 }}>
                      {new Date(selected.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
                    </div>
                  </div>
                  {client?.adresse && (
                    <div>
                      <div style={{ color: COULEURS.texteSecond, fontSize: 15, marginBottom: 4 }}>Adresse</div>
                      <div style={{ color: COULEURS.texte, fontSize: 16 }}>{client.adresse}</div>
                    </div>
                  )}
                  {client?.telephone && (
                    <div>
                      <div style={{ color: COULEURS.texteSecond, fontSize: 15, marginBottom: 4 }}>Téléphone</div>
                      <div style={{ color: COULEURS.texte, fontSize: 16 }}>{client.telephone}</div>
                    </div>
                  )}
                </div>
              </div>

              {/* ── KPI cards ── */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, padding: '16px 20px 4px' }}>
                <Card size="small" style={{ borderRadius: 16, border: `1px solid ${COULEURS.ligneDouce}` }}>
                  <div style={{ fontSize: 15, color: COULEURS.texteSecond, marginBottom: 4 }}>Total HT</div>
                  <div style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 22, color: COULEURS.graphite, lineHeight: 1.1 }}>{total.toFixed(2)}</div>
                  <div style={{ fontSize: 14, color: COULEURS.texteSecond, marginTop: 2 }}>MAD</div>
                </Card>
                <Card size="small" style={{ borderRadius: 16, border: `1px solid ${COULEURS.ligneDouce}` }}>
                  <div style={{ fontSize: 15, color: COULEURS.texteSecond, marginBottom: 4 }}>Articles</div>
                  <div style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 22, color: COULEURS.graphite, lineHeight: 1.1 }}>{selected.lignes.length}</div>
                  <div style={{ fontSize: 14, color: COULEURS.texteSecond, marginTop: 2 }}>ligne{selected.lignes.length !== 1 ? 's' : ''}</div>
                </Card>
                <Card size="small" style={{ borderRadius: 16, border: `1px solid ${COULEURS.ligneDouce}` }}>
                  <div style={{ fontSize: 15, color: COULEURS.texteSecond, marginBottom: 4 }}>Qté totale</div>
                  <div style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 22, color: COULEURS.graphite, lineHeight: 1.1 }}>{qtyTotale}</div>
                  <div style={{ fontSize: 14, color: COULEURS.texteSecond, marginTop: 2 }}>unités</div>
                </Card>
              </div>

              {/* ── Notes ── */}
              {selected.notes && (
                <div style={{ margin: '10px 20px 0', padding: '12px 16px', background: TONS_STATUT.alerte.fond, borderRadius: 12 }}>
                  <div style={{ fontSize: 15, color: TONS_STATUT.alerte.couleur, fontWeight: 700, marginBottom: 3 }}>Note</div>
                  <Text style={{ color: COULEURS.texte, fontSize: 16 }}>{selected.notes}</Text>
                </div>
              )}

              {/* ── Règlement direct (sans facture) ── */}
              {selected.statut === 'livré' && !selected.facture_id && selected.encaisse && (
                <div style={{ margin: '12px 20px 0' }}>
                  <div style={{ background: TONS_STATUT.succes.fond, borderRadius: 12, padding: '12px 16px' }}>
                    <Text style={{ color: TONS_STATUT.succes.couleur, fontWeight: 700, fontSize: 16 }}>
                      <CheckCircleOutlined style={{ marginRight: 6 }} />
                      Réglé directement — {total.toFixed(2)} MAD
                    </Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 14 }}>
                      {selected.date_encaissement ? new Date(selected.date_encaissement).toLocaleDateString('fr-FR') : '—'} ·{' '}
                      {MODES_LABEL[selected.mode_encaissement] || selected.mode_encaissement}
                    </Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 13 }}>
                      La facture sera émise « TVA incluse » : le montant réglé est considéré TTC.
                    </Text>
                  </div>
                </div>
              )}
              {selected.statut === 'livré' && !selected.facture_id && !selected.encaisse && (
                <div style={{ margin: '12px 20px 0' }}>
                  <Text type="secondary" style={{ fontSize: 13 }}>
                    « Régler sans facture » est réservé aux arrangements exceptionnels : aucune facture n'est créée.
                  </Text>
                </div>
              )}

              {/* ── Articles ── */}
              <div style={{ padding: '16px 20px 0' }}>
                <Text style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 19, color: COULEURS.graphite, display: 'block', marginBottom: 10 }}>
                  Détail des articles
                </Text>

                {selected.lignes.length === 0 ? (
                  <Empty description="Aucune ligne" />
                ) : (
                  <div style={{ border: `1px solid ${COULEURS.ligneDouce}`, borderRadius: 12, overflow: 'hidden', background: COULEURS.blanc }}>
                    {/* Colonnes header */}
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 56px 120px 72px 110px',
                      gap: 8,
                      padding: '8px 14px',
                      background: '#f7f8fa',
                      borderBottom: `1px solid ${COULEURS.ligneDouce}`,
                    }}>
                      {['Produit', 'Qté', 'Prix unit.', 'Remise', 'Sous-total'].map((h, i) => (
                        <Text key={i} type="secondary" style={{ fontSize: 13, textAlign: i >= 1 ? 'right' : 'left' }}>{h}</Text>
                      ))}
                    </div>

                    {selected.lignes.map((l, i) => {
                      const p       = produitsById.get(l.produit_id)
                      const remise  = Number(l.remise || 0)
                      const sousTotal = l.quantite * Number(l.prix_unitaire) * (1 - remise / 100)
                      return (
                        <div key={l.id || i} style={{
                          display: 'grid',
                          gridTemplateColumns: '1fr 56px 120px 72px 110px',
                          gap: 8,
                          padding: '11px 14px',
                          background: COULEURS.blanc,
                          borderBottom: i < selected.lignes.length - 1 ? `1px solid ${COULEURS.ligneDouce}` : 'none',
                          alignItems: 'center',
                        }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: 15, color: COULEURS.texte, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {p?.nom || '—'}
                            </div>
                            {p?.reference && (
                              <div style={{ fontSize: 13, color: COULEURS.texteSecond, marginTop: 1 }}>{p.reference}</div>
                            )}
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <Tag color="blue" style={{ margin: 0, fontWeight: 700, fontSize: 13 }}>{l.quantite}</Tag>
                          </div>
                          <Text style={{ fontSize: 14, textAlign: 'right', display: 'block', color: COULEURS.texteSecond }}>
                            {Number(l.prix_unitaire).toFixed(2)} MAD
                          </Text>
                          <div style={{ textAlign: 'right' }}>
                            {remise !== 0
                              ? <Tag color={remise > 0 ? 'orange' : 'blue'} style={{ margin: 0, fontSize: 12 }}>
                                  {remise > 0 ? `−${remise}%` : `+${Math.abs(remise)}%`}
                                </Tag>
                              : <Text type="secondary" style={{ fontSize: 14 }}>—</Text>
                            }
                          </div>
                          <Text strong style={{ fontSize: 14, textAlign: 'right', display: 'block', color: COULEURS.texte }}>
                            {sousTotal.toFixed(2)} MAD
                          </Text>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* ── Total : encart bleu (style « Reste à payer ») ── */}
              <div style={{ margin: '16px 20px 24px', background: COULEURS.bleuTeinte, border: `2px solid ${COULEURS.bleuBordure}`, borderRadius: 16, padding: '18px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 17, color: COULEURS.texte }}>Total hors taxes</div>
                  <div style={{ color: COULEURS.texteSecond, fontSize: 15, marginTop: 2 }}>{qtyTotale} unité{qtyTotale !== 1 ? 's' : ''} · {selected.lignes.length} ligne{selected.lignes.length !== 1 ? 's' : ''}{hasRemise ? ' · avec remises' : ''}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontFamily: POLICE_TITRE, color: COULEURS.bleuActionFonce, fontWeight: 600, fontSize: 30, lineHeight: 1.1, whiteSpace: 'nowrap' }}>{total.toFixed(2)} MAD</div>
                </div>
              </div>
            </>
          )
        })()}
      </Drawer>
    </div>
  )
}
