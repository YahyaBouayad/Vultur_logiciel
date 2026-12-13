import { useEffect, useMemo, useState } from 'react'
import { Table, Button, Input, Select, Modal, Form, message, Typography } from 'antd'
import { PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import api from '../../api/axios'
import PageEnTete from '../PageEnTete'
import RowActions from '../RowActions'
import useActionUrl from '../../hooks/useActionUrl'
import usePersistentState from '../../hooks/usePersistentState'
import TiersFiche from './TiersFiche'
import { filtrerTiers } from './tiersUtils'
import { COULEURS } from '../../theme'

const { Text } = Typography

// ─────────────────────────────────────────────────────────────────────────────
// Page liste commune aux Clients et aux Fournisseurs :
//   en-tête (titre + « Nouveau … ») → recherche (non mémorisée) + filtre type (mémorisé) → tableau
//   clic sur une ligne → fiche (TiersFiche) ; actions de ligne via RowActions
//   formulaire Ajouter / Modifier (champs communs + champs propres à chaque page)
//   URL : ?ouvrir=<id> ouvre la fiche, ?nouveau=1 ouvre le formulaire (useActionUrl)
//
// Toute la configuration propre à chaque page est passée dans `config` (voir Clients.jsx).
// ─────────────────────────────────────────────────────────────────────────────

export default function TiersPage({ config }) {
  const navigate = useNavigate()
  const [form] = Form.useForm()

  const [liste, setListe]     = useState([])
  const [charge, setCharge]   = useState(false)
  const [version, setVersion] = useState(0)

  // La recherche texte n'est pas mémorisée (comme sur les autres pages) : un ancien texte
  // resté actif cacherait des fiches sans que l'utilisateur comprenne pourquoi
  const [recherche, setRecherche]   = useState('')
  const [filtreType, setFiltreType] = usePersistentState(`${config.cle}:type`, 'tous')

  const [modalOpen, setModalOpen]     = useState(false)
  const [enEdition, setEnEdition]     = useState(null)
  const [formLoading, setFormLoading] = useState(false)

  // Fiche : id + copie (la copie sert tant que la liste n'est pas rechargée)
  const [fiche, setFiche] = useState(null) // { id, copie, onglet, ouverture }

  const recharger = () => setVersion(v => v + 1)

  useEffect(() => {
    let actif = true
    api.get(config.endpoint)
      .then(r => { if (actif) setListe(r.data || []) })
      .catch(e => { if (actif) message.error(e.response?.data?.detail || 'Erreur de chargement') })
      .finally(() => { if (actif) setCharge(true) })
    return () => { actif = false }
  }, [config.endpoint, version])

  const typeValeur = Form.useWatch(config.champType, form)
  const sansIce = config.sansIce(typeValeur)

  const filtres = useMemo(() => {
    const parType = filtreType === 'tous' || !config.filtreType
      ? liste
      : liste.filter(t => config.filtreType.tester(t, filtreType))
    return filtrerTiers(parType, recherche, config.champsRecherche)
  }, [liste, recherche, filtreType, config])

  /* ─── Actions ─────────────────────────────────────────── */
  const ouvrirFiche = (record, onglet) => {
    setFiche(f => ({ id: record.id, copie: record, onglet: onglet || null, ouverture: (f?.ouverture || 0) + 1 }))
  }
  const fermerFiche = () => setFiche(f => (f ? { ...f, ouvert: false } : f))
  const ficheRecord = fiche ? (liste.find(t => t.id === fiche.id) || fiche.copie) : null
  const ficheOuverte = !!fiche && fiche.ouvert !== false

  const ouvrirAjout = (valeurs) => {
    setEnEdition(null)
    form.resetFields()
    form.setFieldsValue({ ...config.valeursInitiales, ...(valeurs || {}) })
    setModalOpen(true)
  }

  const ouvrirEdition = (record) => {
    setEnEdition(record)
    form.resetFields()
    form.setFieldsValue(record)
    setModalOpen(true)
  }

  const enregistrer = async (values) => {
    setFormLoading(true)
    const payload = config.preparerPayload(values)
    try {
      if (enEdition) {
        const res = await api.put(`${config.endpoint}/${enEdition.id}`, payload)
        message.success(config.messages.modifie(res.data?.nom || payload.nom))
      } else {
        const res = await api.post(config.endpoint, payload)
        message.success(config.messages.ajoute(res.data?.nom || payload.nom))
        // Ouvre directement la fiche du nouveau tiers : l'action suivante (nouveau BL, demande d'achat…) est à 1 clic
        if (res.data?.id) ouvrirFiche(res.data)
        setRecherche('') // le nouveau tiers reste visible dans la liste
      }
      setModalOpen(false)
      recharger()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setFormLoading(false)
    }
  }

  const supprimer = async (record) => {
    try {
      await api.delete(`${config.endpoint}/${record.id}`)
      message.success(config.messages.supprime(record.nom))
      if (fiche?.id === record.id) setFiche(null)
      recharger()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const ctx = { ouvrirFiche, modifier: ouvrirEdition, supprimer, navigate, recharger }

  /* ─── URL : ?ouvrir=<id>, ?nouveau=1 ─────────────────── */
  useActionUrl({
    pret: charge,
    onOuvrir: (id) => {
      const record = liste.find(t => t.id === id)
      if (record) ouvrirFiche(record)
      else message.warning(config.messages.introuvable)
    },
    onNouveau: () => ouvrirAjout(),
  })

  /* ─── Tableau ─────────────────────────────────────────── */
  const columns = [
    ...config.colonnes(ctx),
    {
      title: 'Actions',
      key: 'actions',
      align: 'right',
      fixed: 'right',
      render: (_, record) => {
        const { principales = [], autres = [] } = config.actionsLigne(record, ctx)
        return <RowActions principales={principales} autres={autres} />
      },
    },
  ]

  return (
    <div>
      <PageEnTete
        titre={config.titre}
        sousTitre={config.sousTitre}
        actions={
          <Button type="primary" size="large" icon={<PlusOutlined />} onClick={() => ouvrirAjout()}>
            {config.libelleAjout}
          </Button>
        }
      />

      <div style={{ background: COULEURS.blanc, borderRadius: 20, padding: 20, border: `1px solid ${COULEURS.ligneDouce}` }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
          <Input
            prefix={<SearchOutlined style={{ color: COULEURS.texteSecond }} />}
            placeholder={config.placeholderRecherche}
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            style={{ maxWidth: 380, flex: '1 1 260px' }}
            allowClear
          />
          {config.filtreType && (
            <Select
              value={filtreType}
              onChange={setFiltreType}
              style={{ minWidth: 200 }}
              options={[{ value: 'tous', label: config.filtreType.libelleTous }, ...config.filtreType.options]}
            />
          )}
          {(recherche || filtreType !== 'tous') && (
            <Button onClick={() => { setRecherche(''); setFiltreType('tous') }}>Effacer les filtres</Button>
          )}
        </div>
        <Table
          columns={columns}
          dataSource={filtres}
          rowKey="id"
          loading={!charge}
          scroll={{ x: 'max-content' }}
          onRow={(record) => ({ onClick: () => ouvrirFiche(record), style: { cursor: 'pointer' } })}
          pagination={{ pageSize: 10, showTotal: config.totalTexte }}
          locale={{
            emptyText: liste.length === 0
              ? config.messages.aucun
              : <Text type="secondary">Aucun résultat pour ces filtres</Text>,
          }}
        />
      </div>

      {/* Formulaire Ajouter / Modifier — monté dès le départ (forceRender) : placé au-dessus de la fiche (zIndex), d'où « Modifier » l'ouvre aussi */}
      <Modal
        title={enEdition ? config.titreModal.modif : config.titreModal.ajout}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText={enEdition ? 'Enregistrer les modifications' : config.titreModal.okAjout}
        cancelText="Annuler"
        okButtonProps={{ size: 'large' }}
        cancelButtonProps={{ size: 'large' }}
        confirmLoading={formLoading}
        width={560}
        forceRender
        zIndex={1100}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={enregistrer}
          style={{ marginTop: 16 }}
          onValuesChange={(changes) => {
            if (config.champType in changes && config.sansIce(changes[config.champType])) {
              form.setFieldValue('ice', null)
            }
          }}
        >
          {config.renderChampType()}

          <Form.Item name="nom" label="Nom / Société" rules={[{ required: true, message: 'Nom requis' }]}>
            <Input placeholder={config.placeholders.nom} />
          </Form.Item>
          <Form.Item name="contact" label="Nom du contact">
            <Input placeholder={config.placeholders.contact} />
          </Form.Item>
          <Form.Item name="telephone" label="Téléphone">
            <Input placeholder={config.placeholders.telephone} />
          </Form.Item>
          <Form.Item name="mail" label="Email">
            <Input placeholder={config.placeholders.mail} />
          </Form.Item>
          <Form.Item name="adresse" label="Adresse">
            <Input placeholder={config.placeholders.adresse} />
          </Form.Item>
          {!sansIce && (
            <Form.Item name="ice" label="ICE" extra="Identifiant Commun de l'Entreprise (15 chiffres)">
              <Input placeholder="Ex : 001234567000012" maxLength={15} />
            </Form.Item>
          )}

          {config.renderChampsSupp?.(typeValeur)}
        </Form>
      </Modal>

      <TiersFiche
        open={ficheOuverte}
        record={ficheRecord}
        onClose={fermerFiche}
        ouverture={fiche?.ouverture}
        ongletInitial={fiche?.onglet || config.fiche.ongletParDefaut}
        largeur={config.fiche.largeur}
        icone={config.fiche.icone}
        sousTitre={config.fiche.sousTitre}
        coordonneesSupp={config.fiche.coordonneesSupp}
        boutons={(record, ficheCtx) => config.fiche.boutons(record, { ...ctx, ...ficheCtx })}
        boutonSupprimer={(record) => ({
          key: 'supprimer',
          label: 'Supprimer',
          danger: true,
          onClick: () => supprimer(record),
          confirm: config.confirmSuppression(record),
        })}
        onglets={(record, ficheCtx) => config.fiche.onglets(record, { ...ctx, ...ficheCtx })}
      />
    </div>
  )
}
