import { useEffect, useState } from 'react'
import {
  Modal, Form, Input, InputNumber, DatePicker, AutoComplete, Row, Col, Divider, Tag, Button, Typography, message,
} from 'antd'
import { FilePdfOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../api/axios'
import { calculHulio } from '../../utils/hulio'
import { iso, toOptions } from './hulioUtils'
import { COULEURS } from '../../theme'

const { Text } = Typography

// Aperçu en direct des montants de la facture ANAM pendant la saisie
function ApercuMontants({ form }) {
  const h = {
    quantite: Form.useWatch('quantite', form),
    ppm: Form.useWatch('ppm', form),
    pbr: Form.useWatch('pbr', form),
    taux_prise_en_charge: Form.useWatch('taux_prise_en_charge', form),
  }
  const { total, og, reste } = calculHulio(h)
  return (
    <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', background: COULEURS.bleuTeinte, border: `1px solid ${COULEURS.bleuBordure}`, borderRadius: 16, padding: '12px 16px', fontSize: 16 }}>
      <span><Text type="secondary">Total : </Text><Text strong>{total.toFixed(2)} DH</Text></span>
      <span><Text type="secondary">Organisme : </Text><Text strong>{og === null ? '—' : `${og.toFixed(2)} DH`}</Text></span>
      <span><Text type="secondary">Assuré : </Text><Text strong>{reste === null ? '—' : `${reste.toFixed(2)} DH`}</Text></span>
    </div>
  )
}

// Facture Hulio : création complémentaire (mode 'new', { traitement }) ou complétion (mode 'edit', { facture })
// onPdf(factureMiseAJour) : appelé par « Enregistrer et PDF »
export default function FactureHulioModal({ cible, onClose, onSaved, onPdf }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const mode = cible?.mode

  useEffect(() => {
    if (!cible) return
    form.resetFields()
    if (cible.mode === 'new') form.setFieldsValue({ quantite: 1, date_emission: dayjs() })
    else {
      const f = cible.facture
      form.setFieldsValue({ ...f.hulio, date_emission: dayjs(f.date_emission), notes: f.notes })
    }
  }, [cible, form])

  const save = async (values, imprimer = false) => {
    setSaving(true)
    try {
      if (mode === 'new') {
        await api.post(`/hulio/traitements/${cible.traitement.id}/factures`, {
          quantite: values.quantite,
          date_emission: iso(values.date_emission),
          taux_prise_en_charge: values.taux_prise_en_charge ?? null,
          notes: values.notes || null,
        })
        message.success(`Facture créée pour ${cible.traitement.client_nom} (${values.quantite} boîte(s))`)
      } else {
        const r = await api.put(`/hulio/factures/${cible.facture.id}`, {
          date_emission: iso(values.date_emission),
          designation: values.designation,
          quantite: values.quantite,
          ppm: values.ppm,
          pbr: values.pbr ?? null,
          taux_prise_en_charge: values.taux_prise_en_charge ?? null,
          numero_prise_en_charge: values.numero_prise_en_charge || null,
          assure_nom: values.assure_nom || null,
          beneficiaire_nom: values.beneficiaire_nom || null,
          immatriculation: values.immatriculation || null,
          organisme: values.organisme || null,
          notes: values.notes || null,
        })
        message.success(`Facture ${cible.facture.numero} mise à jour`)
        if (imprimer) onPdf?.(r.data)
      }
      onClose()
      onSaved?.()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      zIndex={1100}
      title={mode === 'new'
        ? `${cible.traitement.factures?.length ? 'Facture complémentaire' : 'Créer la facture'} — ${cible.traitement.client_nom}`
        : `Compléter la facture ${cible?.facture?.numero || ''}`}
      open={!!cible}
      onCancel={() => { if (!saving) onClose() }}
      width={mode === 'new' ? 480 : 760}
      forceRender
      footer={[
        <Button key="c" size="large" onClick={onClose} disabled={saving}>Annuler</Button>,
        mode === 'edit' && (
          <Button key="p" size="large" icon={<FilePdfOutlined />} loading={saving}
            onClick={() => form.validateFields().then(v => save(v, true)).catch(() => {})}>
            Enregistrer et PDF
          </Button>
        ),
        <Button key="o" size="large" type="primary" loading={saving} onClick={() => form.submit()}>
          {mode === 'new' ? 'Créer la facture' : 'Enregistrer'}
        </Button>,
      ]}
    >
      <Form form={form} layout="vertical" onFinish={(v) => save(v)} style={{ marginTop: 16 }}>
        {mode === 'new' ? (
          <>
            <Text type="secondary" style={{ display: 'block', marginBottom: 12, fontSize: 15 }}>
              Les informations du patient et les prix du produit sont repris automatiquement ; vous pourrez les compléter ensuite.
            </Text>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item name="quantite" label="Boîtes facturées" rules={[{ required: true, message: 'Requis' }]}>
                  <InputNumber min={1} style={{ width: '100%' }} autoFocus />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="date_emission" label="Date de la facture" rules={[{ required: true, message: 'Requis' }]}>
                  <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="taux_prise_en_charge" label="Taux de prise en charge">
              <InputNumber min={0} max={100} style={{ width: '100%' }} suffix="%" />
            </Form.Item>
            <Form.Item name="notes" label="Motif / notes">
              <Input placeholder="Ex : complication, boîtes supplémentaires" />
            </Form.Item>
          </>
        ) : mode === 'edit' ? (
          <>
            {cible.facture.statut !== 'émise' && (
              <Tag color="warning" style={{ marginBottom: 12, whiteSpace: 'normal' }}>
                Facture {cible.facture.statut} : seules les informations administratives sont modifiables
              </Tag>
            )}
            <Divider titlePlacement="start" style={{ fontSize: 15, margin: '0 0 12px' }}>Assuré / bénéficiaire</Divider>
            <Row gutter={12}>
              <Col xs={24} sm={12}>
                <Form.Item name="assure_nom" label="Nom et prénom de l'assuré"><Input /></Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="beneficiaire_nom" label="Nom et prénom du bénéficiaire"><Input /></Form.Item>
              </Col>
              <Col xs={24} sm={8}>
                <Form.Item name="numero_prise_en_charge" label="N° de prise en charge"><Input /></Form.Item>
              </Col>
              <Col xs={24} sm={8}>
                <Form.Item name="immatriculation" label="N° d'immatriculation"><Input /></Form.Item>
              </Col>
              <Col xs={24} sm={8}>
                <Form.Item name="organisme" label="Organisme gestionnaire">
                  <AutoComplete options={toOptions(['CNSS', 'CNOPS'])} placeholder="CNSS / CNOPS" allowClear />
                </Form.Item>
              </Col>
            </Row>
            <Divider titlePlacement="start" style={{ fontSize: 15, margin: '0 0 12px' }}>Médicament</Divider>
            <Row gutter={12}>
              <Col xs={24} sm={8}>
                <Form.Item name="designation" label="Nom commercial" rules={[{ required: true, message: 'Requis' }]}><Input /></Form.Item>
              </Col>
              <Col xs={12} sm={4}>
                <Form.Item name="quantite" label="Quantité" rules={[{ required: true, message: 'Requis' }]}>
                  <InputNumber min={1} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={12} sm={4}>
                <Form.Item name="ppm" label="PPM" rules={[{ required: true, message: 'Requis' }]}>
                  <InputNumber min={0} step={0.01} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={12} sm={4}>
                <Form.Item name="pbr" label="PBR"><InputNumber min={0} step={0.01} style={{ width: '100%' }} /></Form.Item>
              </Col>
              <Col xs={12} sm={4}>
                <Form.Item name="taux_prise_en_charge" label="Taux">
                  <InputNumber min={0} max={100} style={{ width: '100%' }} suffix="%" />
                </Form.Item>
              </Col>
            </Row>
            <ApercuMontants form={form} />
            <Row gutter={12} style={{ marginTop: 12 }}>
              <Col xs={24} sm={8}>
                <Form.Item name="date_emission" label="Date de délivrance / facture" rules={[{ required: true, message: 'Requis' }]}>
                  <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={16}>
                <Form.Item name="notes" label="Notes (internes)"><Input /></Form.Item>
              </Col>
            </Row>
          </>
        ) : null}
      </Form>
    </Modal>
  )
}
