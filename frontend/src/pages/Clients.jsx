import { Tag, Typography, Form, Select, Button, Space } from 'antd'
import {
  UserOutlined, BankOutlined, FileTextOutlined, CheckCircleOutlined,
  ClockCircleOutlined, RiseOutlined, CopyOutlined, MedicineBoxOutlined, HeartOutlined,
  PlusOutlined, EditOutlined, DollarOutlined, HistoryOutlined, EyeOutlined, DeleteOutlined,
} from '@ant-design/icons'
import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios'
import TiersPage from '../components/tiers/TiersPage'
import TiersHistorique from '../components/tiers/TiersHistorique'
import ClientImpayes from '../components/tiers/ClientImpayes'
import PatientHulioChamps from '../components/PatientHulioChamps'
import PaiementModal from '../components/PaiementModal'
import { totalLignes, formatMontant, formatDate } from '../components/tiers/tiersUtils'
import StatutPill from '../components/StatutPill'
import { STATUT_BL } from '../utils/statuts'
import { COULEURS, TONS_STATUT } from '../theme'

const { Text } = Typography

const TYPE_CLIENT = {
  pharmacie:      { label: 'Pharmacie',       color: 'green',    icon: <MedicineBoxOutlined /> },
  parapharmacie:  { label: 'Parapharmacie',   color: 'cyan',     icon: <MedicineBoxOutlined /> },
  clinique:       { label: 'Clinique',        color: 'blue',     icon: <HeartOutlined /> },
  hopital:        { label: 'Hôpital',         color: 'red',      icon: <BankOutlined /> },
  grossiste:      { label: 'Grossiste',       color: 'orange',   icon: <BankOutlined /> },
  cabinet_medical:{ label: 'Cabinet médical', color: 'purple',   icon: <HeartOutlined /> },
  particulier:    { label: 'Particulier',     color: 'default',  icon: <UserOutlined /> },
  hulio:          { label: 'Hulio',           color: 'magenta',  icon: <UserOutlined /> },
}

const TypeTag = ({ type }) => {
  const cfg = TYPE_CLIENT[type] || { label: type || '—', color: 'default', icon: null }
  return <Tag icon={cfg.icon} color={cfg.color}>{cfg.label}</Tag>
}

// Personnes physiques : pas d'ICE
const SANS_ICE = ['particulier', 'hulio']

const TYPE_OPTIONS = Object.entries(TYPE_CLIENT).map(([value, { label }]) => ({ value, label }))

const vide = <Text type="secondary">—</Text>

export default function Clients() {
  const [produits, setProduits] = useState([])
  const [impayes, setImpayes]   = useState([])
  const [impCharge, setImpCharge] = useState(false)
  const [impVersion, setImpVersion] = useState(0)
  const [paiement, setPaiement] = useState(null) // facture impayée à encaisser

  useEffect(() => {
    api.get('/produits').then(r => setProduits(r.data)).catch(() => {})
  }, [])

  // Factures impayées (TTC, avoirs et paiements déduits par le serveur) : colonne « Reste à payer » + fiche
  useEffect(() => {
    let actif = true
    api.get('/factures/impayes')
      .then(r => { if (actif) setImpayes(r.data || []) })
      .catch(() => { if (actif) setImpayes([]) })
      .finally(() => { if (actif) setImpCharge(true) })
    return () => { actif = false }
  }, [impVersion])

  const impayesParClient = useMemo(() => {
    const m = new Map()
    for (const f of impayes) {
      const l = m.get(f.client_id) || []
      l.push(f)
      m.set(f.client_id, l)
    }
    return m
  }, [impayes])
  const impayesDe = (id) => impayesParClient.get(id) || []
  const resteDe = (id) => impayesDe(id).reduce((s, f) => s + Number(f.solde || 0), 0)

  // Index par id : évite une recherche linéaire par ligne de tableau
  const produitsById = useMemo(() => new Map(produits.map(p => [p.id, p])), [produits])
  const nomProduit = (id) => produitsById.get(id)?.nom || `Produit #${id}`

  const libelleImpayes = (id) => {
    const n = impayesDe(id).length
    return n > 0 ? `Factures impayées (${n})` : 'Factures impayées'
  }

  const config = {
    cle: 'clients',
    endpoint: '/clients',
    titre: 'Clients',
    sousTitre: 'Cliquez sur un client pour voir sa fiche, ses BL et ses factures impayées',
    libelleAjout: 'Nouveau client',
    placeholderRecherche: 'Rechercher : nom, contact, téléphone, email ou ICE…',
    champsRecherche: ['nom', 'contact', 'mail', 'telephone', 'ice'],
    totalTexte: (t) => `${t} client(s)`,
    filtreType: {
      libelleTous: 'Tous les types',
      options: TYPE_OPTIONS,
      tester: (c, v) => c.type_client === v,
    },
    messages: {
      ajoute:     (nom) => `Client « ${nom} » ajouté`,
      modifie:    (nom) => `Client « ${nom} » modifié`,
      supprime:   (nom) => `Client « ${nom} » supprimé`,
      introuvable: 'Ce client est introuvable (il a peut-être été supprimé)',
      aucun:      'Aucun client enregistré',
    },
    titreModal: { ajout: 'Nouveau client', modif: 'Modifier le client', okAjout: 'Ajouter le client' },
    confirmSuppression: (c) => ({
      titre: `Supprimer le client « ${c.nom} » ?`,
      texte: 'Il disparaîtra de la liste des clients. Cette action ne peut pas être annulée.',
      okText: 'Oui, supprimer',
    }),

    /* ─── Formulaire ─── */
    champType: 'type_client',
    sansIce: (type) => SANS_ICE.includes(type),
    valeursInitiales: { type_client: 'pharmacie' },
    placeholders: {
      nom: 'Ex : Pharmacie Centrale',
      contact: 'Ex : Dr. Alaoui',
      telephone: 'Ex : +212 6 00 00 00 00',
      mail: 'Ex : contact@pharmacie.ma',
      adresse: 'Ex : 12 avenue Hassan II, Casablanca',
    },
    renderChampType: () => (
      <Form.Item name="type_client" label="Type de client" rules={[{ required: true, message: 'Type requis' }]}>
        <Select options={TYPE_OPTIONS} placeholder="Sélectionner un type" />
      </Form.Item>
    ),
    renderChampsSupp: (type) => (type === 'hulio' ? <PatientHulioChamps mode="assurance" /> : null),
    preparerPayload: (values) => {
      const payload = { ...values }
      if (SANS_ICE.includes(payload.type_client)) payload.ice = null
      if (payload.type_client !== 'hulio') {
        payload.nom_assure = null
        payload.immatriculation = null
        payload.numero_prise_en_charge = null
      }
      return payload
    },

    /* ─── Tableau ─── */
    colonnes: () => [
      { title: 'Type', dataIndex: 'type_client', key: 'type_client', width: 130, render: (v) => <TypeTag type={v} /> },
      { title: 'Nom / Société', dataIndex: 'nom', key: 'nom', render: (v) => <Text strong>{v}</Text> },
      { title: 'Contact', dataIndex: 'contact', key: 'contact', render: (v) => v || vide },
      { title: 'Téléphone', dataIndex: 'telephone', key: 'telephone', render: (v) => v || vide },
      { title: 'Email', dataIndex: 'mail', key: 'mail', render: (v) => v || vide },
      { title: 'ICE', dataIndex: 'ice', key: 'ice', render: (v) => v ? <Text code>{v}</Text> : vide },
      {
        title: 'Reste à payer',
        key: 'reste',
        align: 'right',
        render: (_, c) => {
          const reste = resteDe(c.id)
          return reste > 0.01 ? <Text strong style={{ color: TONS_STATUT.danger.couleur }}>{formatMontant(reste)}</Text> : vide
        },
      },
    ],
    actionsLigne: (c, ctx) => {
      const hulio = c.type_client === 'hulio'
      return {
        principales: [
          hulio
            ? { key: 'hulio', label: 'Suivi Hulio', icon: <MedicineBoxOutlined />, onClick: () => ctx.navigate(`/suivi-hulio?patient=${c.id}`) }
            : { key: 'bl', label: 'Nouveau BL', icon: <PlusOutlined />, onClick: () => ctx.navigate(`/bons-livraison?nouveau=1&client=${c.id}`) },
          { key: 'modifier', label: 'Modifier', icon: <EditOutlined />, onClick: () => ctx.modifier(c) },
        ],
        autres: [
          { key: 'fiche', label: 'Voir la fiche et l\'historique', icon: <HistoryOutlined />, onClick: () => ctx.ouvrirFiche(c, 'bl') },
          { key: 'impayes', label: libelleImpayes(c.id), icon: <DollarOutlined />, onClick: () => ctx.ouvrirFiche(c, 'impayes') },
          {
            key: 'supprimer', label: 'Supprimer', icon: <DeleteOutlined />, danger: true,
            onClick: () => ctx.supprimer(c), confirm: config.confirmSuppression(c),
          },
        ],
      }
    },

    /* ─── Fiche ─── */
    fiche: {
      largeur: 820,
      ongletParDefaut: 'bl',
      icone: (c) => TYPE_CLIENT[c.type_client]?.icon || <UserOutlined />,
      sousTitre: (c) => `${TYPE_CLIENT[c.type_client]?.label || '—'}${c.ice ? ` · ICE ${c.ice}` : ''}`,
      coordonneesSupp: (c) => c.type_client === 'hulio' ? [
        c.nom_assure && { key: 'assure', icone: <UserOutlined />, libelle: 'Assuré', valeur: <Text>{c.nom_assure}</Text> },
        c.immatriculation && { key: 'immat', icone: <FileTextOutlined />, libelle: 'Immatriculation', valeur: <Text>{c.immatriculation}</Text> },
        c.numero_prise_en_charge && { key: 'pec', icone: <FileTextOutlined />, libelle: 'Prise en charge', valeur: <Text>{c.numero_prise_en_charge}</Text> },
      ] : [],
      boutons: (c, ctx) => {
        const hulio = c.type_client === 'hulio'
        return [
          hulio
            ? { key: 'hulio', label: 'Ouvrir le suivi Hulio', icon: <MedicineBoxOutlined />, primary: true, onClick: () => ctx.navigate(`/suivi-hulio?patient=${c.id}`) }
            : { key: 'bl', label: 'Nouveau BL', icon: <PlusOutlined />, primary: true, onClick: () => ctx.navigate(`/bons-livraison?nouveau=1&client=${c.id}`) },
          { key: 'impayes', label: libelleImpayes(c.id), icon: <DollarOutlined />, onClick: () => ctx.setOnglet('impayes') },
          { key: 'modifier', label: 'Modifier', icon: <EditOutlined />, onClick: () => ctx.modifier(c) },
        ]
      },
      onglets: (c, ctx) => [
        {
          key: 'bl',
          label: 'Bons de livraison',
          children: (
            <TiersHistorique
              charger={() => api.get('/bons-livraison', { params: { client_id: c.id, limit: 10000 } }).then(r => r.data.items || [])}
              statutFini="livré"
              nomProduit={nomProduit}
              titre="Historique des bons de livraison"
              texteEnAttente={(m) => `${m.toFixed(2)} MAD en attente de livraison`}
              vide="Aucun bon de livraison pour ce client"
              kpis={(s) => [
                { titre: 'Total BL', valeur: s.total, couleur: COULEURS.bleu, icone: <FileTextOutlined /> },
                { titre: 'Livrés', valeur: s.finis, couleur: TONS_STATUT.succes.couleur, icone: <CheckCircleOutlined /> },
                { titre: 'En cours', valeur: s.enCours, couleur: TONS_STATUT.alerte.couleur, icone: <ClockCircleOutlined /> },
                { titre: 'CA réalisé (HT)', valeur: s.montantFini.toFixed(0), suffix: 'MAD', couleur: COULEURS.bleu, icone: <RiseOutlined /> },
              ]}
              colonnes={[
                { title: 'N°', dataIndex: 'id', width: 70, render: v => <Text code>#{v}</Text> },
                { title: 'Date', dataIndex: 'date', width: 110, render: formatDate },
                { title: 'Articles', dataIndex: 'lignes', width: 90, render: v => <Text type="secondary">{v.length} art.</Text> },
                {
                  title: 'Total HT', key: 'total', width: 130,
                  render: (_, r) => <Text strong>{totalLignes(r).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} MAD</Text>,
                },
                { title: 'Statut', dataIndex: 'statut', width: 105, render: v => <StatutPill ton={STATUT_BL[v]?.ton || 'neutre'} taille="petit">{STATUT_BL[v]?.libelle || v}</StatutPill> },
                {
                  title: '', key: 'actions', align: 'right',
                  render: (_, bl) => (
                    <Space size={6}>
                      <Button size="small" icon={<EyeOutlined />} onClick={() => ctx.navigate(`/bons-livraison?ouvrir=${bl.id}`)}>
                        Ouvrir
                      </Button>
                      <Button
                        size="small"
                        icon={<CopyOutlined />}
                        title="Créer un nouveau BL avec les mêmes produits"
                        onClick={() => ctx.navigate('/bons-livraison', {
                          state: {
                            duplicateBL: {
                              client_id: bl.client_id,
                              notes: bl.notes || '',
                              lignes: bl.lignes.map(l => ({
                                produit_id:    l.produit_id,
                                quantite:      l.quantite,
                                prix_unitaire: Number(l.prix_unitaire),
                                remise:        Number(l.remise || 0),
                              })),
                            },
                          },
                        })}
                      >
                        Refaire ce BL
                      </Button>
                    </Space>
                  ),
                },
              ]}
            />
          ),
        },
        {
          key: 'impayes',
          label: libelleImpayes(c.id),
          children: (
            <ClientImpayes
              impayes={impayesDe(c.id)}
              chargement={!impCharge}
              onEncaisser={(f) => setPaiement(f)}
              onVoir={(f) => ctx.navigate(`/factures?ouvrir=${f.id}`)}
            />
          ),
        },
      ],
    },
  }

  return (
    <>
      <TiersPage config={config} />
      <PaiementModal
        open={!!paiement}
        facture={paiement && { id: paiement.id, numero: paiement.numero, solde: paiement.solde, montant_ttc: paiement.montant_ttc, type_facture: paiement.type_facture }}
        onClose={() => setPaiement(null)}
        onSaved={() => setImpVersion(v => v + 1)}
      />
    </>
  )
}
