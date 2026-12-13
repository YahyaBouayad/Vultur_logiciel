import { useState } from 'react'
import {
  Drawer, Card, Table, Button, Form, Tag, Typography, Space, Progress, Row, Col, Empty, Alert, message,
} from 'antd'
import {
  PlusOutlined, EditOutlined, CheckOutlined, PhoneOutlined, StopOutlined, DeleteOutlined, RollbackOutlined,
  UndoOutlined, ThunderboltOutlined, FilePdfOutlined, FileTextOutlined, ExportOutlined, CreditCardOutlined,
  CalendarOutlined, UserOutlined, SaveOutlined, PlayCircleOutlined, FlagOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import api from '../../api/axios'
import RowActions from '../RowActions'
import StatutPill from '../StatutPill'
import { statutFacture } from '../../utils/statuts'
import { COULEURS, POLICE_TITRE, TONS_STATUT } from '../../theme'
import PatientHulioChamps from '../PatientHulioChamps'
import { calculHulio, champsManquantsHulio } from '../../utils/hulio'
import {
  STATUT_TRAITEMENT, STATUT_FACTURE, MODES_PAIEMENT, fmt, dh, etatLivraison, livraisonsRestantes, tonStatut,
} from './hulioUtils'

const { Text, Title } = Typography

const CHAMPS_PATIENT = ['nom', 'telephone', 'contact', 'mail', 'adresse', 'nom_assure', 'immatriculation', 'numero_prise_en_charge']

const Info = ({ label, children }) => (
  <Col xs={12} md={8}>
    <Text type="secondary">{label}</Text>
    <div style={{ fontSize: 15 }}>{children || '—'}</div>
  </Col>
)

// Fiche patient unique : identité / assurance, traitements, livraisons, factures et paiements.
// Les fenêtres de saisie (livraison, traitement, facture, paiement) sont gérées par la page.
export default function FichePatient({
  patient, suivi, onClose, onRecharger,
  ouvrirLivraison, ouvrirTraitement, ouvrirFacture, ouvrirPaiement, imprimerFacture, telechargerSimple,
}) {
  const navigate = useNavigate()
  const [edition, setEdition] = useState(false)
  const [savingPatient, setSavingPatient] = useState(false)
  const [form] = Form.useForm()

  // Fermer ou changer de patient referme le formulaire de modification
  const [patientId, setPatientId] = useState(patient?.id)
  if (patient?.id !== patientId) {
    setPatientId(patient?.id)
    setEdition(false)
  }

  const client = patient?.client

  // ── Actions (routes existantes, inchangées) ─────────────────────────────

  const commencerEdition = () => {
    form.resetFields()
    form.setFieldsValue(Object.fromEntries(CHAMPS_PATIENT.map(k => [k, client?.[k] ?? undefined])))
    setEdition(true)
  }

  const savePatient = async (values) => {
    setSavingPatient(true)
    try {
      // Champs vidés → null (sinon ils ne seraient pas effacés)
      const payload = Object.fromEntries(CHAMPS_PATIENT.map(k => [k, values[k] === '' || values[k] === undefined ? null : values[k]]))
      await api.put(`/clients/${client.id}`, payload)
      message.success(`Fiche de ${payload.nom} enregistrée`)
      setEdition(false)
      onRecharger({ clients: true })
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    } finally {
      setSavingPatient(false)
    }
  }

  const changerStatut = async (t, statut) => {
    try {
      await api.put(`/hulio/traitements/${t.id}`, { statut })
      const libelles = { termine: 'marqué comme terminé', arrete: 'arrêté', en_cours: 'repris' }
      message.success(`Traitement ${t.produit_nom} ${libelles[statut]}`)
      onRecharger()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const supprimerTraitement = async (t) => {
    try {
      await api.delete(`/hulio/traitements/${t.id}`)
      message.success('Traitement supprimé')
      onRecharger()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const repartirRestantes = async (t) => {
    const nouvelles = livraisonsRestantes(t)
    if (!nouvelles.length) return
    try {
      await api.post(`/hulio/traitements/${t.id}/livraisons`, nouvelles)
      message.success(`${nouvelles.length} livraison(s) planifiée(s), à partir du ${fmt(nouvelles[0].date_prevue)}`)
      onRecharger()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  const actionLivraison = async (l, action, succes) => {
    try {
      if (action === 'delete') await api.delete(`/hulio/livraisons/${l.id}`)
      else await api.post(`/hulio/livraisons/${l.id}/${action}`)
      message.success(succes)
      onRecharger()
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur')
    }
  }

  // Le serveur ne supprime qu'une facture annulée : on l'annule d'abord si besoin
  const supprimerFacture = async (f) => {
    try {
      if (f.statut !== 'annulée') await api.put(`/factures/${f.id}/statut`, { statut: 'annulée' })
      await api.delete(`/factures/${f.id}`)
      message.success(`Facture ${f.numero} supprimée`)
    } catch (e) {
      message.error(e.response?.data?.detail || 'Erreur lors de la suppression')
    } finally {
      onRecharger()
    }
  }

  // ── Colonnes ───────────────────────────────────────────────────────────

  const livraisonColumns = (t) => [
    { title: 'Date prévue', key: 'date', render: (_, l) => <Text strong>{fmt(l.date_prevue)}</Text> },
    { title: 'Rappel', key: 'rappel', render: (_, l) => fmt(l.date_rappel) },
    { title: 'Boîtes', dataIndex: 'nombre_boites', key: 'boites', align: 'center' },
    {
      title: 'État', key: 'etat',
      render: (_, l) => {
        const e = etatLivraison(l)
        return (
          <div>
            <StatutPill ton={tonStatut(e.color)} taille="petit">{e.label}</StatutPill>
            {l.notes && <div><Text type="secondary">{l.notes}</Text></div>}
          </div>
        )
      },
    },
    {
      title: '', key: 'actions', align: 'right',
      render: (_, l) => {
        const lt = { ...l, traitement: t }
        if (l.statut === 'prévue') {
          return (
            <RowActions
              principales={[
                { key: 'livrer', label: 'Marquer livrée', icon: <CheckOutlined />, primary: true, onClick: () => ouvrirLivraison({ mode: 'livrer', livraison: lt }) },
                { key: 'edit', label: 'Reporter', icon: <CalendarOutlined />, onClick: () => ouvrirLivraison({ mode: 'edit', livraison: lt }) },
              ]}
              autres={[
                {
                  key: 'annuler', label: 'Annuler cette livraison', icon: <StopOutlined />,
                  onClick: () => actionLivraison(l, 'annuler', 'Livraison annulée'),
                  confirm: { titre: 'Annuler cette livraison ?', texte: 'Elle restera visible dans la liste (vous pourrez la rétablir). Le stock ne change pas.', okText: 'Oui, annuler' },
                },
                {
                  key: 'suppr', label: 'Supprimer cette livraison', icon: <DeleteOutlined />, danger: true,
                  onClick: () => actionLivraison(l, 'delete', 'Livraison supprimée'),
                  confirm: { titre: 'Supprimer cette livraison ?', texte: 'Elle disparaîtra définitivement de la liste.', okText: 'Oui, supprimer' },
                },
              ]}
            />
          )
        }
        if (l.statut === 'livrée') {
          return (
            <RowActions
              autres={[{
                key: 'revenir', label: 'Revenir sur cette livraison', icon: <RollbackOutlined />,
                onClick: () => actionLivraison(l, 'annuler-livraison', `Livraison annulée : ${l.nombre_boites} boîte(s) remise(s) en stock`),
                confirm: { titre: 'Revenir sur cette livraison ?', texte: `Elle redevient « prévue » et les ${l.nombre_boites} boîte(s) sont remises en stock.`, okText: 'Oui, revenir' },
              }]}
            />
          )
        }
        return (
          <RowActions
            principales={[{ key: 'retablir', label: 'Rétablir', icon: <UndoOutlined />, onClick: () => actionLivraison(l, 'retablir', 'Livraison rétablie') }]}
            autres={[{
              key: 'suppr', label: 'Supprimer cette livraison', icon: <DeleteOutlined />, danger: true,
              onClick: () => actionLivraison(l, 'delete', 'Livraison supprimée'),
              confirm: { titre: 'Supprimer cette livraison ?', texte: 'Elle disparaîtra définitivement de la liste.', okText: 'Oui, supprimer' },
            }]}
          />
        )
      },
    },
  ]

  const factureColumns = [
    { title: 'N°', dataIndex: 'numero', key: 'numero', render: v => <Text strong>{v}</Text> },
    { title: 'Date', key: 'date', render: (_, f) => fmt(f.date_emission) },
    { title: 'Boîtes', key: 'qte', align: 'center', render: (_, f) => f.hulio.quantite },
    {
      title: 'Montant', key: 'montant',
      render: (_, f) => {
        const { og } = calculHulio(f.hulio)
        return (
          <div>
            <Text strong>{dh(f.montant_ttc)}</Text>
            <div>
              <Text type="secondary">
                {og === null ? 'Part organisme non calculée (PBR ou taux manquant)' : `Organisme ${og.toFixed(2)} · Assuré ${(f.montant_ttc - og).toFixed(2)}`}
              </Text>
            </div>
          </div>
        )
      },
    },
    {
      title: 'Paiements', key: 'paiements',
      render: (_, f) => {
        const s = suivi[f.id]
        if (f.statut === 'annulée' || !s) return <Text type="secondary">—</Text>
        return (
          <div>
            {s.paiements.map(p => (
              <div key={p.id}>
                <Text>{fmt(p.date)} · {MODES_PAIEMENT[p.mode] || p.mode} · {dh(p.montant)}</Text>
                {p.retenue > 0 && <div><Text type="secondary">dont retenue {p.taux_retenue ? `${p.taux_retenue} % ` : ''}: {dh(p.retenue)} — encaissé {dh(p.montant - p.retenue)}</Text></div>}
              </div>
            ))}
            {s.total_avoirs_ttc > 0.01 && <div><Text type="secondary">Avoirs : − {dh(s.total_avoirs_ttc)}</Text></div>}
            {s.solde > 0.01
              ? <Text strong style={{ color: TONS_STATUT.danger.couleur }}>Reste à payer : {dh(s.solde)}</Text>
              : <Text strong style={{ color: TONS_STATUT.succes.couleur }}>Réglée</Text>}
          </div>
        )
      },
    },
    {
      title: 'Statut', key: 'statut',
      render: (_, f) => {
        const manquants = champsManquantsHulio(f.hulio)
        const st = STATUT_FACTURE[f.statut] || { label: f.statut }
        return (
          <Space orientation="vertical" size={2}>
            <StatutPill ton={statutFacture(f.statut).ton} symbole={statutFacture(f.statut).symbole} taille="petit">{st.label}</StatutPill>
            {manquants.length > 0 && f.statut !== 'annulée' && (
              <Text type="warning">À compléter : {manquants.join(', ')}</Text>
            )}
          </Space>
        )
      },
    },
    {
      title: '', key: 'actions', align: 'right',
      render: (_, f) => {
        const s = suivi[f.id]
        const encaissable = f.statut === 'émise' && s && s.solde > 0.01
        const pdfAnam = { key: 'pdf', label: 'PDF ANAM', icon: <FilePdfOutlined />, onClick: () => imprimerFacture(f) }
        const pdfSimple = { key: 'simple', label: 'PDF simplifié', icon: <FileTextOutlined />, onClick: () => telechargerSimple(f) }
        return (
          <RowActions
            principales={encaissable
              ? [{
                key: 'encaisser', label: 'Encaisser', icon: <CreditCardOutlined />, primary: true,
                onClick: () => ouvrirPaiement({ id: f.id, numero: f.numero, solde: s.solde, montant_ttc: s.montant_brut_ttc ?? s.montant_ttc, type_facture: 'hulio' }),
              }, pdfAnam]
              : [pdfAnam, pdfSimple]}
            autres={[
              encaissable && pdfSimple,
              f.statut !== 'annulée' && { key: 'edit', label: 'Compléter / modifier la facture', icon: <EditOutlined />, onClick: () => ouvrirFacture({ mode: 'edit', facture: f }) },
              { key: 'page', label: 'Avoirs, relances, détail (page Factures)', icon: <ExportOutlined />, onClick: () => navigate(`/factures?ouvrir=${f.id}`) },
              {
                key: 'suppr', label: 'Supprimer la facture', icon: <DeleteOutlined />, danger: true,
                onClick: () => supprimerFacture(f),
                confirm: {
                  titre: `Supprimer la facture ${f.numero} ?`,
                  texte: 'Suppression définitive. Une facture qui a déjà des paiements ne peut pas être supprimée : retirez-les d\'abord depuis la page Factures.',
                  okText: 'Oui, supprimer',
                },
              },
            ]}
          />
        )
      },
    },
  ]

  // ── Rendu ──────────────────────────────────────────────────────────────

  const traitementsTries = patient
    ? [...patient.traitements].sort((a, b) => (a.statut === 'en_cours' ? 0 : 1) - (b.statut === 'en_cours' ? 0 : 1) || b.date_debut.localeCompare(a.date_debut))
    : []
  const prochaine = patient?.prochaine
  const eProchaine = prochaine ? etatLivraison(prochaine) : null
  const aEncaisser = patient
    ? patient.traitements.flatMap(t => t.factures).filter(f => f.statut === 'émise' && suivi[f.id]?.solde > 0.01)
    : []
  const resteTotal = aEncaisser.reduce((s, f) => s + suivi[f.id].solde, 0)
  const largeur = typeof window !== 'undefined' ? Math.min(1100, window.innerWidth) : 1100

  return (
    <Drawer
      open={!!patient}
      onClose={onClose}
      size={largeur}
      title={patient && (
        <Space wrap>
          <UserOutlined />
          <span style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 22, color: COULEURS.graphite }}>{patient.nom}</span>
          {patient.telephone && (
            <a href={`tel:${patient.telephone}`} style={{ fontWeight: 400 }}><PhoneOutlined /> {patient.telephone}</a>
          )}
        </Space>
      )}
      extra={patient && (
        <Button type={patient.enCours.length ? 'default' : 'primary'} icon={<PlusOutlined />}
          onClick={() => ouvrirTraitement({ mode: 'new', clientId: patient.id })}>
          Nouveau traitement
        </Button>
      )}
    >
      {patient && (
        <>
          {/* À faire maintenant : prochaine livraison et factures à encaisser */}
          {(prochaine || aEncaisser.length > 0) && (
            <Space orientation="vertical" style={{ width: '100%', marginBottom: 16 }} size={10}>
              {prochaine && (
                <Alert
                  type={eProchaine.niveau === 'retard' ? 'error' : eProchaine.niveau === 'avenir' ? 'info' : 'warning'}
                  showIcon
                  title={
                    <span style={{ fontSize: 16 }}>
                      Prochaine livraison : <b>{fmt(prochaine.date_prevue)}</b> · {prochaine.nombre_boites} boîte(s) de {prochaine.traitement.produit_nom}
                      {' '}<StatutPill ton={tonStatut(eProchaine.color)} taille="petit" style={{ marginLeft: 6 }}>{eProchaine.label}</StatutPill>
                    </span>
                  }
                  action={
                    <Space wrap>
                      <Button size="large" type="primary" icon={<CheckOutlined />}
                        onClick={() => ouvrirLivraison({ mode: 'livrer', livraison: prochaine })}>
                        Marquer livrée
                      </Button>
                      <Button size="large" icon={<CalendarOutlined />}
                        onClick={() => ouvrirLivraison({ mode: 'edit', livraison: prochaine })}>
                        Reporter
                      </Button>
                    </Space>
                  }
                />
              )}
              {aEncaisser.length > 0 && (
                <Alert
                  type="warning"
                  showIcon
                  title={
                    <span style={{ fontSize: 16 }}>
                      {aEncaisser.length === 1 ? `Facture ${aEncaisser[0].numero} à encaisser` : `${aEncaisser.length} factures à encaisser`}
                      {' '}· reste <b>{dh(resteTotal)}</b>
                    </span>
                  }
                  action={
                    <Button size="large" type="primary" icon={<CreditCardOutlined />}
                      onClick={() => {
                        const f = aEncaisser[0]
                        const s = suivi[f.id]
                        ouvrirPaiement({ id: f.id, numero: f.numero, solde: s.solde, montant_ttc: s.montant_brut_ttc ?? s.montant_ttc, type_facture: 'hulio' })
                      }}>
                      Encaisser{aEncaisser.length > 1 ? ` ${aEncaisser[0].numero}` : ''}
                    </Button>
                  }
                />
              )}
            </Space>
          )}

          {/* Patient et assurance */}
          <Card
            size="small"
            style={{ borderRadius: 20, marginBottom: 16 }}
            title="Patient et assurance"
            extra={!edition && !client?.partiel && <Button icon={<EditOutlined />} onClick={commencerEdition}>Modifier</Button>}
          >
            {edition ? (
              <Form form={form} layout="vertical" onFinish={savePatient}>
                <PatientHulioChamps autoFocus />
                <Space>
                  <Button type="primary" size="large" icon={<SaveOutlined />} htmlType="submit" loading={savingPatient}>
                    Enregistrer
                  </Button>
                  <Button size="large" onClick={() => setEdition(false)} disabled={savingPatient}>Annuler</Button>
                </Space>
              </Form>
            ) : (
              <Row gutter={[16, 12]}>
                <Info label="Téléphone">{client?.telephone && <a href={`tel:${client.telephone}`}>{client.telephone}</a>}</Info>
                <Info label="Personne à contacter">{client?.contact}</Info>
                <Info label="Email">{client?.mail}</Info>
                <Info label="Adresse de livraison">{client?.adresse}</Info>
                <Info label="Assuré">{client?.nom_assure || (client ? 'Le patient lui-même' : null)}</Info>
                <Info label="N° d'immatriculation">{client?.immatriculation}</Info>
                <Info label="N° de prise en charge">{client?.numero_prise_en_charge}</Info>
              </Row>
            )}
          </Card>

          {/* Traitements */}
          {traitementsTries.length === 0 && (
            <Empty description="Aucun traitement pour ce patient" style={{ margin: '24px 0' }}>
              <Button type="primary" size="large" icon={<PlusOutlined />}
                onClick={() => ouvrirTraitement({ mode: 'new', clientId: patient.id })}>
                Commencer un traitement
              </Button>
            </Empty>
          )}

          {traitementsTries.map(t => {
            const restantes = t.nombre_boites - t.boites_planifiees
            const st = STATUT_TRAITEMENT[t.statut]
            return (
              <Card
                key={t.id}
                style={{ borderRadius: 20, marginBottom: 16, borderColor: t.statut === 'en_cours' ? COULEURS.bleuBordure : undefined }}
                title={
                  <Space wrap>
                    <Title level={5} style={{ margin: 0, fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 20, color: COULEURS.graphite }}>Traitement {t.produit_nom}</Title>
                    <StatutPill ton={tonStatut(st?.color)}>{st?.label || t.statut}</StatutPill>
                  </Space>
                }
                extra={
                  <RowActions
                    principales={[{ key: 'edit', label: 'Modifier', icon: <EditOutlined />, onClick: () => ouvrirTraitement({ mode: 'edit', traitement: t }) }]}
                    autres={[
                      t.statut === 'en_cours' && {
                        key: 'termine', label: 'Marquer le traitement terminé', icon: <FlagOutlined />,
                        onClick: () => changerStatut(t, 'termine'),
                        confirm: { titre: 'Marquer le traitement comme terminé ?', texte: 'Ses livraisons prévues ne seront plus affichées dans les livraisons à faire. Vous pourrez le reprendre.', okText: 'Oui, terminé' },
                      },
                      t.statut === 'en_cours' && {
                        key: 'arrete', label: 'Arrêter le traitement', icon: <StopOutlined />, danger: true,
                        onClick: () => changerStatut(t, 'arrete'),
                        confirm: { titre: 'Arrêter le traitement ?', texte: 'Ses livraisons prévues ne seront plus affichées dans les livraisons à faire. Vous pourrez le reprendre.', okText: 'Oui, arrêter' },
                      },
                      t.statut !== 'en_cours' && {
                        key: 'reprendre', label: 'Reprendre le traitement', icon: <PlayCircleOutlined />, onClick: () => changerStatut(t, 'en_cours'),
                      },
                      {
                        key: 'suppr', label: 'Supprimer le traitement', icon: <DeleteOutlined />, danger: true,
                        onClick: () => supprimerTraitement(t),
                        confirm: { titre: 'Supprimer ce traitement ?', texte: 'Ses livraisons prévues seront supprimées. Impossible s\'il a déjà des livraisons effectuées ou des factures : arrêtez-le plutôt.', okText: 'Oui, supprimer' },
                      },
                    ]}
                  />
                }
              >
                <Row gutter={[16, 12]} style={{ marginBottom: 16 }}>
                  <Info label="Pathologie">{t.pathologie}</Info>
                  <Info label="Remboursement">{t.nature_remboursement}</Info>
                  <Info label="Centre de mutuelle">{t.centre_mutuelle}</Info>
                  <Info label="Début">{fmt(t.date_debut)}</Info>
                  <Info label="Fin">
                    {t.date_fin && <>{fmt(t.date_fin)}{t.duree_mois ? <Text type="secondary"> ({t.duree_mois} mois)</Text> : null}
                      {t.statut === 'en_cours' && dayjs(t.date_fin).diff(dayjs().startOf('day'), 'day') <= 30 && <Tag color="gold" style={{ marginLeft: 6 }}>Fin proche</Tag>}</>}
                  </Info>
                  <Info label="Boîtes prévues">{t.nombre_boites}</Info>
                  {t.notes && <Col span={24}><Text type="secondary">Notes</Text><div style={{ fontSize: 15 }}>{t.notes}</div></Col>}
                </Row>

                <div style={{ background: '#f7f8fa', borderRadius: 16, padding: '12px 16px', marginBottom: 12 }}>
                  <Progress percent={Math.round((t.boites_livrees / t.nombre_boites) * 100)}
                    format={() => `${t.boites_livrees}/${t.nombre_boites}`} />
                  <Text type="secondary">
                    {t.boites_livrees} boîte(s) livrée(s) · {t.boites_planifiees - t.boites_livrees} prévue(s) ·{' '}
                    {Math.max(0, restantes)} restant à planifier
                  </Text>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '8px 0', flexWrap: 'wrap', gap: 8 }}>
                  <Text strong style={{ fontSize: 16 }}>Livraisons</Text>
                  <RowActions
                    principales={[
                      restantes > 0 && {
                        key: 'repartir', label: `Planifier les ${restantes} boîte(s) restante(s)`, icon: <ThunderboltOutlined />,
                        onClick: () => repartirRestantes(t),
                        confirm: {
                          titre: `Planifier les ${restantes} boîte(s) restante(s) ?`,
                          texte: 'Une livraison par boîte, réparties jusqu\'à la fin du traitement (ou une par mois), avec un rappel 3 jours avant.',
                          okText: 'Oui, planifier',
                        },
                      },
                      { key: 'add', label: 'Ajouter une livraison', icon: <PlusOutlined />, onClick: () => ouvrirLivraison({ mode: 'add', traitement: t }) },
                    ]}
                  />
                </div>
                <Table
                  columns={livraisonColumns(t)}
                  dataSource={t.livraisons}
                  rowKey="id"
                  size="small"
                  pagination={false}
                  scroll={{ x: 'max-content' }}
                  onRow={l => ({ style: l.statut === 'prévue' && dayjs(l.date_prevue).isBefore(dayjs(), 'day') ? { background: TONS_STATUT.danger.fond } : {} })}
                  locale={{ emptyText: 'Aucune livraison planifiée' }}
                />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '20px 0 8px', flexWrap: 'wrap', gap: 8 }}>
                  <Text strong style={{ fontSize: 16 }}>
                    Factures <Text type="secondary" style={{ fontWeight: 400 }}>
                      ({t.boites_facturees} boîte(s) facturée(s) sur {t.nombre_boites})
                    </Text>
                  </Text>
                  <Button icon={<PlusOutlined />} onClick={() => ouvrirFacture({ mode: 'new', traitement: t })}>
                    {t.factures.length ? 'Facture complémentaire' : 'Créer la facture'}
                  </Button>
                </div>
                <Table
                  size="small"
                  rowKey="id"
                  pagination={false}
                  dataSource={t.factures}
                  columns={factureColumns}
                  scroll={{ x: 'max-content' }}
                  locale={{ emptyText: 'Aucune facture' }}
                />
              </Card>
            )
          })}
        </>
      )}
    </Drawer>
  )
}
