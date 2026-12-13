import { ArrowDownOutlined, ArrowUpOutlined } from '@ant-design/icons'
import { COULEURS, POLICE_TITRE } from '../../theme'

const fmt = (v) => Number(v || 0).toLocaleString('fr-FR', { maximumFractionDigits: 0 })

// Panneau graphite « Ce mois-ci » : chiffre d'affaires du mois, part déjà soldée
// des factures du mois et barres des 6 derniers mois (mois en cours en bleu).
// Affichage seul : tous les montants sont calculés par la page.
export default function PanneauMois({
  ca, variation, moisPrecedent, factureTTC, resteTTC, barres,
}) {
  const solde = Math.max(0, factureTTC - resteTTC)
  const pctSolde = factureTTC > 0 ? Math.min(100, Math.round(solde / factureTTC * 100)) : 0
  const max = Math.max(0, ...barres.map(b => b.CA))

  return (
    <section
      style={{
        background: COULEURS.graphite,
        color: COULEURS.blanc,
        borderRadius: 20,
        padding: '26px 28px',
        boxSizing: 'border-box',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 20,
      }}
    >
      <h2 style={{ margin: 0, fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 24, color: COULEURS.blanc }}>
        Ce mois-ci
      </h2>

      <div>
        <div style={{ color: COULEURS.menuDiscret, fontSize: 15 }}>Chiffre d'affaires des bons livrés</div>
        <div style={{ fontFamily: POLICE_TITRE, fontSize: 36, fontWeight: 600, lineHeight: 1.2 }}>
          {fmt(ca)} MAD
        </div>
        <div style={{ color: COULEURS.menuDiscret, fontSize: 15, marginTop: 4 }}>
          {variation !== null ? (
            <>
              {variation >= 0 ? <ArrowUpOutlined /> : <ArrowDownOutlined />}
              {' '}{variation >= 0 ? '+' : '−'}{Math.abs(variation).toFixed(1)} % par rapport à {moisPrecedent}
            </>
          ) : (
            'Pas de données le mois précédent'
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ color: COULEURS.menuDiscret, fontSize: 15 }}>
          Factures du mois : {fmt(factureTTC)} MAD TTC
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 15 }}>
          <span>Réglé ou crédité {fmt(solde)}</span>
          <span style={{ color: '#9ec2ff' }}>Reste à encaisser {fmt(resteTTC)}</span>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pctSolde}
          aria-label="Part des factures du mois déjà soldée"
          style={{ height: 14, borderRadius: 8, background: COULEURS.menuLigne, overflow: 'hidden' }}
        >
          <div style={{ width: `${pctSolde}%`, height: '100%', background: COULEURS.bleu, borderRadius: 8 }} />
        </div>
      </div>

      <div
        role="img"
        aria-label={`Chiffre d'affaires des 6 derniers mois : ${barres.map(b => `${b.label} ${fmt(b.CA)} MAD`).join(', ')}`}
        style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 130, paddingTop: 8 }}
      >
        {barres.map((b, i) => {
          const actuel = i === barres.length - 1
          const h = max > 0 ? Math.max(b.CA > 0 ? 4 : 0, Math.round(b.CA / max * 92)) : 0
          return (
            <div
              key={b.label}
              title={`${b.label} : ${fmt(b.CA)} MAD`}
              style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 6, height: '100%' }}
            >
              <div style={{ width: '100%', height: h, background: actuel ? COULEURS.bleu : '#4b5869', borderRadius: 6 }} />
              <span style={{ fontSize: 13, color: actuel ? COULEURS.blanc : COULEURS.menuDiscret, fontWeight: actuel ? 700 : 400 }}>
                {b.label}
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}
