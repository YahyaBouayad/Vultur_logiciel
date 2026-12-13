import { useEffect, useState } from 'react'
import { Modal, Form, message } from 'antd'
import api from '../../api/axios'
import PatientHulioChamps from '../PatientHulioChamps'

// Création d'un patient Hulio seul (sans traitement). Enregistrement inchangé :
// POST /clients { ...valeurs, type_client: 'hulio', ice: null }
export default function NouveauPatientModal({ open, onClose, onCree }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  useEffect(() => { if (open) form.resetFields() }, [open, form])

  const save = async (values) => {
    setSaving(true)
    try {
      const r = await api.post('/clients', { ...values, type_client: 'hulio', ice: null })
      message.success(`Patient ${r.data.nom} ajouté. Vous pouvez maintenant commencer son traitement.`)
      onClose()
      onCree?.(r.data)
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      zIndex={1100}
      title="Nouveau patient Hulio"
      open={open}
      onCancel={() => { if (!saving) onClose() }}
      onOk={() => form.submit()}
      okText="Ajouter le patient"
      cancelText="Annuler"
      okButtonProps={{ size: 'large' }}
      cancelButtonProps={{ size: 'large' }}
      confirmLoading={saving}
      width={520}
      forceRender
    >
      <Form form={form} layout="vertical" onFinish={save} style={{ marginTop: 16 }}>
        <PatientHulioChamps autoFocus />
      </Form>
    </Modal>
  )
}
