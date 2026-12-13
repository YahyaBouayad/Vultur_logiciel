import { useState, useEffect, useMemo, useCallback } from 'react'
import { Button, Modal, Row, Col, Card, Statistic, message } from 'antd'
import {
  PlusOutlined, CalendarOutlined, BellOutlined, WarningOutlined, UserOutlined, InboxOutlined, UserAddOutlined,
} from '@ant-design/icons'
import api from '../api/axios'
import { useSettings } from '../context/SettingsContext'
import { champsManquantsHulio } from '../utils/hulio'
import useActionUrl, { versEntier } from '../hooks/useActionUrl'
import usePersistentState from '../hooks/usePersistentState'
import PageEnTete from '../components/PageEnTete'
import { COULEURS, POLICE_TITRE, TONS_STATUT } from '../theme'
import PaiementModal from '../components/PaiementModal'
import ListePatients from '../components/hulio/ListePatients'
import FichePatient from '../components/hulio/FichePatient'
import StockHulioEncart from '../components/hulio/StockHulioEncart'
import TraitementModal from '../components/hulio/TraitementModal'
import LivraisonModal from '../components/hulio/LivraisonModal'
import FactureHulioModal from '../components/hulio/FactureHulioModal'
import NouveauPatientModal from '../components/hulio/NouveauPatientModal'
import { telechargerFactureHulio } from '../components/hulio/pdfHulio'
import { calculStockHulio, calculKpis, construirePatients } from '../components/hulio/hulioUtils'

const VIDE = { traitements: [], clients: [], produits: [], suivi: [] }

// Chargement de toutes les données de la page (le suivi des paiements est facultatif)
async function chargerDonnees() {
  const [t, c, p, s] = await Promise.all([
    api.get('/hulio/traitements'),
    api.get('/clients'),
    api.get('/produits'),
    api.get('/suivi-paiements').catch(() => ({ data: [] })),
  ])
  return {
    traitements: t.data,
    clients: c.data.filter(x => x.type_client === 'hulio'),
    produits: p.data,
    suivi: s.data.filter(x => x.type_facture === 'hulio'),
  }
}

export default function SuiviHulio() {
  const [donnees, setDonnees] = useState(VIDE)
  const [loading, setLoading] = useState(true)
  const { traitements, clients, produits, suivi } = donnees
  const { settings } = useSettings()

  // Filtres mémorisés
  const [vue, setVue] = usePersistentState('suivi-hulio:vue', 'a_livrer')
  const [periode, setPeriode] = usePersistentState('suivi-hulio:periode', '30')
  const [search, setSearch] = useState('')

  // Fiche patient et fenêtres
  const [patientId, setPatientId] = useState(null)
  const [traitementCible, setTraitementCible] = useState(null)
  const [livraisonCible, setLivraisonCible] = useState(null)
  const [factureCible, setFactureCible] = useState(null)
  const [paiementFacture, setPaiementFacture] = useState(null)
  const [nouveauPatient, setNouveauPatient] = useState(false)
  const [ajoutProduit, setAjoutProduit] = useState(false)

  useEffect(() => {
    let annule = false
    chargerDonnees()
      .then(d => { if (!annule) setDonnees(d) })
      .catch(() => { if (!annule) message.error('Erreur lors du chargement') })
      .finally(() => { if (!annule) setLoading(false) })
    return () => { annule = true }
  }, [])

  // Recharge après chaque action (une livraison modifie aussi le stock affiché)
  const recharger = useCallback(async () => {
    try {
      setDonnees(await chargerDonnees())
    } catch {
      message.error('Erreur lors du rechargement')
    }
  }, [])

  // ── Données dérivées ─────────────────────────────────────────────────────

  // Produits configurés comme « suivis Hulio » : seuls proposés dans les traitements
  const produitsHulio = useMemo(() => produits.filter(p => p.suivi_hulio), [produits])
  const stockHulio = useMemo(() => calculStockHulio(produitsHulio, traitements), [produitsHulio, traitements])
  const kpis = useMemo(() => calculKpis(traitements), [traitements])
  const patients = useMemo(() => construirePatients(clients, traitements), [clients, traitements])
  const suiviParFacture = useMemo(() => Object.fromEntries(suivi.map(s => [s.facture_id, s])), [suivi])
  const patient = patients.find(p => p.id === patientId) || null
  const produitsEnManque = stockHulio.filter(p => p.apres < 0).length

  // ── Navigation par l'URL : ?patient=<id> ouvre la fiche, ?nouveau=1 la création ──

  const ouvrirPatient = (id) => {
    if (id == null) return
    if (patients.some(p => p.id === id)) setPatientId(id)
    else message.warning('Patient Hulio introuvable')
  }

  useActionUrl({
    pret: !loading,
    onParams: (params) => {
      const id = versEntier(params.patient)
      if (id != null && !params.nouveau) ouvrirPatient(id)
    },
    onOuvrir: (id) => ouvrirPatient(versEntier(id)),
    onNouveau: (params) => {
      const id = versEntier(params.patient)
      if (id != null) setTraitementCible({ mode: 'new', clientId: id })
      else setNouveauPatient(true)
    },
  })

  // ── PDF ──────────────────────────────────────────────────────────────────

  const telecharger = async (f, simple = false) => {
    const fin = message.loading('Préparation du PDF…', 0)
    try {
      await telechargerFactureHulio(f, settings, simple)
    } catch {
      message.error('Erreur lors de la génération du PDF')
    } finally {
      fin()
    }
  }

  // Avant le PDF ANAM : proposer de compléter les champs manquants
  const imprimerFacture = (f) => {
    const manquants = champsManquantsHulio(f.hulio)
    if (manquants.length === 0) return telecharger(f)
    Modal.confirm({
      title: 'Informations manquantes sur la facture',
      content: (
        <div style={{ fontSize: 15 }}>
          <div style={{ marginBottom: 8 }}>Ces champs seront vides sur la facture ANAM :</div>
          <ul style={{ paddingLeft: 18, margin: 0 }}>{manquants.map(m => <li key={m}>{m}</li>)}</ul>
        </div>
      ),
      okText: 'Compléter la facture',
      cancelText: 'Générer quand même',
      onOk: () => setFactureCible({ mode: 'edit', facture: f }),
      onCancel: () => telecharger(f),
      keyboard: false,
    })
  }

  // ── Rendu ────────────────────────────────────────────────────────────────

  const kpiCard = (title, value, icon, color, onClick) => (
    <Col flex="1 1 180px">
      <Card size="small" hoverable={!!onClick} onClick={onClick} className={onClick ? 'vultur-tuile' : undefined}
        style={{ borderRadius: 20, height: '100%', cursor: onClick ? 'pointer' : undefined }} styles={{ body: { padding: '14px 16px' } }}>
        <Statistic
          title={title}
          value={value}
          prefix={<span style={{ color, marginRight: 4 }}>{icon}</span>}
          styles={{
            title:   { fontSize: 16, color: COULEURS.texteSecond },
            content: { fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 28, color: COULEURS.graphite },
          }}
        />
      </Card>
    </Col>
  )

  const voirALivrer = (p) => { setVue('a_livrer'); if (p) setPeriode(p) }

  return (
    <div>
      <PageEnTete
        titre="Suivi Hulio"
        sousTitre="Cliquez sur un patient pour ouvrir sa fiche : livraisons, factures et paiements au même endroit."
        actions={<>
          <Button size="large" icon={<UserAddOutlined />} onClick={() => setNouveauPatient(true)}>
            Nouveau patient
          </Button>
          <Button size="large" type="primary" icon={<PlusOutlined />} onClick={() => setTraitementCible({ mode: 'new' })}>
            Nouveau traitement
          </Button>
        </>}
      />

      <Row gutter={[12, 12]} style={{ marginBottom: 20 }} wrap>
        {kpiCard('Patients en traitement', kpis.patients, <UserOutlined />, COULEURS.bleu, () => setVue('en_cours'))}
        {kpiCard('Livraisons sous 7 jours', kpis.semaine, <CalendarOutlined />, COULEURS.bleu, () => voirALivrer('7'))}
        {kpiCard('Livraisons en retard', kpis.retards, <WarningOutlined />, kpis.retards ? TONS_STATUT.danger.couleur : COULEURS.texteSecond, () => voirALivrer())}
        {kpiCard('Rappels à faire', kpis.rappels, <BellOutlined />, kpis.rappels ? TONS_STATUT.alerte.couleur : COULEURS.texteSecond, () => voirALivrer())}
        {kpiCard('Fin de traitement < 30 j', kpis.finProche, <CalendarOutlined />, kpis.finProche ? TONS_STATUT.alerte.couleur : COULEURS.texteSecond, () => setVue('en_cours'))}
        {kpiCard('Produits en manque', produitsEnManque, <InboxOutlined />, produitsEnManque ? TONS_STATUT.danger.couleur : COULEURS.texteSecond,
          () => document.getElementById('stock-hulio')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))}
      </Row>

      <ListePatients
        patients={patients}
        loading={loading}
        vue={vue}
        setVue={setVue}
        periode={periode}
        setPeriode={setPeriode}
        search={search}
        setSearch={setSearch}
        onOuvrir={setPatientId}
        onLivraison={setLivraisonCible}
        onNouveauTraitement={(clientId) => setTraitementCible({ mode: 'new', clientId })}
      />

      <div id="stock-hulio">
        <StockHulioEncart
          stockHulio={stockHulio}
          produits={produits}
          loading={loading}
          ajoutOuvert={ajoutProduit}
          setAjoutOuvert={setAjoutProduit}
          onChange={recharger}
        />
      </div>

      <FichePatient
        patient={patient}
        suivi={suiviParFacture}
        onClose={() => setPatientId(null)}
        onRecharger={recharger}
        ouvrirLivraison={setLivraisonCible}
        ouvrirTraitement={setTraitementCible}
        ouvrirFacture={setFactureCible}
        ouvrirPaiement={setPaiementFacture}
        imprimerFacture={imprimerFacture}
        telechargerSimple={(f) => telecharger(f, true)}
      />

      <TraitementModal
        cible={traitementCible}
        clients={clients}
        produitsHulio={produitsHulio}
        traitements={traitements}
        onClose={() => setTraitementCible(null)}
        onSaved={(clientId) => { recharger(); if (clientId) setPatientId(clientId) }}
        onPatientCree={(c) => setDonnees(d => ({ ...d, clients: [...d.clients, c] }))}
        onAjouterProduit={() => setAjoutProduit(true)}
      />

      <NouveauPatientModal
        open={nouveauPatient}
        onClose={() => setNouveauPatient(false)}
        onCree={(c) => { setDonnees(d => ({ ...d, clients: [...d.clients, c] })); setPatientId(c.id) }}
      />

      <LivraisonModal cible={livraisonCible} onClose={() => setLivraisonCible(null)} onSaved={recharger} />

      <FactureHulioModal
        cible={factureCible}
        onClose={() => setFactureCible(null)}
        onSaved={recharger}
        onPdf={(f) => telecharger(f)}
      />

      <PaiementModal
        open={!!paiementFacture}
        facture={paiementFacture}
        onClose={() => setPaiementFacture(null)}
        onSaved={recharger}
      />
    </div>
  )
}
