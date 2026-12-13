import { useState } from 'react'
import { Drawer, Card, Row, Col, Space, Typography, Button, Tabs } from 'antd'
import { PhoneOutlined, MailOutlined, EnvironmentOutlined, UserOutlined } from '@ant-design/icons'
import RowActions from '../RowActions'
import { COULEURS, POLICE_TITRE } from '../../theme'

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
      <span style={{ color: COULEURS.texteSecond }}>{icone}</span>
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
      <Card size="small" style={{ borderRadius: 20, marginBottom: 16 }} styles={{ body: { padding: '16px 20px' } }}>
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
          <div style={{ width: 44, height: 44, borderRadius: 14, background: COULEURS.bleuTeinte, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, color: COULEURS.bleuAction, flexShrink: 0 }}>
            {icone?.(record) || <UserOutlined />}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 22, lineHeight: 1.3, color: COULEURS.graphite }}>{record.nom}</div>
            <div style={{ fontSize: 15, color: COULEURS.texteSecond, fontWeight: 400 }}>{sousTitre?.(record)}</div>
          </div>
        </div>
      )}
      open={open && !!record}
      onClose={onClose}
      size={largeur}
      styles={{ body: { padding: '20px 24px', background: COULEURS.fond } }}
    >
      {record && (
        <ContenuFiche key={`${record.id}-${ouverture}`} record={record} ongletInitial={ongletInitial} {...reste} />
      )}
    </Drawer>
  )
}
