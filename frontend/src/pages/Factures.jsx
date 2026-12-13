import {
  Table, Button, Typography, Space, Popconfirm,
  message, Drawer, Divider, Badge, Empty, Input, Tabs, Tag, Alert,
  Form, Modal, DatePicker, Select, List, Switch,
} from 'antd'
import {
  CheckCircleOutlined, CloseCircleOutlined, SearchOutlined, FileTextOutlined,
  WarningOutlined, ClockCircleOutlined, FilePdfOutlined, EditOutlined,
  BellOutlined, DeleteOutlined, PlusOutlined, FileProtectOutlined, EuroOutlined,
  CreditCardOutlined, RollbackOutlined, ClearOutlined, CarOutlined,
} from '@ant-design/icons'
import RelancePDF from '../components/pdf/RelancePDF'
import AvoirPDF from '../components/pdf/AvoirPDF'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import { pdf } from '@react-pdf/renderer'
import api from '../api/axios'
import { useImpayes } from '../context/ImpayesContext'
import { useSettings } from '../context/SettingsContext'
import FacturePDF from '../components/pdf/FacturePDF'
import FactureHulioPDF from '../components/pdf/FactureHulioPDF'
import FactureHulioSimplePDF from '../components/pdf/FactureHulioSimplePDF'
import RowActions from '../components/RowActions'
import PageEnTete from '../components/PageEnTete'
import PaiementModal from '../components/PaiementModal'
import AvoirModal from '../components/AvoirModal'
import useActionUrl from '../hooks/useActionUrl'
import usePersistentState from '../hooks/usePersistentState'

const isHulio = (f) => f?.type_facture === 'hulio'

// Chaque facture porte son taux de TVA (figé à la création, ou propre taux Hulio) renvoyé par l'API :
// on l'injecte dans les PDF à la place de la TVA des Paramètres, qui ne vaut que pour les nouvelles factures
const entreprisePour = (facture, settings) =>
  ({ ...settings, tva: facture?.taux_tva ?? (isHulio(facture) ? 0 : settings?.tva) })

// Arrondi au centime, identique au serveur (utils/calculs.py : arrondi)
const arrondi = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100

const { Title, Text } = Typography

const PAGE_SIZE   = 50
const ONGLETS     = ['toutes', 'impayes', 'retard']
const statutColor = { émise: 'processing', payée: 'success', annulée: 'error' }
const statutLabel = { émise: 'Émise', payée: 'Payée', annulée: 'Annulée' }

const niveauConfig = {
  normal:    { color: '#e2e8f0', text: '#64748b' },
  attention: { color: '#fef9c3', text: '#b45309' },
  retard:    { color: '#fed7aa', text: '#c2410c' },
  critique:  { color: '#fee2e2', text: '#dc2626' },
}

function RetardTag({ jours, niveau }) {
  if (jours <= 0) return <Text type="secondary" style={{ fontSize: 14 }}>{Math.abs(jours)}j restants</Text>
  const cfg = niveauConfig[niveau] || niveauConfig.normal
  return (
    <Tag style={{ background: cfg.color, color: cfg.text, border: 'none', fontWeight: 600, fontSize: 14 }}>
      {jours}j de retard
    </Tag>
  )
}

// Textes de confirmation en français simple (conséquence expliquée)
const confirmMarquerPayee = (f) => ({
  titre: `Marquer la facture ${f.numero} comme payée ?`,
  texte: "Elle sortira des impayés sans qu'aucun paiement soit enregistré. "
    + 'Pour noter un règlement reçu (date, mode, montant), utilisez plutôt « Encaisser ».',
  okText: 'Oui, marquer payée',
})
const confirmAnnuler = (f) => ({
  titre: `Annuler la facture ${f.numero} ?`,
  texte: (isHulio(f)
    ? ''
    : 'Le stock des produits livrés sera remis à jour et le bon de livraison repassera au statut « Validé ». ')
    + 'La facture restera visible avec la mention « Annulée ». '
    + "Ce n'est pas possible si des paiements sont enregistrés : supprimez-les d'abord.",
  okText: 'Oui, annuler la facture',
})
const confirmSupprimer = (f) => ({
  titre: `Supprimer définitivement la facture ${f.numero} ?`,
  texte: 'Elle disparaîtra de la liste. Cette action ne peut pas être défaite.',
  okText: 'Oui, supprimer',
})
const confirmReouvrir = (f) => ({
  titre: `Remettre la facture ${f.numero} à payer ?`,
  texte: 'Elle ne sera plus considérée comme payée et reviendra dans les impayés.',
  okText: 'Oui, remettre à payer',
})

export default function Factures() {
  const navigate = useNavigate()
  const [page, setPage] = useState(1)

  // Choix mémorisés pour la page (onglet + filtres) ; la recherche texte ne l'est pas
  const [ongletStocke, setOnglet]       = usePersistentState('factures:onglet', 'toutes')
  const [filterStatut, setFilterStatut] = usePersistentState('factures:statut', null)
  const [filterClient, setFilterClient] = usePersistentState('factures:client', null)
  const onglet = ONGLETS.includes(ongletStocke) ? ongletStocke : 'toutes'

  const [search, setSearch]   = useState('')  // texte saisi
  const [searchQ, setSearchQ] = useState('')  // texte envoyé au serveur (après 400 ms)
  const [version, setVersion] = useState(0)   // +1 → rechargement de la liste et des impayés
  const recharger = () => setVersion(v => v + 1)

  const [clients, setClients]   = useState([])
  const [produits, setProduits] = useState([])
  const [impayes, setImpayes]   = useState([])

  const { refresh: refreshImpayes } = useImpayes()
  const { settings } = useSettings()

  const [drawer, setDrawer]         = useState(false)
  const [selected, setSelected]     = useState(null)
  const [selectedBL, setSelectedBL] = useState(null)
  const [blLoading, setBlLoading]   = useState(false)
  const detailIdRef = useRef(null) // facture affichée dans le tiroir (évite les réponses périmées)

  const [editModal, setEditModal]     = useState(false)
  const [editingFact, setEditingFact] = useState(null)
  const [editLoading, setEditLoading] = useState(false)
  const [editForm] = Form.useForm()

  const [relances, setRelances]           = useState([])
  const [relLoading, setRelLoading]       = useState(false)
  const [relModal, setRelModal]           = useState(false)
  const [relModalFact, setRelModalFact]   = useState(null)
  const [relSubmitting, setRelSubmitting] = useState(false)
  const [relForm] = Form.useForm()

  const [avoirs, setAvoirs]             = useState([])
  const [avoirLoading, setAvoirLoading] = useState(false)
  const [paiements, setPaiements]       = useState([])
  const [paiLoading, setPaiLoading]     = useState(false)

  // Fenêtres partagées : paiement et avoir ({ open, facture })
  const [paiFenetre, setPaiFenetre]     = useState({ open: false, facture: null })
  const [avoirFenetre, setAvoirFenetre] = useState({ open: false, facture: null })

  const [pdfLoadingIds, setPdfLoadingIds] = useState(new Set())
  const searchTimer = useRef(null)

  // ── Chargements ────────────────────────────────────────────────────────────
  // Clients et produits chargés une seule fois
  useEffect(() => {
    api.get('/clients').then(r => setClients(r.data)).catch(() => {})
    api.get('/produits').then(r => setProduits(r.data)).catch(() => {})
  }, [])

  // Impayés (bandeau, onglets, couleurs des lignes)
  useEffect(() => {
    let annule = false
    api.get('/factures/impayes')
      .then(r => { if (!annule) setImpayes(r.data) })
      .catch(() => { if (!annule) setImpayes([]) })
    return () => { annule = true }
  }, [version])

  // Liste paginée : rechargée quand la page, un filtre, l'onglet ou la version changent.
  // Seule la réponse correspondant à la demande courante est retenue.
  const cleListe = JSON.stringify([page, filterStatut, filterClient, searchQ, onglet, version])
  const [resultat, setResultat] = useState({ cle: null, items: [], total: 0 })
  useEffect(() => {
    let annule = false
    const params = { skip: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE }
    // Le filtre onglet se traduit en filtre statut si pas de filtre manuel
    const effectifStatut = filterStatut ?? (onglet === 'impayes' ? 'émise' : null)
    if (effectifStatut) params.statut    = effectifStatut
    if (filterClient)   params.client_id = filterClient
    if (searchQ)        params.q         = searchQ
    api.get('/factures', { params })
      .then(r => { if (!annule) setResultat({ cle: cleListe, items: r.data.items, total: r.data.total }) })
      .catch(() => { if (!annule) setResultat({ cle: cleListe, items: [], total: 0 }) })
    return () => { annule = true }
  }, [cleListe]) // eslint-disable-line react-hooks/exhaustive-deps -- cleListe résume toutes les dépendances
  const loading  = resultat.cle !== cleListe
  const factures = resultat.items
  const total    = resultat.total

  // ── Filtres ────────────────────────────────────────────────────────────────
  const handleOngletChange = (tab) => {
    // "retard" : filtre côté client sur les impayés ; "impayes" : statut=émise côté serveur
    setOnglet(tab)
    setPage(1)
  }

  const handleStatutChange = (val) => {
    setFilterStatut(val ?? null)
    setPage(1)
  }

  const handleClientChange = (val) => {
    setFilterClient(val ?? null)
    setPage(1)
  }

  const handleSearchChange = (val) => {
    setSearch(val)
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => {
      setPage(1)
      setSearchQ(val)
    }, 400)
  }

  const effacerFiltres = () => {
    clearTimeout(searchTimer.current)
    setSearch('')
    setSearchQ('')
    setFilterStatut(null)
    setFilterClient(null)
    setPage(1)
  }
  const filtresActifs = !!(search || filterStatut || filterClient)

  // Pour l'onglet "retard", filtre côté client sur les impayés (volume borné : que les "émise")
  const displayedFactures = onglet === 'retard'
    ? factures.filter(f => {
        const imp = impayes.find(i => i.id === f.id)
        return imp && (imp.niveau === 'retard' || imp.niveau === 'critique')
      })
    : factures

  // ── Détail (tiroir) ────────────────────────────────────────────────────────
  const openDrawer = async (facture) => {
    detailIdRef.current = facture.id
    setSelected(facture)
    setSelectedBL(null)
    setRelances([])
    setAvoirs([])
    setPaiements([])
    setDrawer(true)
    setBlLoading(true)
    setRelLoading(true)
    setAvoirLoading(true)
    setPaiLoading(true)
    try {
      const [blRes, relRes, avoirRes, paiRes] = await Promise.all([
        isHulio(facture) ? Promise.resolve({ data: null }) : api.get(`/bons-livraison/${facture.bon_livraison_id}`),
        api.get(`/factures/${facture.id}/relances`),
        api.get(`/factures/${facture.id}/avoirs`),
        api.get(`/factures/${facture.id}/paiements`),
      ])
      if (detailIdRef.current !== facture.id) return
      setSelectedBL(blRes.data)
      setRelances(relRes.data)
      setAvoirs(avoirRes.data)
      setPaiements(paiRes.data)
    } catch {
      if (detailIdRef.current === facture.id) setSelectedBL(null)
    } finally {
      if (detailIdRef.current === facture.id) {
        setBlLoading(false)
        setRelLoading(false)
        setAvoirLoading(false)
        setPaiLoading(false)
      }
    }
  }

  const fermerDrawer = () => {
    detailIdRef.current = null
    setDrawer(false)
  }

  // Après une action sur une facture : liste, impayés, badge global, et tiroir s'il l'affiche
  const apresChangement = async (factureId) => {
    recharger()
    refreshImpayes()
    if (factureId == null || detailIdRef.current !== factureId) return
    try {
      const [f, av, pa, rel] = await Promise.all([
        api.get(`/factures/${factureId}`),
        api.get(`/factures/${factureId}/avoirs`),
        api.get(`/factures/${factureId}/paiements`),
        api.get(`/factures/${factureId}/relances`),
      ])
      if (detailIdRef.current !== factureId) return
      setSelected(f.data)
      setAvoirs(av.data)
      setPaiements(pa.data)
      setRelances(rel.data)
    } catch {
      /* le tiroir garde l'affichage précédent */
    }
  }

  // Ouverture directe : ?ouvrir=<id>, ?onglet=impayes, ancien state openFactureId (Suivi Hulio)
  useActionUrl({
    pret: true,
    onParams: (params) => {
      if (ONGLETS.includes(params.onglet)) {
        // On montre l'onglet demandé tel quel : les filtres mémorisés ne doivent pas le masquer
        clearTimeout(searchTimer.current)
        setSearch('')
        setSearchQ('')
        setFilterStatut(null)
        setFilterClient(null)
        setOnglet(params.onglet)
        setPage(1)
      }
    },
    onOuvrir: (id) => {
      api.get(`/factures/${id}`).then(r => openDrawer(r.data)).catch(() => message.error('Facture introuvable'))
    },
  })

  // ── Relances ───────────────────────────────────────────────────────────────
  const openRelanceModal = (facture) => {
    setRelModalFact(facture)
    relForm.setFieldsValue({ date: dayjs(), notes: '' })
    setRelModal(true)
  }

  const submitRelance = async (values) => {
    const factId = relModalFact?.id
    if (!factId) return
    setRelSubmitting(true)
    try {
      await api.post(`/factures/${factId}/relances`, {
        date:  values.date.format('YYYY-MM-DD'),
        notes: values.notes || null,
      })
      message.success(`Relance enregistrée pour la facture ${relModalFact.numero}`)
      setRelModal(false)
      relForm.resetFields()
      if (detailIdRef.current === factId) {
        const r = await api.get(`/factures/${factId}/relances`)
        if (detailIdRef.current === factId) setRelances(r.data)
      }
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setRelSubmitting(false)
    }
  }

  const deleteRelance = async (relanceId) => {
    try {
      await api.delete(`/relances/${relanceId}`)
      setRelances(prev => prev.filter(r => r.id !== relanceId))
      message.success('Relance supprimée')
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const downloadRelancePDF = async (relance, numRelance) => {
    try {
      const blob = await pdf(
        <RelancePDF
          facture={selected}
          client={clients.find(c => c.id === selected.client_id)}
          relance={relance}
          numRelance={numRelance}
          montantDu={montantsSelected().solde}
          entreprise={entreprisePour(selected, settings)}
        />
      ).toBlob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `Relance-${selected.numero}-${relance.date}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      message.error('Erreur lors de la génération de la lettre')
    }
  }

  // Montants de la facture ouverte. Tout le suivi (avoirs, paiements, solde) est en TTC :
  // montant dû = TTC facture − Σ avoirs TTC ; solde = montant dû − paiements.
  // Σ des montant_ttc renvoyés par l'API pour chaque avoir (déjà arrondis, montant saisi exact
  // pour un avoir saisi en TTC), avec les mêmes arrondis que le serveur : aucun recalcul HT → TTC.
  const montantsSelected = () => {
    const ttc       = selected?.montant_ttc || 0
    const avoirsHT  = arrondi(avoirs.reduce((s, a) => s + Number(a.montant_ht || 0), 0))
    const avoirsTTC = arrondi(avoirs.reduce((s, a) => s + Number(a.montant_ttc || 0), 0))
    const net       = Math.max(0, arrondi(ttc - avoirsTTC))
    const paye      = arrondi(paiements.reduce((s, p) => s + Number(p.montant), 0))
    return { ttc, avoirsHT, avoirsTTC, net, paye, solde: Math.max(0, arrondi(net - paye)) }
  }

  // ── Paiements et avoirs (fenêtres partagées) ───────────────────────────────
  // Depuis la liste : le solde est recalculé par la fenêtre ; depuis le tiroir : solde déjà connu
  const ouvrirPaiement = (facture, solde) => {
    setPaiFenetre({
      open: true,
      facture: { id: facture.id, numero: facture.numero, montant_ttc: facture.montant_ttc, solde },
    })
  }
  const ouvrirAvoir = (facture) => setAvoirFenetre({ open: true, facture: { id: facture.id, numero: facture.numero } })

  const deleteAvoir = async (avoirId) => {
    try {
      await api.delete(`/avoirs/${avoirId}`)
      message.success('Avoir supprimé — le montant est de nouveau dû')
      await apresChangement(selected?.id)
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const deletePaiement = async (paiementId) => {
    try {
      await api.delete(`/paiements/${paiementId}`)
      message.success('Paiement supprimé — le reste à payer a été mis à jour')
      await apresChangement(selected?.id)
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const downloadAvoirPDF = async (avoir) => {
    try {
      const blob = await pdf(
        <AvoirPDF
          avoir={avoir}
          facture={selected}
          client={clients.find(c => c.id === selected.client_id)}
          entreprise={entreprisePour(selected, settings)}
        />
      ).toBlob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${avoir.numero}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      message.error('Erreur lors de la génération du PDF')
    }
  }

  // ── Modification, statuts, suppression ─────────────────────────────────────
  const openEdit = (facture) => {
    setEditingFact(facture)
    editForm.setFieldsValue({
      date_emission: facture.date_emission ? dayjs(facture.date_emission) : null,
      date_echeance: facture.date_echeance ? dayjs(facture.date_echeance) : null,
      notes: facture.notes || '',
      tva_incluse: facture.tva_incluse ?? false,
    })
    setEditModal(true)
  }

  const handleEdit = async (values) => {
    setEditLoading(true)
    try {
      await api.put(`/factures/${editingFact.id}`, {
        date_emission: values.date_emission ? values.date_emission.format('YYYY-MM-DD') : null,
        date_echeance: values.date_echeance ? values.date_echeance.format('YYYY-MM-DD') : null,
        notes: values.notes || null,
        tva_incluse: values.tva_incluse ?? false,
      })
      message.success(`Facture ${editingFact.numero} modifiée`)
      setEditModal(false)
      await apresChangement(editingFact.id)
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setEditLoading(false)
    }
  }

  const marquerPayee = async (facture) => {
    try {
      await api.put(`/factures/${facture.id}/statut`, { statut: 'payée' })
      message.success(`Facture ${facture.numero} enregistrée comme payée`)
      await apresChangement(facture.id)
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const annuler = async (facture) => {
    try {
      await api.put(`/factures/${facture.id}/statut`, { statut: 'annulée' })
      message.success(isHulio(facture)
        ? `Facture ${facture.numero} annulée`
        : `Facture ${facture.numero} annulée — le stock des produits a été remis à jour`)
      await apresChangement(facture.id)
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const reouvrir = async (facture) => {
    try {
      await api.put(`/factures/${facture.id}/statut`, { statut: 'émise' })
      message.success(`Facture ${facture.numero} remise à payer`)
      await apresChangement(facture.id)
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const deleteFacture = async (facture) => {
    try {
      await api.delete(`/factures/${facture.id}`)
      message.success(`Facture ${facture.numero} supprimée définitivement`)
      if (detailIdRef.current === facture.id) fermerDrawer()
      recharger()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  // simple : facture officine simplifiée (factures Hulio uniquement)
  const downloadFacturePDF = async (record, simple = false) => {
    const loadingKey = simple ? `simple-${record.id}` : record.id
    setPdfLoadingIds(prev => new Set([...prev, loadingKey]))
    try {
      let doc
      if (isHulio(record)) {
        doc = simple
          ? <FactureHulioSimplePDF facture={record} entreprise={settings} />
          : <FactureHulioPDF facture={record} entreprise={settings} />
      } else {
        const r = await api.get(`/bons-livraison/${record.bon_livraison_id}`)
        doc = (
          <FacturePDF
            facture={record}
            client={clients.find(c => c.id === record.client_id)}
            bl={r.data}
            produits={produits}
            entreprise={settings}
          />
        )
      }
      const blob = await pdf(doc).toBlob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${record.numero}${simple ? '-simple' : ''}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      message.error('Erreur lors de la génération du PDF')
    } finally {
      setPdfLoadingIds(prev => { const s = new Set(prev); s.delete(loadingKey); return s })
    }
  }

  const totalBL = (bl) =>
    bl?.lignes?.reduce((s, l) => s + l.quantite * Number(l.prix_unitaire) * (1 - Number(l.remise || 0) / 100), 0) || 0

  const nbRetard    = impayes.filter(i => i.niveau === 'retard' || i.niveau === 'critique').length
  const nbImpayes   = impayes.length
  const totalImpaye = impayes.reduce((s, i) => s + (i.solde || 0), 0)  // reste dû TTC

  const rowClassName = (record) => {
    const imp = impayes.find(i => i.id === record.id)
    if (!imp) return ''
    if (imp.niveau === 'critique')  return 'row-critique'
    if (imp.niveau === 'retard')    return 'row-retard'
    if (imp.niveau === 'attention') return 'row-attention'
    return ''
  }

  // ── Actions d'une ligne : 2 visibles max, le reste dans « Plus ⋯ » ──────────
  const actionsLigne = (record) => {
    const pdfEnCours = pdfLoadingIds.has(record.id)
    const itemPdf = {
      key: 'pdf', label: pdfEnCours ? 'PDF…' : 'PDF', icon: <FilePdfOutlined />,
      disabled: pdfEnCours, onClick: () => downloadFacturePDF(record),
    }
    const itemPdfSimple = isHulio(record) && {
      key: 'pdf-simple', label: 'PDF simplifié (officine)', icon: <FileTextOutlined />,
      onClick: () => downloadFacturePDF(record, true),
    }
    const itemAvoir = record.statut !== 'annulée' && {
      key: 'avoir', label: 'Créer un avoir', icon: <FileProtectOutlined />, onClick: () => ouvrirAvoir(record),
    }

    if (record.statut === 'émise') {
      return {
        principales: [
          { key: 'encaisser', label: 'Encaisser', icon: <CreditCardOutlined />, primary: true, onClick: () => ouvrirPaiement(record) },
          itemPdf,
        ],
        autres: [
          { key: 'relance', label: 'Enregistrer une relance', icon: <BellOutlined />, onClick: () => openRelanceModal(record) },
          itemAvoir,
          { key: 'modifier', label: 'Modifier (dates, notes)', icon: <EditOutlined />, onClick: () => openEdit(record) },
          { key: 'payee', label: 'Marquer payée', icon: <CheckCircleOutlined />, confirm: confirmMarquerPayee(record), onClick: () => marquerPayee(record) },
          itemPdfSimple,
          { key: 'annuler', label: 'Annuler la facture', icon: <CloseCircleOutlined />, danger: true, confirm: confirmAnnuler(record), onClick: () => annuler(record) },
        ],
      }
    }
    if (record.statut === 'annulée') {
      return {
        principales: [itemPdf],
        autres: [
          itemPdfSimple,
          { key: 'supprimer', label: 'Supprimer définitivement', icon: <DeleteOutlined />, danger: true, confirm: confirmSupprimer(record), onClick: () => deleteFacture(record) },
        ],
      }
    }
    // payée
    return { principales: [itemPdf], autres: [itemAvoir, itemPdfSimple] }
  }

  const columns = [
    {
      title: 'Numéro',
      dataIndex: 'numero',
      key: 'numero',
      width: 160,
      render: (v, r) => (
        <Space size={4}>
          <Text code style={{ fontWeight: 600 }}>{v}</Text>
          {isHulio(r) && <Tag color="magenta" style={{ margin: 0 }}>Hulio</Tag>}
        </Space>
      ),
    },
    {
      title: 'Client',
      dataIndex: 'client_id',
      key: 'client',
      render: (id) => {
        const c = clients.find(c => c.id === id)
        return <Text strong>{c?.nom || '—'}</Text>
      },
    },
    {
      title: 'Date émission',
      dataIndex: 'date_emission',
      key: 'date',
      width: 130,
      render: (v) => new Date(v).toLocaleDateString('fr-FR'),
    },
    {
      title: 'Échéance',
      dataIndex: 'date_echeance',
      key: 'echeance',
      width: 120,
      render: (v) => v ? new Date(v).toLocaleDateString('fr-FR') : <Text type="secondary">—</Text>,
    },
    {
      title: 'Retard',
      key: 'retard',
      width: 140,
      render: (_, record) => {
        if (record.statut !== 'émise') return <Text type="secondary">—</Text>
        const imp = impayes.find(i => i.id === record.id)
        if (!imp) return null
        return <RetardTag jours={imp.jours_retard} niveau={imp.niveau} />
      },
    },
    {
      title: 'Montant TTC',
      key: 'montant',
      width: 150,
      render: (_, r) => (
        <div style={{ lineHeight: 1.25 }}>
          <Text strong>{(r.montant_ttc || 0).toFixed(2)} MAD</Text>
          <div><Text type="secondary" style={{ fontSize: 13 }}>HT {(r.montant_ht || 0).toFixed(2)}</Text></div>
        </div>
      ),
    },
    {
      title: 'Statut',
      dataIndex: 'statut',
      key: 'statut',
      width: 100,
      render: (v) => <Badge status={statutColor[v]} text={statutLabel[v]} />,
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 250,
      render: (_, record) => <RowActions {...actionsLigne(record)} />,
    },
  ]

  const tabItems = [
    { key: 'toutes',  label: `Toutes` },
    { key: 'impayes', label: <span><ClockCircleOutlined style={{ marginRight: 4 }} />Impayées ({nbImpayes})</span> },
    {
      key: 'retard',
      label: (
        <span style={{ color: nbRetard > 0 ? '#dc2626' : undefined }}>
          <WarningOutlined style={{ marginRight: 4 }} />En retard ({nbRetard})
        </span>
      ),
    },
  ]

  // ── Barre d'actions du tiroir (point central de la facture) ─────────────────
  const detailCharge = !paiLoading && !avoirLoading
  const barreActions = () => {
    if (!selected) return null
    const { solde } = montantsSelected()
    const resteDu   = selected.statut === 'émise' && detailCharge && solde > 0.01
    const avoirPossible = selected.statut !== 'annulée' && detailCharge && solde > 0.01
    const pdfPret = selectedBL || isHulio(selected)

    return (
      <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, marginBottom: 16 }}>
        {selected.statut === 'émise' && detailCharge && (
          <div style={{ marginBottom: 12 }}>
            <Text style={{ fontSize: 16 }}>
              Reste à payer :{' '}
              <Text strong style={{ fontSize: 18, color: solde > 0.01 ? '#dc2626' : '#10b981' }}>
                {solde.toFixed(2)} MAD TTC
              </Text>
            </Text>
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {resteDu && (
            <Button type="primary" size="large" icon={<CreditCardOutlined />}
              onClick={() => ouvrirPaiement(selected, solde)}>
              Encaisser
            </Button>
          )}
          {selected.statut === 'émise' && (
            <Button icon={<BellOutlined />} onClick={() => openRelanceModal(selected)}>
              Relance
            </Button>
          )}
          {avoirPossible && (
            <Button icon={<FileProtectOutlined />} onClick={() => ouvrirAvoir(selected)}>
              Créer un avoir
            </Button>
          )}
          <Button
            type={selected.statut === 'émise' ? 'default' : 'primary'}
            icon={<FilePdfOutlined />}
            disabled={!pdfPret}
            loading={pdfLoadingIds.has(selected.id)}
            onClick={() => downloadFacturePDF(selected)}
          >
            Télécharger le PDF
          </Button>
          {isHulio(selected) && (
            <Button icon={<FileTextOutlined />} loading={pdfLoadingIds.has(`simple-${selected.id}`)}
              onClick={() => downloadFacturePDF(selected, true)}>
              PDF simplifié (officine)
            </Button>
          )}
          {selected.statut === 'émise' && (
            <Button icon={<EditOutlined />} onClick={() => openEdit(selected)}>
              Modifier
            </Button>
          )}
          {selected.statut === 'émise' && (
            <RowActions principales={[{
              key: 'payee', label: 'Marquer payée', icon: <CheckCircleOutlined />,
              confirm: confirmMarquerPayee(selected), onClick: () => marquerPayee(selected),
            }]} />
          )}
          {selected.statut === 'payée' && (
            <RowActions principales={[{
              key: 'reouvrir', label: 'Remettre à payer', icon: <RollbackOutlined />,
              disabled: paiements.length > 0,
              confirm: confirmReouvrir(selected), onClick: () => reouvrir(selected),
            }]} />
          )}
          {selected.statut === 'émise' && (
            <RowActions principales={[{
              key: 'annuler', label: 'Annuler la facture', icon: <CloseCircleOutlined />, danger: true,
              confirm: confirmAnnuler(selected), onClick: () => annuler(selected),
            }]} />
          )}
          {selected.statut === 'annulée' && (
            <RowActions principales={[{
              key: 'supprimer', label: 'Supprimer définitivement', icon: <DeleteOutlined />, danger: true,
              confirm: confirmSupprimer(selected), onClick: () => deleteFacture(selected),
            }]} />
          )}
        </div>
        {selected.statut === 'payée' && paiements.length > 0 && (
          <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 14 }}>
            Pour remettre cette facture à payer, supprimez d'abord les paiements enregistrés (plus bas).
          </Text>
        )}
      </div>
    )
  }

  return (
    <div>
      <PageEnTete
        titre="Factures"
        sousTitre="Cliquez sur une facture pour tout voir et agir : encaisser, relancer, créer un avoir…"
        actions={
          <Button icon={<CarOutlined />} onClick={() => navigate('/bons-livraison')}>
            Facturer un bon de livraison
          </Button>
        }
      />

      {nbRetard > 0 && (
        <Alert
          type="error"
          showIcon
          icon={<WarningOutlined />}
          title={
            <span>
              <strong>{nbRetard} facture{nbRetard > 1 ? 's' : ''} en retard</strong>
              {' — '}montant total impayé en retard :{' '}
              <strong>{totalImpaye.toFixed(2)} MAD TTC</strong>
            </span>
          }
          action={onglet !== 'retard' && (
            <Button size="small" danger onClick={() => handleOngletChange('retard')}>Voir</Button>
          )}
          style={{ marginBottom: 16, borderRadius: 8 }}
        />
      )}

      <style>{`
        .row-critique td { background: #fff1f2 !important; }
        .row-retard   td { background: #fff7ed !important; }
        .row-attention td { background: #fefce8 !important; }
        .ligne-cliquable { cursor: pointer; }
      `}</style>

      <div style={{ background: '#fff', borderRadius: 10, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
        <Tabs items={tabItems} activeKey={onglet} onChange={handleOngletChange} style={{ marginBottom: 12 }} />
        <Space style={{ marginBottom: 16 }} wrap>
          <Input
            prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
            placeholder="Rechercher par numéro..."
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            style={{ width: 240 }}
            allowClear
            onClear={() => handleSearchChange('')}
          />
          <Select
            placeholder="Tous les statuts"
            allowClear
            style={{ width: 160 }}
            value={filterStatut}
            onChange={handleStatutChange}
            options={[
              { value: 'émise',   label: 'Émise' },
              { value: 'payée',   label: 'Payée' },
              { value: 'annulée', label: 'Annulée' },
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
          dataSource={displayedFactures}
          rowKey="id"
          loading={loading}
          rowClassName={(r) => `ligne-cliquable ${rowClassName(r)}`}
          onRow={(record) => ({ onClick: () => openDrawer(record) })}
          scroll={{ x: 1100 }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: onglet === 'retard' ? displayedFactures.length : total,
            showTotal: (t) => `${t} facture(s)`,
            onChange: setPage,
            showSizeChanger: false,
          }}
          locale={{ emptyText: filtresActifs ? 'Aucune facture ne correspond aux filtres' : 'Aucune facture' }}
        />
      </div>

      {/* Tiroir détail : point central de la facture */}
      <Drawer
        title={
          <Space>
            <Text strong style={{ fontSize: 17 }}>Facture {selected?.numero}</Text>
            {selected && <Badge status={statutColor[selected.statut]} text={statutLabel[selected.statut]} />}
            {isHulio(selected) && <Tag color="magenta" style={{ margin: 0 }}>Hulio</Tag>}
          </Space>
        }
        open={drawer}
        onClose={fermerDrawer}
        width={620}
      >
        {selected && (
          <>
            {(() => {
              const imp = impayes.find(i => i.id === selected.id)
              if (imp && imp.jours_retard > 0 && selected.statut === 'émise') {
                return (
                  <Alert
                    type={imp.niveau === 'critique' ? 'error' : 'warning'}
                    title={`${imp.jours_retard} jour(s) de retard de paiement`}
                    showIcon
                    style={{ marginBottom: 16, borderRadius: 8 }}
                  />
                )
              }
              return null
            })()}

            {barreActions()}

            <Space direction="vertical" style={{ width: '100%', marginBottom: 16 }} size={6}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <Text type="secondary">Numéro</Text>
                <Text code strong>{selected.numero}</Text>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <Text type="secondary">Client</Text>
                <Text strong>{clients.find(c => c.id === selected.client_id)?.nom}</Text>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <Text type="secondary">Date d'émission</Text>
                <Text>{new Date(selected.date_emission).toLocaleDateString('fr-FR')}</Text>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <Text type="secondary">Date d'échéance</Text>
                <Text>{selected.date_echeance ? new Date(selected.date_echeance).toLocaleDateString('fr-FR') : '—'}</Text>
              </div>
              {(() => {
                // Montants calculés par le serveur (taux propre aux factures Hulio, sinon TVA des paramètres)
                const taux = Number(selected.taux_tva) || 0
                const incluse = !isHulio(selected) && selected.tva_incluse === true && taux > 0
                const ht  = selected.montant_ht || 0
                const tva = selected.montant_tva || 0
                const ttc = selected.montant_ttc || 0
                return taux > 0 ? (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Text type="secondary">TVA</Text>
                      <Tag color={incluse ? 'blue' : 'default'} style={{ margin: 0 }}>
                        {incluse ? 'Prix TTC (TVA incluse)' : `HT + ${taux}% TVA`}
                      </Tag>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Text type="secondary">Montant HT</Text>
                      <Text strong>{ht.toFixed(2)} MAD</Text>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Text type="secondary">TVA ({taux}%)</Text>
                      <Text>{tva.toFixed(2)} MAD</Text>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: 6 }}>
                      <Text strong>Total TTC</Text>
                      <Text strong style={{ color: '#0d2c6e', fontSize: 16 }}>{ttc.toFixed(2)} MAD</Text>
                    </div>
                  </>
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Text type="secondary">Montant HT</Text>
                    <Text strong>{ht.toFixed(2)} MAD</Text>
                  </div>
                )
              })()}
              {isHulio(selected) ? (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Text type="secondary">Origine</Text>
                  <Tag color="magenta" style={{ margin: 0 }}>Traitement Hulio</Tag>
                </div>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text type="secondary">BL associé</Text>
                  <Button type="link" style={{ padding: 0, height: 'auto' }}
                    onClick={() => navigate(`/bons-livraison?ouvrir=${selected.bon_livraison_id}`)}>
                    BL n° {selected.bon_livraison_id}
                  </Button>
                </div>
              )}
              {selected.notes && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <Text type="secondary">Notes</Text>
                  <Text style={{ textAlign: 'right' }}>{selected.notes}</Text>
                </div>
              )}
            </Space>

            {/* ── PAIEMENTS ── */}
            <Divider />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Title level={5} style={{ margin: 0 }}>
                <CreditCardOutlined style={{ color: '#3b82f6', marginRight: 6 }} />
                Paiements {paiements.length > 0 && <Tag color="blue">{paiements.length}</Tag>}
              </Title>
            </div>

            {(() => {
              const m = montantsSelected()
              const solde        = selected?.statut === 'payée' ? 0 : m.solde
              const totalPayeAff = selected?.statut === 'payée' ? m.net : m.paye
              return (paiements.length > 0 || selected?.statut === 'payée') && (
                <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, padding: '8px 14px', marginBottom: 12, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <Text style={{ fontSize: 14, color: '#3b82f6' }}>Total encaissé : <strong>{totalPayeAff.toFixed(2)} MAD</strong></Text>
                  <Text style={{ fontSize: 14, color: solde < 0.01 ? '#10b981' : '#dc2626' }}>
                    Solde restant : <strong>{solde.toFixed(2)} MAD TTC</strong>
                  </Text>
                </div>
              )
            })()}

            {paiLoading ? (
              <div style={{ textAlign: 'center', padding: 16, color: '#94a3b8' }}>Chargement…</div>
            ) : paiements.length === 0 ? (
              <Empty description="Aucun paiement enregistré" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <List
                size="small"
                dataSource={paiements}
                renderItem={(p) => (
                  <List.Item
                    style={{ padding: '8px 0' }}
                    actions={[
                      <Popconfirm key="sup" title="Supprimer ce paiement ?"
                        description="Le reste à payer de la facture augmentera d'autant."
                        onConfirm={() => deletePaiement(p.id)} okText="Oui, supprimer" cancelText="Non"
                        okButtonProps={{ danger: true }}>
                        <Button size="small" danger icon={<DeleteOutlined />}>Supprimer</Button>
                      </Popconfirm>,
                    ]}
                  >
                    <List.Item.Meta
                      avatar={
                        <div style={{ width: 28, height: 28, borderRadius: '50%', background: '#3b82f6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <CreditCardOutlined style={{ color: '#fff', fontSize: 13 }} />
                        </div>
                      }
                      title={
                        <Text strong style={{ fontSize: 15 }}>
                          {Number(p.montant).toFixed(2)} MAD
                        </Text>
                      }
                      description={
                        <Text type="secondary" style={{ fontSize: 14 }}>
                          {new Date(p.date).toLocaleDateString('fr-FR')} ·{' '}
                          {{ espèces: 'Espèces', virement: 'Virement', chèque: 'Chèque', carte: 'Carte bancaire' }[p.mode] || p.mode}
                          {p.notes ? ` · ${p.notes}` : ''}
                        </Text>
                      }
                    />
                  </List.Item>
                )}
              />
            )}

            {/* ── AVOIRS ── */}
            <Divider />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Title level={5} style={{ margin: 0 }}>
                <FileProtectOutlined style={{ color: '#059669', marginRight: 6 }} />
                Avoirs {avoirs.length > 0 && <Tag color="green">{avoirs.length}</Tag>}
              </Title>
            </div>

            {(() => {
              const { avoirsHT, avoirsTTC, solde } = montantsSelected()
              return avoirs.length > 0 && (
                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '8px 14px', marginBottom: 12, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <Text style={{ fontSize: 14, color: '#059669' }}>
                    Total avoirs émis : <strong>{avoirsTTC.toFixed(2)} MAD TTC</strong> ({avoirsHT.toFixed(2)} HT)
                  </Text>
                  <Text style={{ fontSize: 14, color: '#64748b' }}>Solde restant : <strong>{solde.toFixed(2)} MAD TTC</strong></Text>
                </div>
              )
            })()}

            {avoirLoading ? (
              <div style={{ textAlign: 'center', padding: 16, color: '#94a3b8' }}>Chargement…</div>
            ) : avoirs.length === 0 ? (
              <Empty description="Aucun avoir émis" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <List
                size="small"
                dataSource={avoirs}
                renderItem={(av) => (
                  <List.Item
                    style={{ padding: '8px 0' }}
                    actions={[
                      <Button key="pdf" size="small" icon={<FilePdfOutlined />} onClick={() => downloadAvoirPDF(av)}>
                        PDF
                      </Button>,
                      <Popconfirm key="sup" title="Supprimer cet avoir ?"
                        description="Le montant de l'avoir redeviendra dû par le client."
                        onConfirm={() => deleteAvoir(av.id)} okText="Oui, supprimer" cancelText="Non"
                        okButtonProps={{ danger: true }}>
                        <Button size="small" danger icon={<DeleteOutlined />}>Supprimer</Button>
                      </Popconfirm>,
                    ]}
                  >
                    <List.Item.Meta
                      avatar={
                        <div style={{ width: 28, height: 28, borderRadius: '50%', background: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <EuroOutlined style={{ color: '#fff', fontSize: 13 }} />
                        </div>
                      }
                      title={
                        <Text strong style={{ fontSize: 15 }}>
                          {av.numero} — {Number(av.montant_ttc).toFixed(2)} MAD TTC
                          <Text type="secondary" style={{ fontSize: 14, fontWeight: 400 }}>
                            {' '}({Number(av.montant_ht).toFixed(2)} HT{av.saisie_ttc ? ' · saisi en TTC' : ''})
                          </Text>
                        </Text>
                      }
                      description={
                        <Text type="secondary" style={{ fontSize: 14 }}>
                          {new Date(av.date).toLocaleDateString('fr-FR')} ·{' '}
                          {{ annulation: 'Annulation', retour: 'Retour marchandise', commercial: 'Geste commercial' }[av.motif] || av.motif}
                          {av.notes ? ` · ${av.notes}` : ''}
                        </Text>
                      }
                    />
                  </List.Item>
                )}
              />
            )}

            {/* ── RELANCES ── */}
            <Divider />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Title level={5} style={{ margin: 0 }}>
                <BellOutlined style={{ color: '#f59e0b', marginRight: 6 }} />
                Relances {relances.length > 0 && <Tag color="orange">{relances.length}</Tag>}
              </Title>
              {selected?.statut === 'émise' && (
                <Button size="small" icon={<PlusOutlined />} onClick={() => openRelanceModal(selected)}>
                  Nouvelle relance
                </Button>
              )}
            </div>

            {relLoading ? (
              <div style={{ textAlign: 'center', padding: 16, color: '#94a3b8' }}>Chargement…</div>
            ) : relances.length === 0 ? (
              <Empty description="Aucune relance enregistrée" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <List
                size="small"
                dataSource={relances}
                renderItem={(rel, idx) => (
                  <List.Item
                    style={{ padding: '8px 0' }}
                    actions={[
                      <Button key="pdf" size="small" icon={<FilePdfOutlined />}
                        onClick={() => downloadRelancePDF(rel, idx + 1)}>
                        Lettre PDF
                      </Button>,
                      <Popconfirm key="sup" title="Supprimer cette relance ?"
                        onConfirm={() => deleteRelance(rel.id)} okText="Oui, supprimer" cancelText="Non"
                        okButtonProps={{ danger: true }}>
                        <Button size="small" danger icon={<DeleteOutlined />}>Supprimer</Button>
                      </Popconfirm>,
                    ]}
                  >
                    <List.Item.Meta
                      avatar={
                        <div style={{
                          width: 28, height: 28, borderRadius: '50%', display: 'flex',
                          alignItems: 'center', justifyContent: 'center', fontSize: 13,
                          fontWeight: 700, color: '#fff', flexShrink: 0,
                          background: idx === 0 ? '#3b82f6' : idx === 1 ? '#f59e0b' : '#dc2626',
                        }}>
                          {idx + 1}
                        </div>
                      }
                      title={
                        <Text strong style={{ fontSize: 15 }}>
                          {idx === 0 ? '1ère' : idx === 1 ? '2ème' : `${idx + 1}ème`} relance —{' '}
                          {new Date(rel.date).toLocaleDateString('fr-FR')}
                        </Text>
                      }
                      description={rel.notes
                        ? <Text type="secondary" style={{ fontSize: 14 }}>{rel.notes}</Text>
                        : <Text type="secondary" style={{ fontSize: 14, fontStyle: 'italic' }}>Sans note</Text>
                      }
                    />
                  </List.Item>
                )}
              />
            )}

            <Divider />
            <Title level={5} style={{ marginBottom: 12 }}>Articles</Title>

            {isHulio(selected) && selected.hulio ? (
              <Table
                size="small"
                dataSource={[selected.hulio]}
                rowKey="produit_id"
                pagination={false}
                columns={[
                  { title: 'Médicament', dataIndex: 'designation' },
                  { title: 'Qté', dataIndex: 'quantite', width: 60 },
                  { title: 'PPM', dataIndex: 'ppm', width: 100, render: (v) => `${Number(v).toFixed(2)} MAD` },
                  { title: 'PBR', dataIndex: 'pbr', width: 90, render: (v) => v != null ? Number(v).toFixed(2) : '—' },
                  { title: 'Taux', dataIndex: 'taux_prise_en_charge', width: 70, render: (v) => v != null ? `${Number(v)}%` : '—' },
                  {
                    title: 'Total', width: 110,
                    render: (_, h) => <Text strong>{(h.quantite * Number(h.ppm)).toFixed(2)} MAD</Text>,
                  },
                ]}
              />
            ) : blLoading ? (
              <div style={{ textAlign: 'center', padding: 24, color: '#94a3b8' }}>Chargement…</div>
            ) : !selectedBL ? (
              <Empty description="BL introuvable" />
            ) : (
              <Table
                size="small"
                dataSource={selectedBL.lignes}
                rowKey="id"
                pagination={false}
                columns={[
                  {
                    title: 'Produit',
                    dataIndex: 'produit_id',
                    render: (id) => {
                      const p = produits.find(p => p.id === id)
                      return p ? `${p.reference} — ${p.nom}` : `#${id}`
                    },
                  },
                  { title: 'Qté', dataIndex: 'quantite', width: 60 },
                  { title: 'Prix', dataIndex: 'prix_unitaire', width: 100, render: (v) => `${Number(v).toFixed(2)} MAD` },
                  { title: 'Remise', dataIndex: 'remise', width: 70, render: (v) => Number(v || 0) > 0 ? `${Number(v).toFixed(1)}%` : '—' },
                  {
                    title: 'S-total', width: 110,
                    render: (_, l) => <Text strong>{(l.quantite * Number(l.prix_unitaire) * (1 - Number(l.remise || 0) / 100)).toFixed(2)} MAD</Text>,
                  },
                ]}
                summary={() => (
                  <Table.Summary.Row>
                    <Table.Summary.Cell colSpan={4} align="right"><Text strong>Total</Text></Table.Summary.Cell>
                    <Table.Summary.Cell>
                      <Text strong style={{ color: '#10b981' }}>{totalBL(selectedBL).toFixed(2)} MAD</Text>
                    </Table.Summary.Cell>
                  </Table.Summary.Row>
                )}
              />
            )}
          </>
        )}
      </Drawer>

      {/* Fenêtre relance */}
      <Modal
        zIndex={1100}
        title={
          <Space>
            <BellOutlined style={{ color: '#f59e0b' }} />
            Enregistrer une relance — {relModalFact?.numero}
          </Space>
        }
        open={relModal}
        onCancel={() => setRelModal(false)}
        onOk={() => relForm.submit()}
        okText="Enregistrer la relance"
        cancelText="Annuler"
        confirmLoading={relSubmitting}
        width={440}
      >
        <Form form={relForm} layout="vertical" onFinish={submitRelance} style={{ marginTop: 16 }}>
          <Form.Item name="date" label="Date de la relance" rules={[{ required: true, message: 'Date requise' }]}>
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
          <Form.Item name="notes" label="Note interne (optionnelle)">
            <Input.TextArea rows={3} placeholder="Ex : Appel téléphonique, promesse de paiement sous 15 jours…" />
          </Form.Item>
        </Form>
      </Modal>

      {/* Fenêtres partagées : paiement et avoir */}
      <PaiementModal
        open={paiFenetre.open}
        facture={paiFenetre.facture}
        onClose={() => setPaiFenetre(p => ({ ...p, open: false }))}
        onSaved={(_, f) => apresChangement(f?.id)}
      />
      <AvoirModal
        open={avoirFenetre.open}
        facture={avoirFenetre.facture}
        onClose={() => setAvoirFenetre(a => ({ ...a, open: false }))}
        onSaved={(_, f) => apresChangement(f?.id ?? avoirFenetre.facture?.id)}
      />

      {/* Fenêtre modification facture */}
      <Modal
        zIndex={1100}
        title={`Modifier — ${editingFact?.numero}`}
        open={editModal}
        onCancel={() => setEditModal(false)}
        onOk={() => editForm.submit()}
        okText="Enregistrer"
        cancelText="Annuler"
        confirmLoading={editLoading}
        width={460}
      >
        <Form form={editForm} layout="vertical" onFinish={handleEdit} style={{ marginTop: 16 }}>
          <Form.Item name="date_emission" label="Date d'émission" rules={[{ required: true, message: 'Date requise' }]}>
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
          <Form.Item name="date_echeance" label="Date d'échéance">
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" placeholder="Sélectionner une date" />
          </Form.Item>
          {/* Taux figé de la facture (et non la TVA actuelle des Paramètres) */}
          {Number(editingFact?.taux_tva ?? settings?.tva) > 0 && !isHulio(editingFact) && (
            <Form.Item name="tva_incluse" label="TVA" valuePropName="checked">
              <Switch
                checkedChildren="Prix TTC — TVA déjà incluse"
                unCheckedChildren="Prix HT — TVA à ajouter"
              />
            </Form.Item>
          )}
          <Form.Item name="notes" label="Notes">
            <Input.TextArea rows={3} placeholder="Remarques optionnelles..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
