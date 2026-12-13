import { useEffect, useMemo, useState } from 'react'
import { Modal, Form, DatePicker, Select, InputNumber, Input, Typography, Space, Spin, message } from 'antd'
import { CreditCardOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../api/axios'
import { useImpayes } from '../context/ImpayesContext'
import { useSettings } from '../context/SettingsContext'
import { COULEURS, POLICE_TITRE } from '../theme'

const { Text } = Typography

// Fenêtre unique d'enregistrement d'un paiement sur une facture (montants en TTC).
// Reprend la saisie de Factures.jsx / SuiviPaiements.jsx : POST /factures/{id}/paiements
// { date, montant, mode, notes }, prérempli avec le solde TTC ; le serveur reste seul juge
// du plafond (il refuse un montant supérieur au solde restant).
//
// Facture Hulio : un % peut être retenu à l'encaissement (prélevé avant versement). Le montant
// saisi solde la facture ; seule la part montant × (1 − %/100) est réellement encaissée.
// Le % proposé vient de Paramètres > Officine (retenueHulio) et reste modifiable.
//
// Props : { open, facture, onClose, onSaved }
//   facture : { id, numero, solde, montant_ttc, type_facture } — les lignes de /suivi-paiements
//             ({ facture_id, facture_numero, … }) sont aussi acceptées.
//   onSaved(paiementCree, facture) est appelé après l'enregistrement (la page recharge ses données).

const MODES_PAIEMENT = [
  { value: 'virement', label: 'Virement bancaire' },
  { value: 'chèque',   label: 'Chèque' },
  { value: 'espèces',  label: 'Espèces' },
  { value: 'carte',    label: 'Carte bancaire' },
]

// Arrondi au centime, identique au serveur (utils/calculs.py : arrondi)
const arrondi = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100
const fmt = (n) => Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Solde TTC calculé comme dans Factures.jsx quand la facture fournie ne le porte pas :
// TTC facture − Σ avoirs TTC (renvoyés par l'API) − Σ paiements
async function chargerSolde(id) {
  const [f, av, pa] = await Promise.all([
    api.get(`/factures/${id}`),
    api.get(`/factures/${id}/avoirs`),
    api.get(`/factures/${id}/paiements`),
  ])
  const type_facture = f.data.type_facture
  if (f.data.statut === 'payée') return { solde: 0, montant_ttc: f.data.montant_ttc, type_facture }
  const avoirsTTC = arrondi(av.data.reduce((s, a) => s + Number(a.montant_ttc || 0), 0))
  const net  = Math.max(0, arrondi((f.data.montant_ttc || 0) - avoirsTTC))
  const paye = arrondi(pa.data.reduce((s, p) => s + Number(p.montant), 0))
  return { solde: Math.max(0, arrondi(net - paye)), montant_ttc: f.data.montant_ttc, type_facture }
}

export default function PaiementModal({ open, facture, onClose, onSaved }) {
  const [form] = Form.useForm()
  const [submitting, setSubmitting] = useState(false)
  const [charge, setCharge] = useState(null) // { id, solde, montant_ttc } lu depuis l'API
  const { refresh: refreshImpayes } = useImpayes()
  const { settings } = useSettings()

  const id     = facture?.id ?? facture?.facture_id
  const numero = facture?.numero ?? facture?.facture_numero
  const soldeFourni = facture?.solde
  // « Total » = TTC de la facture (avant avoirs) partout ; les lignes de /suivi-paiements
  // portent le net dans montant_ttc et le brut dans montant_brut_ttc
  const ttcFourni   = facture?.montant_brut_ttc ?? facture?.montant_ttc
  const aCharger    = open && id != null && soldeFourni == null

  // Solde fourni par la page ; sinon recalculé depuis l'API (comme Factures.jsx)
  const montants = useMemo(() => {
    if (soldeFourni != null) return { solde: Number(soldeFourni), montant_ttc: ttcFourni }
    return charge && charge.id === id ? charge : null
  }, [soldeFourni, ttcFourni, charge, id])
  const chargement = aCharger && !montants
  const estHulio = (facture?.type_facture ?? montants?.type_facture) === 'hulio'
  const retenueProposee = Number(settings?.retenueHulio) || 0

  useEffect(() => {
    if (!aCharger) return
    let annule = false
    chargerSolde(id)
      .then(m => { if (!annule) setCharge({ id, ...m }) })
      .catch(() => { if (!annule) message.error('Impossible de lire le solde de la facture') })
    return () => { annule = true }
  }, [aCharger, id])

  // Préremplissage dès que le solde est connu
  useEffect(() => {
    if (!open || !montants) return
    form.setFieldsValue({
      date: dayjs(), mode: 'virement', montant: +Number(montants.solde).toFixed(2), notes: '',
      taux_retenue: estHulio ? retenueProposee : 0,
    })
  }, [open, montants, form, estHulio, retenueProposee])

  const fermer = () => {
    if (submitting) return
    setCharge(null) // le solde sera relu à la prochaine ouverture (évite un ancien solde)
    onClose?.()
  }

  const submit = async (values) => {
    if (id == null) return
    setSubmitting(true)
    try {
      const r = await api.post(`/factures/${id}/paiements`, {
        date:    values.date.format('YYYY-MM-DD'),
        montant: values.montant,
        mode:    values.mode,
        notes:   values.notes || null,
        ...(estHulio && values.taux_retenue > 0 ? { taux_retenue: values.taux_retenue } : {}),
      })
      const solde = Number(montants?.solde ?? 0)
      const reste = arrondi(solde - Number(values.montant))
      const retenue = Number(r.data.retenue) || 0
      if (retenue > 0) message.info(`Retenue de ${fmt(retenue)} MAD : montant réellement encaissé ${fmt(Number(values.montant) - retenue)} MAD`)
      message.success(reste <= 0.01
        ? `Paiement de ${fmt(values.montant)} MAD enregistré — la facture${numero ? ` ${numero}` : ''} est entièrement réglée`
        : `Paiement de ${fmt(values.montant)} MAD enregistré${numero ? ` pour la facture ${numero}` : ''} — reste à payer : ${fmt(reste)} MAD`)
      form.resetFields()
      setCharge(null)
      refreshImpayes?.()
      onSaved?.(r.data, facture)
      onClose?.()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      zIndex={1100}
      title={
        <Space>
          <CreditCardOutlined style={{ color: COULEURS.bleu }} />
          Enregistrer un paiement{numero ? ` — ${numero}` : ''}
        </Space>
      }
      open={open}
      onCancel={fermer}
      onOk={() => form.submit()}
      okText="Enregistrer le paiement"
      cancelText="Annuler"
      okButtonProps={{ size: 'large', disabled: !montants, style: { height: 54, paddingInline: 24 } }}
      cancelButtonProps={{ size: 'large', style: { height: 54 } }}
      confirmLoading={submitting}
      mask={{ closable: !submitting }}
      width={480}
      forceRender
    >
      {chargement && <div style={{ textAlign: 'center', padding: 16 }}><Spin /></div>}
      {montants && (
        <div style={{ background: COULEURS.bleuTeinte, border: `1px solid ${COULEURS.bleuBordure}`, borderRadius: 16, padding: '14px 18px', marginBottom: 18 }}>
          <div style={{ fontSize: 16, color: COULEURS.texteSecond }}>Reste à payer</div>
          <div style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 26, color: COULEURS.graphite, lineHeight: 1.3 }}>
            {fmt(montants.solde)} MAD TTC
          </div>
          {montants.montant_ttc != null && (
            <div style={{ fontSize: 15, color: COULEURS.texteSecond, marginTop: 2 }}>
              Total de la facture : <Text strong style={{ fontSize: 15 }}>{fmt(montants.montant_ttc)} MAD TTC</Text>
            </div>
          )}
        </div>
      )}
      <Form form={form} layout="vertical" onFinish={submit} size="large">
        <Form.Item name="date" label="Date du paiement" rules={[{ required: true, message: 'Date requise' }]}>
          <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
        </Form.Item>
        <Form.Item name="mode" label="Mode de paiement" rules={[{ required: true, message: 'Mode requis' }]}>
          <Select options={MODES_PAIEMENT} />
        </Form.Item>
        <Form.Item noStyle shouldUpdate={(a, b) => a.montant !== b.montant}>
          {({ getFieldValue }) => {
            const m = Number(getFieldValue('montant')) || 0
            const depasse = montants && m > Number(montants.solde) + 0.01
            return (
              <Form.Item
                name="montant"
                label={<Text strong style={{ fontSize: 16 }}>{estHulio ? 'Montant réglé sur la facture (TTC)' : 'Montant reçu (TTC)'}</Text>}
                rules={[{ required: true, message: 'Montant requis' }, { type: 'number', min: 0.01, message: 'Montant invalide' }]}
                extra={depasse
                  ? <Text type="danger">Ce montant dépasse le reste à payer ({fmt(montants.solde)} MAD) : il sera refusé.</Text>
                  : 'Prérempli avec le reste à payer. Modifiez-le pour un paiement partiel.'}
              >
                <InputNumber style={{ width: '100%', height: 52, fontSize: 18 }} min={0.01} step={0.01} precision={2} suffix="MAD" />
              </Form.Item>
            )
          }}
        </Form.Item>
        {estHulio && (
          <Form.Item noStyle shouldUpdate={(a, b) => a.montant !== b.montant || a.taux_retenue !== b.taux_retenue}>
            {({ getFieldValue }) => {
              const m = Number(getFieldValue('montant')) || 0
              const taux = Number(getFieldValue('taux_retenue')) || 0
              const retenue = arrondi(m * taux / 100)
              return (
                <>
                  <Form.Item
                    name="taux_retenue"
                    label={<Text strong style={{ fontSize: 16 }}>Pourcentage retenu</Text>}
                    extra="Part de la facture prélevée avant de vous être versée. Mettez 0 s'il n'y a pas de retenue."
                    rules={[{ type: 'number', min: 0, max: 99.99, message: 'Entre 0 et 100 %' }]}
                  >
                    <InputNumber style={{ width: '100%', height: 52, fontSize: 18 }} min={0} max={99.99} step={0.5} precision={2} suffix="%" />
                  </Form.Item>
                  {taux > 0 && m > 0 && (
                    <div style={{ background: COULEURS.bleuTeinte, border: `1px solid ${COULEURS.bleuBordure}`, borderRadius: 16, padding: '12px 18px', marginBottom: 18, fontSize: 16 }}>
                      <div>Retenue ({fmt(taux)} %) : <Text strong style={{ fontSize: 16 }}>− {fmt(retenue)} MAD</Text></div>
                      <div>Montant réellement encaissé : <Text strong style={{ fontSize: 18 }}>{fmt(m - retenue)} MAD</Text></div>
                    </div>
                  )}
                </>
              )
            }}
          </Form.Item>
        )}
        <Form.Item name="notes" label="Note interne (optionnelle)">
          <Input.TextArea rows={2} placeholder="Référence virement, n° chèque…" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
