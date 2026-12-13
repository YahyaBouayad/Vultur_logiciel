import { useMemo } from 'react'
import { Table, Tag, Typography, Space, Progress, Segmented, Input, Empty } from 'antd'
import { CheckOutlined, CalendarOutlined, PlusOutlined, PhoneOutlined, FolderOpenOutlined } from '@ant-design/icons'
import RowActions from '../RowActions'
import { STATUT_TRAITEMENT, fmt, etatLivraison, dansPeriode, normaliser, tonStatut } from './hulioUtils'
import StatutPill from '../StatutPill'
import { COULEURS, TONS_STATUT } from '../../theme'

const { Text } = Typography

const VUES = [
  { value: 'a_livrer', label: 'À livrer' },
  { value: 'en_cours', label: 'En traitement' },
  { value: 'termine', label: 'Terminés' },
  { value: 'arrete', label: 'Arrêtés' },
  { value: 'tous', label: 'Tous les patients' },
]

const PERIODES = [
  { label: '7 jours', value: '7' },
  { label: '30 jours', value: '30' },
  { label: '90 jours', value: '90' },
  { label: 'Tout', value: 'tout' },
]

// Liste des patients Hulio : un patient par ligne, prochaine livraison et alertes bien visibles.
// Cliquer sur la ligne ouvre la fiche patient ; « Marquer livrée » agit directement sur la prochaine livraison.
export default function ListePatients({
  patients, loading, vue, setVue, periode, setPeriode, search, setSearch,
  onOuvrir, onLivraison, onNouveauTraitement,
}) {
  const lignes = useMemo(() => {
    const q = normaliser(search.trim())
    return patients
      .map(p => ({ ...p, prevuesPeriode: p.prevues.filter(l => dansPeriode(l, periode)) }))
      .filter(p => {
        if (vue === 'a_livrer') return p.prevuesPeriode.length > 0
        if (vue === 'en_cours') return p.enCours.length > 0
        if (vue === 'termine' || vue === 'arrete') return p.statuts.has(vue)
        return true
      })
      .filter(p => !q
        || normaliser(p.nom).includes(q)
        || normaliser(p.telephone).replace(/\s/g, '').includes(q.replace(/\s/g, ''))
        || p.pathologies.some(x => normaliser(x).includes(q)))
      .sort((a, b) => {
        // Livraisons les plus urgentes d'abord, puis ordre alphabétique
        const da = a.prochaine?.date_prevue
        const db = b.prochaine?.date_prevue
        if (da && db && da !== db) return da.localeCompare(db)
        if (da && !db) return -1
        if (!da && db) return 1
        return a.nom.localeCompare(b.nom, 'fr')
      })
  }, [patients, vue, periode, search])

  const columns = [
    {
      title: 'Patient', key: 'patient',
      render: (_, p) => (
        <div>
          <Text strong style={{ fontSize: 16 }}>{p.nom}</Text>
          {p.telephone && (
            <div>
              <a href={`tel:${p.telephone}`} onClick={e => e.stopPropagation()}><PhoneOutlined /> {p.telephone}</a>
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Traitement', key: 'traitement',
      render: (_, p) => {
        if (!p.traitements.length) return <Text type="secondary">Aucun traitement</Text>
        const affiches = p.enCours.length ? p.enCours : p.traitements
        return (
          <div>
            {affiches.slice(0, 2).map(t => (
              <div key={t.id}>
                <Text>{t.pathologie || t.produit_nom}</Text>
                {!p.enCours.length && (
                  <StatutPill ton={tonStatut(STATUT_TRAITEMENT[t.statut]?.color)} taille="petit" style={{ marginLeft: 6 }}>{STATUT_TRAITEMENT[t.statut]?.label}</StatutPill>
                )}
              </div>
            ))}
            {affiches.length > 2 && <Text type="secondary">+ {affiches.length - 2} autre(s)</Text>}
          </div>
        )
      },
    },
    {
      title: 'Boîtes livrées', key: 'prog', width: 170,
      render: (_, p) => p.boitesTotal > 0
        ? <Progress percent={Math.round((p.boitesLivrees / p.boitesTotal) * 100)} size="small"
          format={() => `${p.boitesLivrees}/${p.boitesTotal}`} />
        : <Text type="secondary">—</Text>,
    },
    {
      title: 'Prochaine livraison', key: 'next',
      render: (_, p) => {
        const l = p.prochaine
        if (!l) return <Text type="secondary">—</Text>
        const e = etatLivraison(l)
        const autres = (vue === 'a_livrer' ? p.prevuesPeriode.length : p.prevues.length) - 1
        return (
          <div>
            <Space size={6} wrap>
              <Text strong>{fmt(l.date_prevue)}</Text>
              <StatutPill ton={tonStatut(e.color)} taille="petit">{e.label}</StatutPill>
            </Space>
            <div>
              <Text type="secondary">
                {l.nombre_boites} boîte(s){l.date_rappel ? ` · rappel le ${fmt(l.date_rappel)}` : ''}
                {autres > 0 ? ` · + ${autres} autre(s)${vue === 'a_livrer' ? ' sur la période' : ''}` : ''}
              </Text>
            </div>
          </div>
        )
      },
    },
    {
      title: 'Alertes', key: 'alertes',
      render: (_, p) => (
        <Space size={4} wrap>
          {p.retards > 0 && <Tag color="error" style={{ fontSize: 14 }}>{p.retards} en retard</Tag>}
          {p.rappels > 0 && <Tag color="warning" style={{ fontSize: 14 }}>Rappel à faire</Tag>}
          {p.finProche && <Tag color="gold" style={{ fontSize: 14 }}>Fin de traitement proche</Tag>}
        </Space>
      ),
    },
    {
      title: '', key: 'actions', align: 'right', fixed: 'right',
      render: (_, p) => {
        if (!p.traitements.length) {
          return (
            <RowActions principales={[{
              key: 'new', label: 'Commencer un traitement', icon: <PlusOutlined />, onClick: () => onNouveauTraitement(p.id),
            }]} />
          )
        }
        const l = p.prochaine
        return (
          <RowActions
            principales={[
              l && { key: 'livrer', label: 'Marquer livrée', icon: <CheckOutlined />, primary: true, onClick: () => onLivraison({ mode: 'livrer', livraison: l }) },
              !l && { key: 'fiche', label: 'Ouvrir la fiche', icon: <FolderOpenOutlined />, onClick: () => onOuvrir(p.id) },
            ]}
            autres={[
              l && { key: 'reporter', label: 'Reporter cette livraison', icon: <CalendarOutlined />, onClick: () => onLivraison({ mode: 'edit', livraison: l }) },
              l && { key: 'fiche', label: 'Ouvrir la fiche du patient', icon: <FolderOpenOutlined />, onClick: () => onOuvrir(p.id) },
              { key: 'new', label: 'Nouveau traitement pour ce patient', icon: <PlusOutlined />, onClick: () => onNouveauTraitement(p.id) },
            ]}
          />
        )
      },
    },
  ]

  return (
    <div style={{ background: COULEURS.blanc, borderRadius: 20, padding: 20, border: `1px solid ${COULEURS.ligneDouce}`, marginBottom: 20 }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <Segmented value={vue} onChange={setVue} options={VUES} size="large" />
        {vue === 'a_livrer' && (
          <Space size={8} wrap>
            <Text type="secondary">dans les</Text>
            <Segmented value={periode} onChange={setPeriode} options={PERIODES} />
          </Space>
        )}
        <div style={{ flex: 1 }} />
        <Input.Search
          placeholder="Rechercher un patient (nom, téléphone, pathologie)"
          allowClear
          size="large"
          style={{ width: 360, maxWidth: '100%' }}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>
      {vue === 'a_livrer' && (
        <Text type="secondary" style={{ display: 'block', marginBottom: 10, fontSize: 16 }}>
          Les livraisons en retard et les rappels à faire sont toujours affichés. Cliquez sur un patient pour ouvrir sa fiche.
        </Text>
      )}
      <Table
        columns={columns}
        dataSource={lignes}
        rowKey="id"
        loading={loading}
        scroll={{ x: 'max-content' }}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        onRow={p => ({
          onClick: () => onOuvrir(p.id),
          style: { cursor: 'pointer', ...(p.retards > 0 ? { background: TONS_STATUT.danger.fond } : {}) },
        })}
        locale={{
          emptyText: <Empty description={vue === 'a_livrer' ? 'Aucune livraison à faire sur la période' : 'Aucun patient'} />,
        }}
      />
    </div>
  )
}
