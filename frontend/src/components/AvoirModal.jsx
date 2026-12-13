import { useEffect, useMemo, useState } from 'react'
import {
  Modal, Form, DatePicker, Select, Radio, InputNumber, Input, Typography, Space, Spin, Alert, Tag, message,
} from 'antd'
import { FileProtectOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../api/axios'
import { useImpayes } from '../context/ImpayesContext'
import { COULEURS, POLICE_TITRE } from '../theme'

const { Text } = Typography

// Fenêtre unique de création d'un avoir — reprise de la modale de Factures.jsx :
// saisie HT ou TTC (convertie côté serveur avec le taux figé de la facture), aperçu
// HT / TVA / TTC et « disponible » TTC = TTC facture − Σ avoirs TTC − Σ paiements.
// POST /factures/{id}/avoirs { date, montant, saisie_ttc, motif, notes }.
// Le serveur reste seul juge du plafond (il refuse un avoir supérieur au solde disponible).
//
// Props : { open, facture, onClose, onSaved }
//   facture : { id, … } ou null → sélecteur de facture non annulée (recherche par numéro / client).
//   onSaved(avoirCree, facture) est appelé après la création (la page recharge ses données).

const MOTIFS = [
  { value: 'annulation', label: 'Annulation de facture' },
  { value: 'retour',     label: 'Retour marchandise' },
  { value: 'commercial', label: 'Geste commercial' },
]

// Arrondi au centime, identique au serveur (utils/calculs.py : arrondi)
const arrondi = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100
const fmt = (n) => Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const normaliser = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

// Mêmes calculs que montantsSelected() de Factures.jsx : Σ des montant_ttc renvoyés par l'API
// pour chaque avoir (aucun recalcul HT → TTC), arrondis identiques au serveur.
function calculerMontants(facture, avoirs, paiements) {
  const ttc       = facture?.montant_ttc || 0
  const avoirsHT  = arrondi(avoirs.reduce((s, a) => s + Number(a.montant_ht || 0), 0))
  const avoirsTTC = arrondi(avoirs.reduce((s, a) => s + Number(a.montant_ttc || 0), 0))
  const net       = Math.max(0, arrondi(ttc - avoirsTTC))
  const paye      = arrondi(paiements.reduce((s, p) => s + Number(p.montant), 0))
  return { ttc, avoirsHT, avoirsTTC, net, paye, solde: Math.max(0, arrondi(net - paye)) }
}

export default function AvoirModal({ open, facture, onClose, onSaved }) {
  const [form] = Form.useForm()
  const { refresh: refreshImpayes } = useImpayes()
  const [submitting, setSubmitting] = useState(false)

  // Sélecteur (quand aucune facture n'est fournie)
  const [choixId, setChoixId] = useState(null)
  const [liste, setListe] = useState(null) // { factures, clients }

  // Détail de la facture visée : { id, facture, avoirs, paiements }
  const [detail, setDetail] = useState(null)

  const avecSelecteur = !facture
  const factureId = facture?.id ?? choixId ?? null

  // Liste des factures non annulées (émises et payées) + noms des clients
  useEffect(() => {
    if (!open || !avecSelecteur) return
    let annule = false
    Promise.all([
      api.get('/factures', { params: { statut: 'émise', limit: 1000 } }),
      api.get('/factures', { params: { statut: 'payée', limit: 1000 } }),
      api.get('/clients'),
    ])
      .then(([em, pa, cl]) => {
        if (annule) return
        setListe({ factures: [...em.data.items, ...pa.data.items], clients: cl.data })
      })
      .catch(() => { if (!annule) message.error('Impossible de charger la liste des factures') })
    return () => { annule = true }
  }, [open, avecSelecteur])

  // Facture, avoirs et paiements de la facture visée (rechargés à chaque ouverture)
  useEffect(() => {
    if (!open || factureId == null) return
    let annule = false
    Promise.all([
      api.get(`/factures/${factureId}`),
      api.get(`/factures/${factureId}/avoirs`),
      api.get(`/factures/${factureId}/paiements`),
    ])
      .then(([f, av, pa]) => {
        if (!annule) setDetail({ id: factureId, facture: f.data, avoirs: av.data, paiements: pa.data })
      })
      .catch((e) => { if (!annule) message.error(e.response?.data?.detail || 'Impossible de charger la facture') })
    return () => { annule = true }
  }, [open, factureId])

  const courant = detail && detail.id === factureId && open ? detail : null
  const fact = courant?.facture
  const montants = useMemo(
    () => (courant ? calculerMontants(courant.facture, courant.avoirs, courant.paiements) : null),
    [courant],
  )
  const taux    = Number(fact?.taux_tva) || 0
  const versHT  = (ttc) => ttc / (1 + taux / 100)
  const versTTC = (ht)  => ht * (1 + taux / 100)
  const annulee = fact?.statut === 'annulée'
  const rienDisponible = !!montants && montants.solde <= 0.01
  const peutEmettre = !!montants && !annulee && !rienDisponible

  // Préremplissage (saisie HT par défaut : solde disponible ramené en HT), une fois par facture chargée
  useEffect(() => {
    if (!montants) return
    const t = Number(courant?.facture?.taux_tva) || 0
    form.setFieldsValue({
      date: dayjs(), saisie_ttc: false, motif: 'annulation', notes: '',
      montant: +(montants.solde / (1 + t / 100)).toFixed(2),
    })
  }, [montants, courant, form])

  const optionsFactures = useMemo(() => {
    if (!liste) return []
    const noms = Object.fromEntries(liste.clients.map(c => [c.id, c.nom]))
    return liste.factures.map(f => {
      const client = noms[f.client_id] || `Client #${f.client_id}`
      return {
        value: f.id,
        recherche: normaliser(`${f.numero} ${client}`),
        label: (
          <span>
            <strong>{f.numero}</strong> — {client} — {fmt(f.montant_ttc)} MAD TTC
            {f.statut === 'payée' && <Tag color="success" style={{ marginLeft: 6 }}>Payée</Tag>}
          </span>
        ),
      }
    })
  }, [liste])

  const fermer = () => {
    if (submitting) return
    setChoixId(null)
    onClose?.()
  }

  // Bascule HT ↔ TTC : on convertit le montant déjà saisi pour garder la même valeur
  const onValuesChange = (changed, all) => {
    if (!('saisie_ttc' in changed) || all.montant == null) return
    const converti = changed.saisie_ttc ? versTTC(all.montant) : versHT(all.montant)
    form.setFieldsValue({ montant: +converti.toFixed(2) })
  }

  const submit = async (values) => {
    if (!fact || !peutEmettre) return
    setSubmitting(true)
    try {
      const r = await api.post(`/factures/${fact.id}/avoirs`, {
        date:       values.date.format('YYYY-MM-DD'),
        montant:    values.montant,
        saisie_ttc: values.saisie_ttc === true,
        motif:      values.motif,
        notes:      values.notes || null,
      })
      message.success(`Avoir ${r.data?.numero || ''} émis pour la facture ${fact.numero} (${fmt(r.data?.montant_ttc)} MAD TTC)`)
      form.resetFields()
      setChoixId(null)
      refreshImpayes?.()
      onSaved?.(r.data, fact)
      onClose?.()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setSubmitting(false)
    }
  }

  const chargementDetail = open && factureId != null && !courant

  return (
    <Modal
      zIndex={1100}
      title={
        <Space>
          <FileProtectOutlined style={{ color: COULEURS.bleu }} />
          Émettre un avoir{fact ? ` — ${fact.numero}` : ''}
        </Space>
      }
      open={open}
      onCancel={fermer}
      onOk={() => form.submit()}
      okText="Émettre l'avoir"
      cancelText="Annuler"
      okButtonProps={{ size: 'large', disabled: !peutEmettre, style: { height: 54, paddingInline: 24 } }}
      cancelButtonProps={{ size: 'large', style: { height: 54 } }}
      confirmLoading={submitting}
      mask={{ closable: !submitting }}
      width={520}
      forceRender
    >
      {avecSelecteur && (
        <div style={{ marginTop: 12, marginBottom: 16 }}>
          <Text strong style={{ display: 'block', marginBottom: 6, fontSize: 15 }}>
            1. Choisir la facture concernée
          </Text>
          <Select
            size="large"
            style={{ width: '100%' }}
            placeholder="Tapez un numéro de facture ou un nom de client"
            showSearch
            allowClear
            loading={!liste}
            value={choixId}
            onChange={(v) => setChoixId(v ?? null)}
            filterOption={(saisie, opt) => (opt?.recherche || '').includes(normaliser(saisie))}
            options={optionsFactures}
            notFoundContent={liste ? 'Aucune facture trouvée' : <Spin size="small" />}
          />
        </div>
      )}

      {chargementDetail && <div style={{ textAlign: 'center', padding: 16 }}><Spin /></div>}

      {fact && montants && (
        <div style={{ background: COULEURS.bleuTeinte, border: `1px solid ${COULEURS.bleuBordure}`, borderRadius: 16, padding: '14px 18px', marginBottom: 18 }}>
          <Text style={{ fontSize: 15 }}>
            Total facture : <Text strong style={{ fontSize: 15 }}>{fmt(montants.ttc)} MAD TTC</Text>
            {montants.avoirsTTC > 0 && <>{' · '}Avoirs déjà émis : <Text strong style={{ fontSize: 15 }}>{fmt(montants.avoirsTTC)} MAD TTC</Text></>}
            {montants.paye > 0 && <>{' · '}Déjà payé : <Text strong style={{ fontSize: 15 }}>{fmt(montants.paye)} MAD</Text></>}
          </Text>
          <div style={{ fontSize: 16, color: COULEURS.texteSecond, marginTop: 8 }}>Disponible pour un avoir</div>
          <div style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 26, color: COULEURS.graphite, lineHeight: 1.3 }}>
            {fmt(montants.solde)} MAD TTC
          </div>
        </div>
      )}

      {annulee && (
        <Alert type="error" showIcon style={{ marginBottom: 16 }}
          title="Cette facture est annulée : on ne peut pas lui faire d'avoir." />
      )}
      {!annulee && rienDisponible && (
        <Alert type="info" showIcon style={{ marginBottom: 16 }}
          title="Cette facture est déjà entièrement payée ou couverte par des avoirs : il ne reste rien à rembourser par un avoir." />
      )}

      <div style={{ display: fact && peutEmettre ? 'block' : 'none' }}>
        {avecSelecteur && (
          <Text strong style={{ display: 'block', marginBottom: 6, fontSize: 15 }}>2. Détails de l'avoir</Text>
        )}
        <Form form={form} layout="vertical" onFinish={submit} onValuesChange={onValuesChange} size="large">
          <Form.Item name="date" label="Date de l'avoir" rules={[{ required: true, message: 'Date requise' }]}>
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
          <Form.Item name="motif" label="Motif" rules={[{ required: true, message: 'Motif requis' }]}>
            <Select options={MOTIFS} />
          </Form.Item>
          <Form.Item name="saisie_ttc" label="Montant saisi en">
            <Radio.Group optionType="button" buttonStyle="solid" options={[
              { value: false, label: 'HT (hors taxes)' },
              { value: true,  label: 'TTC (taxes comprises)' },
            ]} />
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(a, b) => a.saisie_ttc !== b.saisie_ttc || a.montant !== b.montant}>
            {({ getFieldValue }) => {
              const saisieTTC = getFieldValue('saisie_ttc') === true
              const montant   = Number(getFieldValue('montant')) || 0
              const ht  = saisieTTC ? versHT(montant) : montant
              const ttc = saisieTTC ? montant : versTTC(montant)
              return (
                <Form.Item name="montant" label={<Text strong style={{ fontSize: 16 }}>{saisieTTC ? 'Montant TTC' : 'Montant HT'}</Text>}
                  extra={`Soit ${ht.toFixed(2)} HT · ${(ttc - ht).toFixed(2)} TVA (${taux}%) · ${ttc.toFixed(2)} TTC — disponible : ${(montants?.solde ?? 0).toFixed(2)} TTC`}
                  rules={[{ required: true, message: 'Montant requis' }, { type: 'number', min: 0.01, message: 'Montant invalide' }]}>
                  <InputNumber style={{ width: '100%', height: 52, fontSize: 18 }} min={0.01} step={0.01} precision={2} suffix="MAD" />
                </Form.Item>
              )
            }}
          </Form.Item>
          <Form.Item name="notes" label="Note interne (optionnelle)">
            <Input.TextArea rows={2} placeholder="Ex : Accord du client le …" />
          </Form.Item>
        </Form>
      </div>
    </Modal>
  )
}
