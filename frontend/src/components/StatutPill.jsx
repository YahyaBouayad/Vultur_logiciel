import { TONS_STATUT } from '../theme'

// Pastille de statut : couleur + symbole + mot, lisible même sans distinguer les couleurs.
// <StatutPill ton="succes">Payée</StatutPill>
// Tons : succes (✓), partiel (◐), info (●), neutre (○), danger (▲), alerte (◆).
export default function StatutPill({ ton = 'neutre', symbole, taille = 'normal', children, style }) {
  const t = TONS_STATUT[ton] || TONS_STATUT.neutre
  const petit = taille === 'petit'
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: petit ? '3px 10px' : '6px 14px',
        borderRadius: 999,
        background: t.fond,
        color: t.couleur,
        fontWeight: 700,
        fontSize: petit ? 14 : 15,
        lineHeight: 1.3,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      <span aria-hidden="true">{symbole ?? t.symbole}</span>
      {children}
    </span>
  )
}
