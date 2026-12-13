import { Space } from 'antd'
import { COULEURS, POLICE_TITRE } from '../theme'

// En-tête commun des pages liste : titre (+ phrase d'aide) à gauche,
// bouton(s) d'action principale à droite (« + Nouveau BL »…).
// <PageEnTete titre="Bons de livraison" sousTitre="…" actions={<Button type="primary">…</Button>} />
export default function PageEnTete({ titre, sousTitre, actions, icone, style }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 16,
        marginBottom: 24,
        ...style,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <h1
          style={{
            margin: 0,
            fontFamily: POLICE_TITRE,
            fontWeight: 600,
            fontSize: 34,
            lineHeight: 1.15,
            color: COULEURS.graphite,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
          }}
        >
          {icone}
          {titre}
        </h1>
        {sousTitre && (
          <p style={{ margin: '6px 0 0', fontSize: 17, color: COULEURS.texteSecond }}>{sousTitre}</p>
        )}
      </div>
      {actions && (
        <Space size={12} wrap>
          {actions}
        </Space>
      )}
    </div>
  )
}
