import { COULEURS, TONS_STATUT } from '../../theme'

// Onglets de filtre en grandes pilules (48 px) : l'onglet actif est plein graphite,
// les autres blancs à bordure 2 px. Un onglet « danger » avec un compteur > 0 passe en rouge.
// <OngletsPilules
//   label="Filtrer les factures"
//   actif="toutes"
//   onChange={(cle) => …}
//   items={[{ cle: 'toutes', libelle: 'Toutes', compte: 128 }, { cle: 'retard', libelle: 'En retard', compte: 3, danger: true }]}
// />
export default function OngletsPilules({ items, actif, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
      {items.map(item => {
        const selectionne = item.cle === actif
        const alerte = item.danger && item.compte > 0
        let style = { background: COULEURS.blanc, color: COULEURS.texte, border: `2px solid ${COULEURS.ligne}` }
        if (alerte) style = { background: TONS_STATUT.danger.fond, color: TONS_STATUT.danger.couleur, border: '2px solid #f3b9b3' }
        if (selectionne) style = { background: COULEURS.graphite, color: COULEURS.blanc, border: `2px solid ${COULEURS.graphite}` }
        return (
          <button
            key={item.cle}
            type="button"
            role="tab"
            aria-selected={selectionne}
            onClick={() => onChange(item.cle)}
            style={{
              height: 48,
              padding: '0 20px',
              borderRadius: 999,
              font: 'inherit',
              fontSize: 16,
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              ...style,
            }}
          >
            {item.libelle}
            {item.compte != null && ` · ${item.compte}`}
          </button>
        )
      })}
    </div>
  )
}
