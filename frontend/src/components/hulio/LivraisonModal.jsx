import { useEffect, useState } from 'react'
import { Modal, Form, DatePicker, InputNumber, Input, Typography, message } from 'antd'
import dayjs from 'dayjs'
import api from '../../api/axios'
import { fmt, iso } from './hulioUtils'

const { Text } = Typography

// Fenêtre unique pour une livraison Hulio :
//   mode 'livrer' → marquer livrée (le stock baisse), mode 'edit' → modifier / reporter, mode 'add' → ajouter
// cible : { mode, livraison?, traitement? }
export default function LivraisonModal({ cible, onClose, onSaved }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const mode = cible?.mode

  useEffect(() => {
    if (!cible) return
    form.resetFields()
    if (cible.mode === 'livrer') form.setFieldsValue({ date_livraison: dayjs() })
    else if (cible.mode === 'edit') {
      const l = cible.livraison
      form.setFieldsValue({
        date_prevue: dayjs(l.date_prevue),
        date_rappel: l.date_rappel ? dayjs(l.date_rappel) : null,
        nombre_boites: l.nombre_boites,
        notes: l.notes,
      })
    } else form.setFieldsValue({ date_prevue: dayjs(), date_rappel: null, nombre_boites: 1 })
  }, [cible, form])

  const save = async (values) => {
    setSaving(true)
    try {
      if (mode === 'livrer') {
        await api.post(`/hulio/livraisons/${cible.livraison.id}/livrer`, { date_livraison: iso(values.date_livraison) })
        const n = cible.livraison.nombre_boites
        message.success(`Livraison enregistrée : ${n} boîte(s) retirée(s) du stock`)
      } else {
        const payload = {
          date_prevue: iso(values.date_prevue),
          date_rappel: iso(values.date_rappel),
          nombre_boites: values.nombre_boites,
          notes: values.notes || null,
        }
        if (mode === 'edit') {
          await api.put(`/hulio/livraisons/${cible.livraison.id}`, payload)
          message.success(`Livraison modifiée : prévue le ${fmt(payload.date_prevue)}`)
        } else {
          await api.post(`/hulio/traitements/${cible.traitement.id}/livraisons`, [payload])
          message.success(`Livraison ajoutée pour le ${fmt(payload.date_prevue)}`)
        }
      }
      onClose()
      onSaved?.()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setSaving(false)
    }
  }

  const titre = mode === 'livrer'
    ? 'Marquer comme livrée'
    : mode === 'edit' ? 'Modifier ou reporter la livraison' : 'Ajouter une livraison'
  const patient = cible?.livraison?.traitement?.client_nom || cible?.traitement?.client_nom

  return (
    <Modal
      zIndex={1100}
      title={patient ? `${titre} — ${patient}` : titre}
      open={!!cible}
      onCancel={() => { if (!saving) onClose() }}
      onOk={() => form.submit()}
      okText={mode === 'livrer' ? 'Confirmer la livraison' : 'Enregistrer'}
      cancelText="Annuler"
      okButtonProps={{ size: 'large', style: mode === 'livrer' ? { background: '#16a34a', borderColor: '#16a34a' } : undefined }}
      cancelButtonProps={{ size: 'large' }}
      confirmLoading={saving}
      width={440}
      forceRender
    >
      <Form form={form} layout="vertical" onFinish={save} style={{ marginTop: 16 }} size="large">
        {mode === 'livrer' ? (
          <>
            <Text style={{ display: 'block', marginBottom: 12, fontSize: 15 }}>
              {cible.livraison.nombre_boites} boîte(s) seront retirées du stock.
              {' '}Prévue le {fmt(cible.livraison.date_prevue)}.
            </Text>
            <Form.Item name="date_livraison" label="Date de livraison" rules={[{ required: true, message: 'Requis' }]}>
              <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
            </Form.Item>
          </>
        ) : (
          <>
            <Form.Item name="date_prevue" label="Date de livraison prévue" rules={[{ required: true, message: 'Requis' }]}>
              <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="date_rappel" label="Date de rappel (appeler le patient)">
              <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Aucun rappel" />
            </Form.Item>
            <Form.Item name="nombre_boites" label="Nombre de boîtes" rules={[{ required: true, message: 'Requis' }]}>
              <InputNumber min={1} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="notes" label="Notes">
              <Input.TextArea rows={2} />
            </Form.Item>
          </>
        )}
      </Form>
    </Modal>
  )
}
