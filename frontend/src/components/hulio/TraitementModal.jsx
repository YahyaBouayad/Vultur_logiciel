import { useEffect, useMemo, useState } from 'react'
import {
  Modal, Form, Select, AutoComplete, DatePicker, InputNumber, Input, Row, Col, Divider, Button, Tag,
  Typography, Segmented, message,
} from 'antd'
import { PlusOutlined, MinusCircleOutlined, ThunderboltOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../api/axios'
import PatientHulioChamps from '../PatientHulioChamps'
import { PATHOLOGIES, REMBOURSEMENTS, iso, toOptions, repartir } from './hulioUtils'
import { COULEURS } from '../../theme'

const { Text } = Typography

const filtreTexte = (input, o) => o.value.toLowerCase().includes(input.toLowerCase())

// Création / modification d'un traitement Hulio, dans une seule fenêtre.
// cible : { mode: 'new', clientId?, nouveauPatient? } | { mode: 'edit', traitement }
// En création, le patient peut être choisi dans la liste ou créé sur place (champs PatientHulioChamps),
// sans seconde fenêtre empilée.
export default function TraitementModal({
  cible, clients, produitsHulio, traitements, onClose, onSaved, onPatientCree, onAjouterProduit,
}) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [lignes, setLignes] = useState([])
  const [parLivraison, setParLivraison] = useState(1)
  const [patientMode, setPatientMode] = useState('existant') // 'existant' | 'nouveau'
  const editing = cible?.mode === 'edit' ? cible.traitement : null

  // Suggestions issues des saisies précédentes + listes par défaut
  const suggestions = useMemo(() => {
    const uniq = (key, base = []) => [...new Set([...base, ...traitements.map(t => t[key]).filter(Boolean)])]
    return {
      pathologie: toOptions(uniq('pathologie', PATHOLOGIES)),
      remboursement: toOptions(uniq('nature_remboursement', REMBOURSEMENTS)),
      centre: toOptions(uniq('centre_mutuelle')),
    }
  }, [traitements])

  // Initialisation à chaque ouverture (état local dérivé de la cible, pas d'effet)
  const [cibleInit, setCibleInit] = useState(null)
  if (cible !== cibleInit) {
    setCibleInit(cible)
    if (cible && cible.mode !== 'edit') {
      setLignes([])
      setParLivraison(1)
      setPatientMode(cible.nouveauPatient || clients.length === 0 ? 'nouveau' : 'existant')
    }
  }

  useEffect(() => {
    if (!cible) return
    form.resetFields()
    if (cible.mode === 'edit') {
      const t = cible.traitement
      form.setFieldsValue({
        ...t,
        date_debut: dayjs(t.date_debut),
        date_fin: t.date_fin ? dayjs(t.date_fin) : null,
      })
    } else {
      form.setFieldsValue({ date_debut: dayjs(), produit_id: produitsHulio[0]?.id, client_id: cible.clientId ?? undefined })
    }
  }, [cible, form]) // eslint-disable-line react-hooks/exhaustive-deps

  const boitesTotal = Form.useWatch('nombre_boites', form) || 0
  const boitesPlanifiees = lignes.reduce((s, l) => s + (l.nombre_boites || 0), 0)

  // Durée (mois) → date de fin calculée, modifiable ensuite
  const onDureeChange = (duree) => {
    const debut = form.getFieldValue('date_debut')
    if (debut && duree) form.setFieldValue('date_fin', dayjs(debut).add(duree, 'month'))
  }
  const onDebutChange = (debut) => {
    const duree = form.getFieldValue('duree_mois')
    if (debut && duree) form.setFieldValue('date_fin', dayjs(debut).add(duree, 'month'))
  }

  const repartirAuto = () => {
    const { date_debut, date_fin, nombre_boites } = form.getFieldsValue()
    if (!date_debut || !nombre_boites) {
      message.warning('Renseignez la date de début et le nombre de boîtes')
      return
    }
    setLignes(repartir(date_debut, date_fin, nombre_boites, parLivraison))
  }

  const updateLigne = (idx, field, value) => {
    setLignes(prev => prev.map((l, i) => {
      if (i !== idx) return l
      const next = { ...l, [field]: value }
      // Décaler le rappel avec la date prévue s'il suivait l'écart par défaut
      if (field === 'date_prevue' && value && l.date_prevue && l.date_rappel) {
        const ecart = dayjs(l.date_prevue).diff(dayjs(l.date_rappel), 'day')
        next.date_rappel = dayjs(value).subtract(ecart, 'day')
      }
      return next
    }))
  }

  const save = async (values) => {
    if (!editing && lignes.some(l => !l.date_prevue || !l.nombre_boites)) {
      message.error('Chaque livraison doit avoir une date et un nombre de boîtes')
      return
    }
    setSaving(true)
    let clientId = values.client_id
    try {
      // Nouveau patient saisi sur place : on le crée d'abord (même appel que l'ancienne fenêtre « Nouveau patient »)
      if (!editing && patientMode === 'nouveau') {
        const r = await api.post('/clients', {
          nom: values.nom,
          telephone: values.telephone,
          contact: values.contact,
          mail: values.mail,
          adresse: values.adresse,
          nom_assure: values.nom_assure,
          immatriculation: values.immatriculation,
          numero_prise_en_charge: values.numero_prise_en_charge,
          type_client: 'hulio',
          ice: null,
        })
        clientId = r.data.id
        onPatientCree?.(r.data)
        // Si la suite échoue, le patient existe déjà : on le sélectionne pour ne pas le recréer
        setPatientMode('existant')
        form.setFieldValue('client_id', clientId)
      }

      const payload = {
        client_id: clientId,
        produit_id: values.produit_id,
        pathologie: values.pathologie || null,
        nature_remboursement: values.nature_remboursement || null,
        centre_mutuelle: values.centre_mutuelle || null,
        date_debut: iso(values.date_debut),
        date_fin: iso(values.date_fin),
        duree_mois: values.duree_mois ?? null,
        nombre_boites: values.nombre_boites,
        notes: values.notes || null,
      }
      if (editing) {
        delete payload.client_id
        delete payload.produit_id
        await api.put(`/hulio/traitements/${editing.id}`, payload)
        message.success(`Traitement de ${editing.client_nom} modifié`)
        clientId = editing.client_id
      } else {
        payload.livraisons = lignes.map(l => ({
          date_prevue: iso(l.date_prevue),
          date_rappel: iso(l.date_rappel),
          nombre_boites: l.nombre_boites,
        }))
        payload.facture_quantite = values.facture_quantite || null
        payload.facture_taux_prise_en_charge = values.facture_taux_prise_en_charge ?? null
        await api.post('/hulio/traitements', payload)
        const nbL = payload.livraisons.length
        message.success(
          `Traitement créé${nbL ? ` avec ${nbL} livraison(s) prévue(s)` : ''}${payload.facture_quantite ? ' et sa facture' : ''}`,
        )
      }
      onClose()
      onSaved?.(clientId)
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      zIndex={1100}
      title={editing
        ? `Modifier le traitement — ${editing.client_nom}`
        : patientMode === 'nouveau' ? 'Nouveau patient et traitement Hulio' : 'Nouveau traitement Hulio'}
      open={!!cible}
      onCancel={() => { if (!saving) onClose() }}
      onOk={() => form.submit()}
      okText={editing ? 'Enregistrer' : 'Créer le traitement'}
      cancelText="Annuler"
      okButtonProps={{ size: 'large' }}
      cancelButtonProps={{ size: 'large' }}
      confirmLoading={saving}
      width={editing ? 680 : 860}
      forceRender
    >
      <Form form={form} layout="vertical" onFinish={save} style={{ marginTop: 16 }}>
        {!editing && (
          <>
            <Divider titlePlacement="start" style={{ fontSize: 15, margin: '0 0 12px' }}>1. Patient</Divider>
            {clients.length > 0 && (
              <Segmented
                value={patientMode}
                onChange={setPatientMode}
                style={{ marginBottom: 12 }}
                options={[
                  { label: 'Patient déjà enregistré', value: 'existant' },
                  { label: '+ Nouveau patient', value: 'nouveau' },
                ]}
              />
            )}
            {patientMode === 'existant' ? (
              <Form.Item name="client_id" label="Patient" rules={[{ required: true, message: 'Patient requis' }]}>
                <Select
                  showSearch optionFilterProp="label" placeholder="Choisir un patient (tapez son nom)"
                  options={clients.map(c => ({ value: c.id, label: c.telephone ? `${c.nom} — ${c.telephone}` : c.nom }))}
                />
              </Form.Item>
            ) : (
              <div style={{ background: '#f7f8fa', border: `1px solid ${COULEURS.ligneDouce}`, borderRadius: 16, padding: '14px 16px', marginBottom: 12 }}>
                <PatientHulioChamps autoFocus />
              </div>
            )}
            <Divider titlePlacement="start" style={{ fontSize: 15, margin: '8px 0 12px' }}>2. Traitement</Divider>
          </>
        )}

        <Row gutter={12}>
          {!editing && (
            <Col xs={24} sm={8}>
              <Form.Item name="produit_id" label="Produit" rules={[{ required: true, message: 'Produit requis' }]}
                extra={produitsHulio.length === 0 && (
                  <Button type="link" style={{ padding: 0 }} onClick={() => { onClose(); onAjouterProduit?.() }}>
                    Aucun produit Hulio configuré — en ajouter
                  </Button>
                )}>
                <Select
                  placeholder="Aucun produit configuré"
                  disabled={produitsHulio.length <= 1}
                  options={produitsHulio.map(p => ({ value: p.id, label: `${p.nom} (stock ${parseFloat(p.stock)})` }))} />
              </Form.Item>
            </Col>
          )}
          <Col xs={24} sm={editing ? 8 : 16}>
            <Form.Item name="pathologie" label="Pathologie">
              <AutoComplete options={suggestions.pathologie} placeholder="Choisir ou saisir" allowClear filterOption={filtreTexte} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={8}>
            <Form.Item name="nature_remboursement" label="Nature de remboursement">
              <AutoComplete options={suggestions.remboursement} placeholder="Choisir ou saisir" allowClear filterOption={filtreTexte} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={8}>
            <Form.Item name="centre_mutuelle" label="Centre de mutuelle">
              <AutoComplete options={suggestions.centre} placeholder="Ex : CNSS Fès" allowClear filterOption={filtreTexte} />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={12}>
          <Col xs={12} sm={6}>
            <Form.Item name="date_debut" label="Début du traitement" rules={[{ required: true, message: 'Requis' }]}>
              <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} onChange={onDebutChange} />
            </Form.Item>
          </Col>
          <Col xs={12} sm={6}>
            <Form.Item name="duree_mois" label="Durée (mois)">
              <InputNumber min={1} max={120} style={{ width: '100%' }} onChange={onDureeChange} />
            </Form.Item>
          </Col>
          <Col xs={12} sm={6}>
            <Form.Item name="date_fin" label="Fin du traitement">
              <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
            </Form.Item>
          </Col>
          <Col xs={12} sm={6}>
            <Form.Item name="nombre_boites" label="Boîtes à livrer" rules={[{ required: true, message: 'Requis' }]}>
              {/* La quantité facturée suit le nombre de boîtes tant qu'elle n'a pas été modifiée à la main */}
              <InputNumber min={1} style={{ width: '100%' }} onChange={(v) => {
                if (!editing && !form.isFieldTouched('facture_quantite')) form.setFieldValue('facture_quantite', v)
              }} />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item name="notes" label="Notes">
          <Input.TextArea rows={2} placeholder="Médecin prescripteur, remarques…" />
        </Form.Item>

        {!editing && (
          <>
            <Divider titlePlacement="start" style={{ fontSize: 15, margin: '8px 0 12px' }}>3. Facture</Divider>
            <Row gutter={12}>
              <Col xs={24} sm={8}>
                <Form.Item name="facture_quantite" label="Boîtes facturées"
                  extra="Laisser vide pour ne pas créer de facture maintenant">
                  <InputNumber min={0} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={8}>
                <Form.Item name="facture_taux_prise_en_charge" label="Taux de prise en charge"
                  extra="Modifiable ensuite sur la facture">
                  <InputNumber min={0} max={100} style={{ width: '100%' }} suffix="%" />
                </Form.Item>
              </Col>
            </Row>

            <Divider titlePlacement="start" style={{ fontSize: 15, margin: '8px 0 12px' }}>4. Livraisons prévues</Divider>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <Button icon={<ThunderboltOutlined />} onClick={repartirAuto}>Répartir automatiquement</Button>
              <Text type="secondary">par</Text>
              <InputNumber min={1} value={parLivraison} onChange={v => setParLivraison(v || 1)} style={{ width: 72 }} />
              <Text type="secondary">boîte(s) par livraison</Text>
              <div style={{ flex: 1 }} />
              <Tag color={boitesPlanifiees === boitesTotal ? 'success' : boitesPlanifiees > boitesTotal ? 'error' : 'warning'}
                style={{ fontSize: 14, padding: '2px 8px' }}>
                {boitesPlanifiees} / {boitesTotal} boîtes planifiées
              </Tag>
            </div>

            {lignes.length > 0 && (
              <Row gutter={8} style={{ marginBottom: 4 }}>
                <Col span={9}><Text type="secondary">Date de livraison</Text></Col>
                <Col span={9}><Text type="secondary">Date de rappel</Text></Col>
                <Col span={4}><Text type="secondary">Boîtes</Text></Col>
              </Row>
            )}
            {lignes.map((l, idx) => (
              <Row gutter={8} key={idx} style={{ marginBottom: 8 }} align="middle">
                <Col span={9}>
                  <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} value={l.date_prevue}
                    onChange={v => updateLigne(idx, 'date_prevue', v)} />
                </Col>
                <Col span={9}>
                  <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} value={l.date_rappel}
                    onChange={v => updateLigne(idx, 'date_rappel', v)} placeholder="Aucun rappel" />
                </Col>
                <Col span={4}>
                  <InputNumber min={1} style={{ width: '100%' }} value={l.nombre_boites}
                    onChange={v => updateLigne(idx, 'nombre_boites', v)} />
                </Col>
                <Col span={2}>
                  <Button type="text" danger icon={<MinusCircleOutlined />} aria-label="Retirer cette livraison"
                    onClick={() => setLignes(prev => prev.filter((_, i) => i !== idx))} />
                </Col>
              </Row>
            ))}
            <Button type="dashed" block icon={<PlusOutlined />}
              onClick={() => setLignes(prev => [...prev, { date_prevue: null, date_rappel: null, nombre_boites: 1 }])}>
              Ajouter une livraison
            </Button>
          </>
        )}
      </Form>
    </Modal>
  )
}
