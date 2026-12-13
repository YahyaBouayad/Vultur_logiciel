import { useState } from 'react'
import { Drawer, Card, Row, Col, Space, Typography, Button, Tabs } from 'antd'
import { PhoneOutlined, MailOutlined, EnvironmentOutlined, UserOutlined } from '@ant-design/icons'
import RowActions from '../RowActions'

const { Text } = Typography

// ─────────────────────────────────────────────────────────────────────────────
// Fiche d'un tiers (client ou fournisseur) : point central de toutes ses actions.
//   - en-tête : icône, nom, type / ICE
//   - barre de boutons libellés (l'action suivante logique en premier, mise en avant)
//   - coordonnées
//   - onglets (historique, factures impayées…)
//
// Le contenu est remonté à chaque ouverture (key) : l'onglet repart de `ongletInitial`.
// ─────────────────────────────────────────────────────────────────────────────

function Coordonnee({ icone, libelle, children }) {
  return (
    <Space align="start">
      <span style={{ color: '#64748b' }}>{icone}</span>
      {libelle && <Text type="secondary">{libelle} :</Text>}
      {children}
    </Space>
  )
}

function ContenuFiche({ record, ongletInitial, boutons, boutonSupprimer, coordonneesSupp, onglets }) {
  const [onglet, setOnglet] = useState(ongletInitial)
  const ctx = { setOnglet }
  const items = (boutons?.(record, ctx) || []).filter(Boolean)
  const supprimer = boutonSupprimer?.(record, ctx)
  const extras = (coordonneesSupp?.(record) || []).filter(Boolean)
  const listeOnglets = (onglets?.(record, ctx) || []).filter(Boolean)
  const ongletValide = listeOnglets.some(o => o.key === onglet) ? onglet : listeOnglets[0]?.key

  const aucuneCoordonnee = !record.telephone && !record.mail && !record.adresse && !record.contact && extras.length === 0

  return (
    <>
      {/* Actions de la fiche : boutons libellés */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16, alignItems: 'center' }}>
        {items.map(item => (
          <Button
            key={item.key}
            size="large"
            type={item.primary ? 'primary' : 'default'}
            danger={item.danger}
            icon={item.icon}
            disabled={item.disabled}
            onClick={item.onClick}
          >
            {item.label}
          </Button>
        ))}
        {supprimer && (
          <div style={{ marginLeft: 'auto' }}>
            <RowActions size="large" principales={[supprimer]} />
          </div>
        )}
      </div>

      {/* Coordonnées */}
      <Card size="small" style={{ borderRadius: 8, marginBottom: 16 }}>
        <Row gutter={[16, 8]}>
          {record.telephone && (
            <Col xs={24} sm={12}><Coordonnee icone={<PhoneOutlined />}><Text copyable>{record.telephone}</Text></Coordonnee></Col>
          )}
          {record.mail && (
            <Col xs={24} sm={12}><Coordonnee icone={<MailOutlined />}><Text copyable>{record.mail}</Text></Coordonnee></Col>
          )}
          {record.adresse && (
            <Col xs={24}><Coordonnee icone={<EnvironmentOutlined />}><Text>{record.adresse}</Text></Coordonnee></Col>
          )}
          {record.contact && (
            <Col xs={24} sm={12}><Coordonnee icone={<UserOutlined />} libelle="Contact"><Text>{record.contact}</Text></Coordonnee></Col>
          )}
          {extras.map(e => (
            <Col xs={24} sm={e.large ? 24 : 12} key={e.key}>
              <Coordonnee icone={e.icone} libelle={e.libelle}>{e.valeur}</Coordonnee>
            </Col>
          ))}
          {aucuneCoordonnee && (
            <Col xs={24}><Text type="secondary">Aucune coordonnée renseignée</Text></Col>
          )}
        </Row>
      </Card>

      {listeOnglets.length > 0 && (
        <Tabs
          activeKey={ongletValide}
          onChange={setOnglet}
          items={listeOnglets}
          size="large"
          destroyOnHidden={false}
        />
      )}
    </>
  )
}

export default function TiersFiche({
  open, record, onClose, ouverture, ongletInitial, icone, sousTitre, largeur = 760, ...reste
}) {
  return (
    <Drawer
      title={record && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#1e293b', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, color: '#fff', flexShrink: 0 }}>
            {icone?.(record) || <UserOutlined />}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 17, lineHeight: 1.3 }}>{record.nom}</div>
            <div style={{ fontSize: 14, color: '#64748b', fontWeight: 400 }}>{sousTitre?.(record)}</div>
          </div>
        </div>
      )}
      open={open && !!record}
      onClose={onClose}
      size={largeur}
      styles={{ body: { padding: '20px 24px', background: '#f8fafc' } }}
    >
      {record && (
        <ContenuFiche key={`${record.id}-${ouverture}`} record={record} ongletInitial={ongletInitial} {...reste} />
      )}
    </Drawer>
  )
}
