import {
  Table, Button, Typography, Space, Popconfirm,
  message, Drawer, Divider, Empty, Input, Tag, Alert,
  Form, Modal, DatePicker, Select, Switch, Timeline, Progress,
} from 'antd'
import {
  CheckCircleOutlined, CloseCircleOutlined, SearchOutlined, FileTextOutlined,
  WarningOutlined, FilePdfOutlined, EditOutlined,
  BellOutlined, DeleteOutlined, FileProtectOutlined,
  CreditCardOutlined, RollbackOutlined, ClearOutlined, CarOutlined,
} from '@ant-design/icons'
import { COULEURS, TONS_STATUT, POLICE_TITRE } from '../theme'
import StatutPill from '../components/StatutPill'
import OngletsPilules from '../components/factures/OngletsPilules'
import { statutFacture } from '../utils/statuts'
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
import NomCellule from '../components/NomCellule'

const isHulio = (f) => f?.type_facture === 'hulio'

// Chaque facture porte son taux de TVA (figé à la création, ou propre taux Hulio) renvoyé par l'API :
// on l'injecte dans les PDF à la place de la TVA des Paramètres, qui ne vaut que pour les nouvelles factures
const entreprisePour = (facture, settings) =>
  ({ ...settings, tva: facture?.taux_tva ?? (isHulio(facture) ? 0 : settings?.tva) })

// Arrondi au centime, identique au serveur (utils/calculs.py : arrondi)
const arrondi = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100

const { Text } = Typography

const PAGE_SIZE   = 50
const ONGLETS     = ['toutes', 'impayes', 'retard']
const estEnRetard = (imp) => !!imp && (imp.niveau === 'retard' || imp.niveau === 'critique')

// Affichage seul des montants (séparateur de milliers, 2 décimales)
const fmt = (n) => Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtDate = (d) => new Date(d).toLocaleDateString('fr-FR')

const niveauConfig = {
  normal:    { color: '#eef0f5', text: TONS_STATUT.neutre.couleur },
  attention: { color: TONS_STATUT.alerte.fond, text: TONS_STATUT.alerte.couleur },
  retard:    { color: TONS_STATUT.danger.fond, text: TONS_STATUT.danger.couleur },
  critique:  { color: TONS_STATUT.danger.fond, text: TONS_STATUT.danger.couleur },
}

function RetardTag({ jours, niveau }) {
  if (jours <= 0) return <Text type="secondary" style={{ fontSize: 14 }}>{Math.abs(jours)}j restants</Text>
  const cfg = niveauConfig[niveau] || niveauConfig.normal
  return (
    <Tag style={{ background: cfg.color, color: cfg.text, border: 'none', fontWeight: 700, fontSize: 14 }}>
      {jours}j de retard
    </Tag>
  )
}

// Titre de bloc du tiroir (Lexend, graphite)
const TitreBloc = ({ children, style }) => (
  <h3 style={{ margin: '0 0 12px', fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 19, color: COULEURS.graphite, ...style }}>
    {children}
  </h3>
)

// Ligne libellé / valeur du bloc « Détails »
const LigneDetail = ({ libelle, children, style }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, ...style }}>
    <Text type="secondary">{libelle}</Text>
    {children}
  </div>
)

const PASTILLE = (couleur, creuse = false) => (
  <span style={{
    display: 'inline-block', width: 16, height: 16, borderRadius: 8, boxSizing: 'border-box',
    background: creuse ? COULEURS.blanc : couleur, border: creuse ? `3px solid ${couleur}` : 'none',
  }} />
)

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
  // Liste des impayés reçue : une facture émise absente de la liste ne doit plus rien
  const [impayesCharges, setImpayesCharges] = useState(false)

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
      .then(r => { if (!annule) { setImpayes(r.data); setImpayesCharges(true) } })
      .catch(() => { if (!annule) { setImpayes([]); setImpayesCharges(false) } })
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
      facture: { id: facture.id, numero: facture.numero, montant_ttc: facture.montant_ttc, solde, type_facture: facture.type_facture },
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
      width: 170,
      render: (v, r) => (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
          <Text strong style={{ color: COULEURS.graphite, whiteSpace: 'nowrap' }}>{v}</Text>
          {isHulio(r) && <Tag color="magenta" style={{ margin: 0 }}>Hulio</Tag>}
        </div>
      ),
    },
    {
      title: 'Client',
      dataIndex: 'client_id',
      key: 'client',
      width: 190,
      render: (id) => {
        const c = clients.find(c => c.id === id)
        return <NomCellule nom={c?.nom} />
      },
    },
    {
      title: 'Date émission',
      dataIndex: 'date_emission',
      key: 'date',
      width: 130,
      // Écrans < 1600 px : masquée (visible dans le détail) pour garder montant et statut à l'écran
      responsive: ['xxl'],
      render: (v) => fmtDate(v),
    },
    {
      title: 'Échéance',
      dataIndex: 'date_echeance',
      key: 'echeance',
      width: 120,
      render: (v, r) => {
        if (!v) return <Text type="secondary">—</Text>
        const retard = r.statut === 'émise' && estEnRetard(impayes.find(i => i.id === r.id))
        return (
          <span style={retard ? { color: TONS_STATUT.danger.couleur, fontWeight: 700 } : undefined}>
            {fmtDate(v)}
          </span>
        )
      },
    },
    {
      title: 'Retard',
      key: 'retard',
      width: 140,
      // Écrans < 1600 px : le retard se lit déjà sur l'échéance en rouge et la pastille « En retard »
      responsive: ['xxl'],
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
      width: 160,
      align: 'right',
      render: (_, r) => (
        <div style={{ lineHeight: 1.25 }}>
          <Text strong style={{ fontSize: 16 }}>{fmt(r.montant_ttc)} MAD</Text>
          <div><Text type="secondary" style={{ fontSize: 14 }}>HT {fmt(r.montant_ht)}</Text></div>
        </div>
      ),
    },
    {
      title: 'Statut',
      dataIndex: 'statut',
      key: 'statut',
      width: 150,
      render: (v, r) => {
        const imp = impayes.find(i => i.id === r.id)
        const s = statutFacture(v, { paye: imp?.montant_paye || 0, enRetard: estEnRetard(imp), soldeNul: impayesCharges && !imp })
        return <StatutPill ton={s.ton} symbole={s.symbole} taille="petit">{s.libelle}</StatutPill>
      },
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 330,
      fixed: 'right',
      render: (_, record) => <RowActions {...actionsLigne(record)} />,
    },
  ]

  // Compteur « Toutes » : total renvoyé par le serveur, connu seulement quand cet onglet est affiché
  const tabItems = [
    { cle: 'toutes',  libelle: 'Toutes', compte: onglet === 'toutes' && !loading && !filtresActifs ? total : null },
    { cle: 'impayes', libelle: 'À encaisser', compte: nbImpayes },
    { cle: 'retard',  libelle: 'En retard', compte: nbRetard, danger: true },
  ]

  // ── Tiroir : montants, historique, actions ─────────────────────────────────
  const detailCharge = !paiLoading && !avoirLoading
  const impSelected  = selected ? impayes.find(i => i.id === selected.id) : null

  // Grand encart « Reste à payer » (factures émises) avec le bouton Encaisser
  const encartReste = () => {
    if (!selected || selected.statut !== 'émise' || !detailCharge) return null
    const m = montantsSelected()
    const resteDu = m.solde > 0.01
    const pourcent = m.net > 0 ? Math.min(100, Math.round((m.paye / m.net) * 100)) : 0
    return (
      <div style={{
        background: COULEURS.bleuTeinte, border: `2px solid ${COULEURS.bleuBordure}`, borderRadius: 16,
        padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 24,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: 17 }}>Reste à payer</span>
          <span style={{
            fontFamily: POLICE_TITRE, fontSize: 34, fontWeight: 600, lineHeight: 1.1,
            color: resteDu ? COULEURS.bleuActionFonce : TONS_STATUT.succes.couleur,
          }}>
            {fmt(m.solde)} MAD
          </span>
        </div>
        <Progress percent={pourcent} showInfo={false} size={{ height: 12 }} strokeColor={COULEURS.bleu} railColor="#d3e2fd" />
        <div style={{ color: COULEURS.texteSecond, fontSize: 15 }}>
          {fmt(m.paye)} MAD déjà reçus sur {fmt(m.net)} MAD TTC
          {m.avoirsTTC > 0 && ` (avoirs de ${fmt(m.avoirsTTC)} MAD déduits)`}
        </div>
        {resteDu && (
          <Button type="primary" block icon={<CreditCardOutlined />}
            style={{ height: 56, fontSize: 19, borderRadius: 14 }}
            onClick={() => ouvrirPaiement(selected, m.solde)}>
            Encaisser {fmt(m.solde)} MAD
          </Button>
        )}
      </div>
    )
  }

  // Historique : création, paiements, avoirs, relances (données déjà chargées dans le tiroir)
  const historique = () => {
    if (!selected) return null
    if (paiLoading || avoirLoading || relLoading) {
      return <div style={{ padding: 16, color: COULEURS.texteSecond }}>Chargement…</div>
    }
    const sousTexte = (t) => <div style={{ color: COULEURS.texteSecond, fontSize: 15 }}>{t}</div>
    const boutons = (...b) => <Space size={8} wrap style={{ marginTop: 8 }}>{b}</Space>
    const evenements = []

    evenements.push({
      date: selected.date_emission, ordre: 0, key: 'creation',
      icon: PASTILLE(COULEURS.graphite),
      content: (
        <div>
          <div style={{ fontWeight: 700 }}>Facture créée</div>
          {sousTexte(isHulio(selected)
            ? `${fmtDate(selected.date_emission)} · traitement Hulio`
            : <>
                {fmtDate(selected.date_emission)} · depuis le{' '}
                <Button type="link" style={{ padding: 0, height: 'auto', fontSize: 15 }}
                  onClick={() => navigate(`/bons-livraison?ouvrir=${selected.bon_livraison_id}`)}>
                  BL n° {selected.bon_livraison_id}
                </Button>
              </>)}
        </div>
      ),
    })

    paiements.forEach(p => evenements.push({
      date: p.date, ordre: 1, key: `pai-${p.id}`,
      icon: PASTILLE(TONS_STATUT.succes.couleur),
      content: (
        <div>
          <div style={{ fontWeight: 700 }}>Paiement de {fmt(p.montant)} MAD reçu</div>
          {p.retenue > 0 && sousTexte(`Dont retenue${p.taux_retenue ? ` de ${p.taux_retenue} %` : ''} : ${fmt(p.retenue)} MAD — réellement encaissé : ${fmt(p.montant - p.retenue)} MAD`)}
          {sousTexte(
            `${fmtDate(p.date)} · `
            + ({ espèces: 'Espèces', virement: 'Virement', chèque: 'Chèque', carte: 'Carte bancaire' }[p.mode] || p.mode)
            + (p.notes ? ` · ${p.notes}` : '')
          )}
          {boutons(
            <Popconfirm key="sup" title="Supprimer ce paiement ?"
              description="Le reste à payer de la facture augmentera d'autant."
              onConfirm={() => deletePaiement(p.id)} okText="Oui, supprimer" cancelText="Non"
              okButtonProps={{ danger: true }}>
              <Button danger icon={<DeleteOutlined />}>Supprimer</Button>
            </Popconfirm>,
          )}
        </div>
      ),
    }))

    avoirs.forEach(av => evenements.push({
      date: av.date, ordre: 2, key: `av-${av.id}`,
      icon: PASTILLE(COULEURS.bleu),
      content: (
        <div>
          <div style={{ fontWeight: 700 }}>
            Avoir {av.numero} : {fmt(av.montant_ttc)} MAD TTC
            <span style={{ color: COULEURS.texteSecond, fontWeight: 400, fontSize: 15 }}>
              {' '}({Number(av.montant_ht).toFixed(2)} HT{av.saisie_ttc ? ' · saisi en TTC' : ''})
            </span>
          </div>
          {sousTexte(
            `${fmtDate(av.date)} · `
            + ({ annulation: 'Annulation', retour: 'Retour marchandise', commercial: 'Geste commercial' }[av.motif] || av.motif)
            + (av.notes ? ` · ${av.notes}` : '')
          )}
          {boutons(
            <Button key="pdf" icon={<FilePdfOutlined />} onClick={() => downloadAvoirPDF(av)}>PDF</Button>,
            <Popconfirm key="sup" title="Supprimer cet avoir ?"
              description="Le montant de l'avoir redeviendra dû par le client."
              onConfirm={() => deleteAvoir(av.id)} okText="Oui, supprimer" cancelText="Non"
              okButtonProps={{ danger: true }}>
              <Button danger icon={<DeleteOutlined />}>Supprimer</Button>
            </Popconfirm>,
          )}
        </div>
      ),
    }))

    relances.forEach((rel, idx) => evenements.push({
      date: rel.date, ordre: 3, key: `rel-${rel.id}`,
      icon: PASTILLE(TONS_STATUT.alerte.couleur),
      content: (
        <div>
          <div style={{ fontWeight: 700 }}>
            {idx === 0 ? '1ère' : idx === 1 ? '2ème' : `${idx + 1}ème`} relance
          </div>
          {sousTexte(`${fmtDate(rel.date)} · ${rel.notes || 'sans note'}`)}
          {boutons(
            <Button key="pdf" icon={<FilePdfOutlined />} onClick={() => downloadRelancePDF(rel, idx + 1)}>
              Lettre PDF
            </Button>,
            <Popconfirm key="sup" title="Supprimer cette relance ?"
              onConfirm={() => deleteRelance(rel.id)} okText="Oui, supprimer" cancelText="Non"
              okButtonProps={{ danger: true }}>
              <Button danger icon={<DeleteOutlined />}>Supprimer</Button>
            </Popconfirm>,
          )}
        </div>
      ),
    }))

    evenements.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.ordre - b.ordre)
    const items = evenements.map(({ key, icon, content }) => ({ key, icon, content }))

    // Étape à venir : solde attendu (facture émise avec un reste dû)
    const { solde } = montantsSelected()
    const echeance = selected.date_echeance || impSelected?.date_echeance
    if (selected.statut === 'émise' && solde > 0.01 && echeance) {
      const j = impSelected?.jours_retard
      items.push({
        key: 'attendu',
        icon: PASTILLE(estEnRetard(impSelected) ? TONS_STATUT.danger.couleur : COULEURS.bleu, true),
        content: (
          <div>
            <div style={{ fontWeight: 700 }}>Solde attendu avant le {fmtDate(echeance)}</div>
            {j != null && sousTexte(j > 0 ? `${j} jour(s) de retard` : j === 0 ? "Aujourd'hui" : `Dans ${Math.abs(j)} jour(s)`)}
          </div>
        ),
      })
    }

    return <Timeline items={items} />
  }

  // Actions secondaires du tiroir (mêmes conditions qu'auparavant)
  const actionsTiroir = () => {
    if (!selected) return null
    const { solde } = montantsSelected()
    const avoirPossible = selected.statut !== 'annulée' && detailCharge && solde > 0.01
    const pdfPret = selectedBL || isHulio(selected)
    const grand = { height: 50, borderRadius: 12 }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Button
          block
          icon={<FilePdfOutlined />}
          disabled={!pdfPret}
          loading={pdfLoadingIds.has(selected.id)}
          onClick={() => downloadFacturePDF(selected)}
          style={{ ...grand, borderColor: COULEURS.graphite, color: COULEURS.graphite }}
        >
          Télécharger le PDF
        </Button>
        {isHulio(selected) && (
          <Button block icon={<FileTextOutlined />} loading={pdfLoadingIds.has(`simple-${selected.id}`)}
            style={grand} onClick={() => downloadFacturePDF(selected, true)}>
            PDF simplifié (officine)
          </Button>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
          {avoirPossible && (
            <Button icon={<FileProtectOutlined />} style={grand} onClick={() => ouvrirAvoir(selected)}>
              Créer un avoir
            </Button>
          )}
          {selected.statut === 'émise' && (
            <Button icon={<BellOutlined />} style={grand} onClick={() => openRelanceModal(selected)}>
              Noter une relance
            </Button>
          )}
          {selected.statut === 'émise' && (
            <Button icon={<EditOutlined />} style={grand} onClick={() => openEdit(selected)}>
              Modifier
            </Button>
          )}
          {selected.statut === 'émise' && (
            <div className="fact-action-pleine">
              <RowActions principales={[{
                key: 'payee', label: 'Marquer payée', icon: <CheckCircleOutlined />,
                confirm: confirmMarquerPayee(selected), onClick: () => marquerPayee(selected),
              }]} />
            </div>
          )}
          {selected.statut === 'payée' && (
            <div className="fact-action-pleine">
              <RowActions principales={[{
                key: 'reouvrir', label: 'Remettre à payer', icon: <RollbackOutlined />,
                disabled: paiements.length > 0,
                confirm: confirmReouvrir(selected), onClick: () => reouvrir(selected),
              }]} />
            </div>
          )}
        </div>
        {selected.statut === 'payée' && paiements.length > 0 && (
          <Text type="secondary" style={{ fontSize: 15 }}>
            Pour remettre cette facture à payer, supprimez d'abord les paiements enregistrés (dans l'historique).
          </Text>
        )}
        {selected.statut === 'émise' && (
          <div className="fact-lien-danger">
            <RowActions principales={[{
              key: 'annuler', label: 'Annuler la facture', danger: true,
              confirm: confirmAnnuler(selected), onClick: () => annuler(selected),
            }]} />
          </div>
        )}
        {selected.statut === 'annulée' && (
          <div className="fact-lien-danger">
            <RowActions principales={[{
              key: 'supprimer', label: 'Supprimer définitivement', danger: true,
              confirm: confirmSupprimer(selected), onClick: () => deleteFacture(selected),
            }]} />
          </div>
        )}
      </div>
    )
  }

  const encadre = { background: '#f7f8fa', border: `1px solid ${COULEURS.ligneDouce}`, borderRadius: 12, padding: '10px 14px', marginBottom: 12, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 15 }

  return (
    <div>
      <PageEnTete
        titre="Factures"
        sousTitre="Une facture se crée depuis un bon de livraison livré."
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
            <Button danger onClick={() => handleOngletChange('retard')}>Voir</Button>
          )}
          style={{ marginBottom: 20, borderRadius: 16 }}
        />
      )}

      <style>{`
        .row-critique td { background: #fff5f4 !important; }
        .row-retard   td { background: #fff8f6 !important; }
        .row-attention td { background: #fffaf0 !important; }
        .ligne-cliquable { cursor: pointer; }
        .fact-action-pleine > div, .fact-action-pleine .ant-space, .fact-action-pleine .ant-space-item { display: block !important; width: 100%; }
        .fact-action-pleine .ant-btn { width: 100%; height: 50px; border-radius: 12px; }
        .fact-lien-danger { text-align: center; }
        .fact-lien-danger .ant-btn,
        .fact-lien-danger .ant-btn:not(:disabled):hover {
          border: none !important; background: transparent !important; box-shadow: none !important;
          text-decoration: underline; height: 44px; color: ${TONS_STATUT.danger.couleur} !important;
        }
      `}</style>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <OngletsPilules label="Filtrer les factures" items={tabItems} actif={onglet} onChange={handleOngletChange} />
        <div style={{ flex: 1 }} />
        <Input
          prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
          placeholder="Rechercher par numéro..."
          aria-label="Rechercher une facture"
          value={search}
          onChange={(e) => handleSearchChange(e.target.value)}
          style={{ width: 260, height: 48 }}
          allowClear
          onClear={() => handleSearchChange('')}
        />
      </div>

      <div style={{ background: COULEURS.blanc, borderRadius: 20, border: `1px solid ${COULEURS.ligneDouce}`, padding: '16px 16px 8px' }}>
        <Space style={{ marginBottom: 16 }} wrap>
          <Select
            placeholder="Tous les statuts"
            allowClear
            style={{ width: 180 }}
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
            style={{ width: 260 }}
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
          scroll={{ x: 'max-content' }}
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
      <p style={{ margin: '12px 0 0', color: COULEURS.texteSecond, fontSize: 15 }}>
        Astuce : cliquez sur une ligne pour ouvrir la facture (encaisser, relancer, créer un avoir…).
      </p>

      {/* Tiroir détail : point central de la facture */}
      <Drawer
        title={selected && (() => {
          const m = montantsSelected()
          // Tant que paiements/avoirs de CETTE facture ne sont pas chargés, ne pas déduire d'acompte
          const s = statutFacture(selected.statut, {
            paye: detailCharge ? m.paye : 0,
            enRetard: estEnRetard(impSelected),
            soldeNul: detailCharge && m.solde <= 0.01,
          })
          return (
            <div>
              <div style={{ color: COULEURS.texteSecond, fontSize: 15, fontWeight: 400 }}>Facture</div>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 2 }}>
                <span style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 28, color: COULEURS.graphite, lineHeight: 1.15 }}>
                  {selected.numero}
                </span>
                <StatutPill ton={s.ton} symbole={s.symbole} taille="petit">{s.libelle}</StatutPill>
                {isHulio(selected) && <Tag color="magenta" style={{ margin: 0 }}>Hulio</Tag>}
              </div>
              <div style={{ marginTop: 4, fontSize: 16, fontWeight: 400, color: COULEURS.texte }}>
                {clients.find(c => c.id === selected.client_id)?.nom}
              </div>
            </div>
          )
        })()}
        open={drawer}
        onClose={fermerDrawer}
        size={480}
        placement="right"
      >
        {selected && (
          <>
            {(() => {
              const imp = impSelected
              if (imp && imp.jours_retard > 0 && selected.statut === 'émise') {
                return (
                  <Alert
                    type={imp.niveau === 'critique' ? 'error' : 'warning'}
                    title={`${imp.jours_retard} jour(s) de retard de paiement`}
                    showIcon
                    style={{ marginBottom: 16, borderRadius: 12 }}
                  />
                )
              }
              return null
            })()}

            {encartReste()}

            {/* ── HISTORIQUE ── */}
            <TitreBloc>Historique</TitreBloc>
            {(() => {
              const m = montantsSelected()
              const solde        = selected?.statut === 'payée' ? 0 : m.solde
              const totalPayeAff = selected?.statut === 'payée' ? m.net : m.paye
              return (
                <>
                  {(paiements.length > 0 || selected?.statut === 'payée') && selected?.statut !== 'émise' && (
                    <div style={encadre}>
                      <span>Total encaissé : <strong>{totalPayeAff.toFixed(2)} MAD</strong></span>
                      <span style={{ color: solde < 0.01 ? TONS_STATUT.succes.couleur : TONS_STATUT.danger.couleur }}>
                        Solde restant : <strong>{solde.toFixed(2)} MAD TTC</strong>
                      </span>
                    </div>
                  )}
                  {avoirs.length > 0 && (
                    <div style={encadre}>
                      <span>
                        Total avoirs émis : <strong>{m.avoirsTTC.toFixed(2)} MAD TTC</strong> ({m.avoirsHT.toFixed(2)} HT)
                      </span>
                    </div>
                  )}
                </>
              )
            })()}
            <div style={{ marginTop: 8 }}>{historique()}</div>

            <Divider />
            {actionsTiroir()}

            {/* ── DÉTAILS ── */}
            <Divider />
            <TitreBloc>Détails</TitreBloc>
            <Space orientation="vertical" style={{ width: '100%', marginBottom: 16 }} size={8}>
              <LigneDetail libelle="Date d'émission">
                <Text>{fmtDate(selected.date_emission)}</Text>
              </LigneDetail>
              <LigneDetail libelle="Date d'échéance">
                <Text>{selected.date_echeance ? fmtDate(selected.date_echeance) : '—'}</Text>
              </LigneDetail>
              {(() => {
                // Montants calculés par le serveur (taux propre aux factures Hulio, sinon TVA des paramètres)
                const taux = Number(selected.taux_tva) || 0
                const incluse = !isHulio(selected) && selected.tva_incluse === true && taux > 0
                const ht  = selected.montant_ht || 0
                const tva = selected.montant_tva || 0
                const ttc = selected.montant_ttc || 0
                return taux > 0 ? (
                  <>
                    <LigneDetail libelle="TVA">
                      <Tag color={incluse ? 'blue' : 'default'} style={{ margin: 0 }}>
                        {incluse ? 'Prix TTC (TVA incluse)' : `HT + ${taux}% TVA`}
                      </Tag>
                    </LigneDetail>
                    <LigneDetail libelle="Montant HT">
                      <Text strong>{ht.toFixed(2)} MAD</Text>
                    </LigneDetail>
                    <LigneDetail libelle={`TVA (${taux}%)`}>
                      <Text>{tva.toFixed(2)} MAD</Text>
                    </LigneDetail>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${COULEURS.ligneDouce}`, paddingTop: 8 }}>
                      <Text strong>Total TTC</Text>
                      <Text strong style={{ color: COULEURS.graphite, fontSize: 17, fontFamily: POLICE_TITRE }}>{ttc.toFixed(2)} MAD</Text>
                    </div>
                  </>
                ) : (
                  <LigneDetail libelle="Montant HT">
                    <Text strong>{ht.toFixed(2)} MAD</Text>
                  </LigneDetail>
                )
              })()}
              {isHulio(selected) ? (
                <LigneDetail libelle="Origine">
                  <Tag color="magenta" style={{ margin: 0 }}>Traitement Hulio</Tag>
                </LigneDetail>
              ) : (
                <LigneDetail libelle="BL associé">
                  <Button type="link" style={{ padding: 0, height: 'auto' }}
                    onClick={() => navigate(`/bons-livraison?ouvrir=${selected.bon_livraison_id}`)}>
                    BL n° {selected.bon_livraison_id}
                  </Button>
                </LigneDetail>
              )}
              {selected.notes && (
                <LigneDetail libelle="Notes">
                  <Text style={{ textAlign: 'right' }}>{selected.notes}</Text>
                </LigneDetail>
              )}
            </Space>

            <Divider />
            <TitreBloc>Articles</TitreBloc>

            {isHulio(selected) && selected.hulio ? (
              <Table
                size="small"
                dataSource={[selected.hulio]}
                rowKey="produit_id"
                pagination={false}
                scroll={{ x: 520 }}
                columns={[
                  { title: 'Médicament', dataIndex: 'designation' },
                  { title: 'Qté', dataIndex: 'quantite', width: 60 },
                  { title: 'PPM', dataIndex: 'ppm', width: 100, render: (v) => `${Number(v).toFixed(2)} MAD` },
                  { title: 'PBR', dataIndex: 'pbr', width: 90, render: (v) => v != null ? Number(v).toFixed(2) : '—' },
                  { title: 'Taux', dataIndex: 'taux_prise_en_charge', width: 70, render: (v) => v != null ? `${Number(v)}%` : '—' },
                  {
                    title: 'Total', width: 110, align: 'right',
                    render: (_, h) => <Text strong>{(h.quantite * Number(h.ppm)).toFixed(2)} MAD</Text>,
                  },
                ]}
              />
            ) : blLoading ? (
              <div style={{ textAlign: 'center', padding: 24, color: COULEURS.texteSecond }}>Chargement…</div>
            ) : !selectedBL ? (
              <Empty description="BL introuvable" />
            ) : (
              <Table
                size="small"
                dataSource={selectedBL.lignes}
                rowKey="id"
                pagination={false}
                scroll={{ x: 520 }}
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
                    title: 'S-total', width: 110, align: 'right',
                    render: (_, l) => <Text strong>{(l.quantite * Number(l.prix_unitaire) * (1 - Number(l.remise || 0) / 100)).toFixed(2)} MAD</Text>,
                  },
                ]}
                summary={() => (
                  <Table.Summary.Row>
                    <Table.Summary.Cell colSpan={4} align="right"><Text strong>Total</Text></Table.Summary.Cell>
                    <Table.Summary.Cell align="right">
                      <Text strong style={{ color: COULEURS.graphite }}>{totalBL(selectedBL).toFixed(2)} MAD</Text>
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
            <BellOutlined style={{ color: TONS_STATUT.alerte.couleur }} />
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
