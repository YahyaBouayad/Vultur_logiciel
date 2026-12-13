import { Tag, Typography, Form, Input, Switch, Button, Space, Modal, message } from 'antd'
import {
  UserOutlined, BankOutlined, FileTextOutlined, CheckCircleOutlined, ClockCircleOutlined,
  RiseOutlined, FilePdfOutlined, CreditCardOutlined, PlusOutlined, EditOutlined,
  HistoryOutlined, DeleteOutlined, EyeOutlined,
} from '@ant-design/icons'
import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios'
import TiersPage from '../components/tiers/TiersPage'
import TiersHistorique from '../components/tiers/TiersHistorique'
import { totalLignes, formatDate } from '../components/tiers/tiersUtils'
import StatutPill from '../components/StatutPill'
import { COULEURS, TONS_STATUT } from '../theme'

const { Text } = Typography

const statutTon = { brouillon: 'neutre', envoyé: 'info', reçu: 'succes' }
const statutLabel = { brouillon: 'Brouillon', envoyé: 'Envoyé', reçu: 'Reçu' }

const vide = <Text type="secondary">—</Text>

const downloadPdf = async (bc) => {
  try {
    const res = await api.get(`/bons-commande/${bc.id}/pdf`)
    const link = document.createElement('a')
    link.href = `data:application/pdf;base64,${res.data.pdf_base64}`
    link.download = `BC-${String(bc.id).padStart(4, '0')}.pdf`
    link.click()
  } catch {
    message.error('Erreur lors du téléchargement du PDF')
  }
}

export default function Fournisseurs() {
  const [produits, setProduits] = useState([])
  const [ribFourn, setRibFourn] = useState(null)

  useEffect(() => {
    api.get('/produits').then(r => setProduits(r.data)).catch(() => {})
  }, [])

  // Index par id : évite une recherche linéaire par ligne de tableau
  const produitsById = useMemo(() => new Map(produits.map(p => [p.id, p])), [produits])
  const nomProduit = (id) => {
    const p = produitsById.get(id)
    return p ? `${p.reference} — ${p.nom}` : `Produit #${id}`
  }

  const nouvelleDemande = (f, ctx) => ctx.navigate(`/demandes-achat?nouveau=1&fournisseur=${f.id}`)

  const config = {
    cle: 'fournisseurs',
    endpoint: '/fournisseurs',
    titre: 'Fournisseurs',
    sousTitre: 'Cliquez sur un fournisseur pour voir sa fiche et ses bons de commande',
    libelleAjout: 'Nouveau fournisseur',
    placeholderRecherche: 'Rechercher : nom, contact, téléphone, email ou ICE…',
    champsRecherche: ['nom', 'contact', 'mail', 'telephone', 'ice'],
    totalTexte: (t) => `${t} fournisseur(s)`,
    filtreType: {
      libelleTous: 'Entreprises et particuliers',
      options: [
        { value: 'entreprise', label: 'Entreprises' },
        { value: 'particulier', label: 'Particuliers' },
      ],
      tester: (f, v) => (v === 'particulier' ? !!f.particulier : !f.particulier),
    },
    messages: {
      ajoute:     (nom) => `Fournisseur « ${nom} » ajouté`,
      modifie:    (nom) => `Fournisseur « ${nom} » modifié`,
      supprime:   (nom) => `Fournisseur « ${nom} » supprimé`,
      introuvable: 'Ce fournisseur est introuvable (il a peut-être été supprimé)',
      aucun:      'Aucun fournisseur enregistré',
    },
    titreModal: { ajout: 'Nouveau fournisseur', modif: 'Modifier le fournisseur', okAjout: 'Ajouter le fournisseur' },
    confirmSuppression: (f) => ({
      titre: `Supprimer le fournisseur « ${f.nom} » ?`,
      texte: 'Il disparaîtra de la liste des fournisseurs. Cette action ne peut pas être annulée.',
      okText: 'Oui, supprimer',
    }),

    /* ─── Formulaire ─── */
    champType: 'particulier',
    sansIce: (particulier) => !!particulier,
    valeursInitiales: { particulier: false },
    placeholders: {
      nom: 'Ex : Fournisseur Atlas',
      contact: 'Ex : Ahmed Benali',
      telephone: 'Ex : +212 5 00 00 00 00',
      mail: 'Ex : contact@fournisseur.ma',
      adresse: 'Ex : Zone industrielle, Casablanca',
    },
    renderChampType: () => (
      <Form.Item
        name="particulier" label="Type" valuePropName="checked" initialValue={false}
        extra="Un particulier (personne physique) n'a pas d'ICE"
      >
        <Switch checkedChildren="Particulier" unCheckedChildren="Entreprise" />
      </Form.Item>
    ),
    renderChampsSupp: () => (
      <Form.Item name="rib" label="RIB bancaire">
        <Input placeholder="Ex : 011 780 0001234567890123 45" />
      </Form.Item>
    ),
    preparerPayload: (values) => {
      const payload = { ...values, particulier: values.particulier ?? false }
      if (payload.particulier) payload.ice = null
      return payload
    },

    /* ─── Tableau ─── */
    colonnes: () => [
      {
        title: 'Type', dataIndex: 'particulier', key: 'particulier', width: 120,
        render: (v) => v
          ? <Tag icon={<UserOutlined />} color="blue">Particulier</Tag>
          : <Tag icon={<BankOutlined />} color="geekblue">Entreprise</Tag>,
      },
      { title: 'Nom / Société', dataIndex: 'nom', key: 'nom', render: (v) => <Text strong>{v}</Text> },
      { title: 'Contact', dataIndex: 'contact', key: 'contact', render: (v) => v || vide },
      { title: 'Téléphone', dataIndex: 'telephone', key: 'telephone', render: (v) => v || vide },
      { title: 'Email', dataIndex: 'mail', key: 'mail', render: (v) => v || vide },
      { title: 'ICE', dataIndex: 'ice', key: 'ice', render: (v) => v ? <Text code>{v}</Text> : vide },
      {
        title: 'RIB', key: 'rib', width: 110,
        render: (_, f) => f.rib ? <Tag icon={<CreditCardOutlined />} color="default">Renseigné</Tag> : vide,
      },
    ],
    actionsLigne: (f, ctx) => ({
      principales: [
        { key: 'da', label: 'Demande d\'achat', icon: <PlusOutlined />, onClick: () => nouvelleDemande(f, ctx) },
        { key: 'modifier', label: 'Modifier', icon: <EditOutlined />, onClick: () => ctx.modifier(f) },
      ],
      autres: [
        { key: 'fiche', label: 'Voir la fiche et l\'historique des achats', icon: <HistoryOutlined />, onClick: () => ctx.ouvrirFiche(f) },
        f.rib && { key: 'rib', label: 'Afficher le RIB', icon: <CreditCardOutlined />, onClick: () => setRibFourn(f) },
        {
          key: 'supprimer', label: 'Supprimer', icon: <DeleteOutlined />, danger: true,
          onClick: () => ctx.supprimer(f), confirm: config.confirmSuppression(f),
        },
      ],
    }),

    /* ─── Fiche ─── */
    fiche: {
      largeur: 800,
      ongletParDefaut: 'bc',
      icone: (f) => (f.particulier ? <UserOutlined /> : <BankOutlined />),
      sousTitre: (f) => `${f.particulier ? 'Particulier' : 'Entreprise'}${f.ice ? ` · ICE ${f.ice}` : ''}`,
      coordonneesSupp: (f) => [
        f.rib && {
          key: 'rib', large: true, icone: <CreditCardOutlined />, libelle: 'RIB',
          valeur: <Text code copyable style={{ letterSpacing: 0.5 }}>{f.rib}</Text>,
        },
      ],
      boutons: (f, ctx) => [
        { key: 'da', label: 'Nouvelle demande d\'achat', icon: <PlusOutlined />, primary: true, onClick: () => nouvelleDemande(f, ctx) },
        { key: 'modifier', label: 'Modifier', icon: <EditOutlined />, onClick: () => ctx.modifier(f) },
        f.rib && { key: 'rib', label: 'Afficher le RIB en grand', icon: <CreditCardOutlined />, onClick: () => setRibFourn(f) },
      ],
      onglets: (f, ctx) => [
        {
          key: 'bc',
          label: 'Bons de commande',
          children: (
            <TiersHistorique
              charger={() => api.get('/bons-commande', { params: { fournisseur_id: f.id } }).then(r => r.data || [])}
              statutFini="reçu"
              nomProduit={nomProduit}
              titre="Historique des bons de commande"
              texteEnAttente={(m) => `${m.toFixed(2)} MAD en attente de réception`}
              vide="Aucun bon de commande pour ce fournisseur"
              kpis={(s) => [
                { titre: 'Total BC', valeur: s.total, couleur: COULEURS.bleu, icone: <FileTextOutlined /> },
                { titre: 'Reçus', valeur: s.finis, couleur: TONS_STATUT.succes.couleur, icone: <CheckCircleOutlined /> },
                { titre: 'En cours', valeur: s.enCours, couleur: TONS_STATUT.alerte.couleur, icone: <ClockCircleOutlined /> },
                { titre: 'Total acheté (HT)', valeur: s.montantFini.toFixed(0), suffix: 'MAD', couleur: COULEURS.bleu, icone: <RiseOutlined /> },
              ]}
              colonnes={[
                { title: 'N°', dataIndex: 'id', width: 70, render: v => <Text code>#{v}</Text> },
                { title: 'Date', dataIndex: 'date', width: 110, render: formatDate },
                { title: 'Articles', dataIndex: 'lignes', width: 80, render: v => <Text type="secondary">{v.length} art.</Text> },
                {
                  title: 'Total HT', key: 'total', width: 140,
                  render: (_, r) => <Text strong>{totalLignes(r).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} MAD</Text>,
                },
                { title: 'Statut', dataIndex: 'statut', width: 110, render: v => <StatutPill ton={statutTon[v] || 'neutre'} taille="petit">{statutLabel[v] || v}</StatutPill> },
                {
                  title: '', key: 'actions', align: 'right',
                  render: (_, bc) => (
                    <Space size={6}>
                      <Button size="small" icon={<EyeOutlined />} onClick={() => ctx.navigate(`/achats?ouvrir=${bc.id}`)}>
                        Ouvrir
                      </Button>
                      {bc.has_pdf && (
                        <Button size="small" icon={<FilePdfOutlined />} style={{ color: TONS_STATUT.danger.couleur, borderColor: '#f3c1bb' }}
                          onClick={() => downloadPdf(bc)}>
                          PDF
                        </Button>
                      )}
                    </Space>
                  ),
                },
              ]}
            />
          ),
        },
      ],
    },
  }

  return (
    <>
      <TiersPage config={config} />

      {/* RIB en grand (lecture / dictée au téléphone) */}
      <Modal
        zIndex={1100}
        title={<Space><CreditCardOutlined style={{ color: COULEURS.texteSecond }} />RIB bancaire — {ribFourn?.nom}</Space>}
        open={!!ribFourn}
        onCancel={() => setRibFourn(null)}
        footer={<Button size="large" onClick={() => setRibFourn(null)}>Fermer</Button>}
        width={460}
      >
        {ribFourn?.rib && (
          <div style={{ background: COULEURS.bleuTeinte, border: `1px solid ${COULEURS.bleuBordure}`, borderRadius: 16, padding: '16px 20px', textAlign: 'center' }}>
            <Text type="secondary" style={{ fontSize: 15, display: 'block', marginBottom: 8 }}>Relevé d'Identité Bancaire</Text>
            <Text copyable style={{ fontFamily: 'monospace', fontSize: 20, fontWeight: 700, letterSpacing: 1.5, color: COULEURS.graphite }}>
              {ribFourn.rib}
            </Text>
          </div>
        )}
      </Modal>
    </>
  )
}
