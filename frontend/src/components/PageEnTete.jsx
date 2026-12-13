import { Space, Typography } from 'antd'

const { Title, Text } = Typography

// En-tête commun des pages liste : titre (+ sous-titre) à gauche,
// bouton(s) d'action principale à droite (« + Nouveau BL »…).
// <PageEnTete titre="Bons de livraison" sousTitre="…" actions={<Button type="primary">…</Button>} />
export default function PageEnTete({ titre, sousTitre, actions, icone, style }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 12,
        marginBottom: 20,
        ...style,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <Title level={3} style={{ margin: 0, color: '#1e293b', display: 'flex', alignItems: 'center', gap: 10 }}>
          {icone}
          {titre}
        </Title>
        {sousTitre && (
          <Text type="secondary" style={{ fontSize: 15 }}>{sousTitre}</Text>
        )}
      </div>
      {actions && (
        <Space size={10} wrap>
          {actions}
        </Space>
      )}
    </div>
  )
}
