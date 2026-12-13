import { Button } from 'antd'
import { CheckCircleOutlined } from '@ant-design/icons'
import { COULEURS, POLICE_TITRE, TONS_STATUT } from '../../theme'

// Bloc « À faire aujourd'hui » : une phrase par ligne et un seul bouton.
// lignes : [{ cle, ton, icone, phrase, detail, bouton, onClick, raccourcis? }]
// raccourcis : [{ cle, libelle, onClick }] petits boutons directs sous la phrase (ex. commander un produit)
// La première ligne (la plus importante) porte le seul bouton bleu plein.
export default function BlocAFaire({ lignes }) {
  const n = lignes.length
  return (
    <section
      style={{
        background: COULEURS.blanc,
        border: `1px solid ${COULEURS.ligneDouce}`,
        borderRadius: 20,
        padding: '26px 28px',
        boxSizing: 'border-box',
        height: '100%',
      }}
    >
      <h2 style={{ margin: '0 0 6px', fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 24, color: COULEURS.graphite }}>
        À faire aujourd'hui
      </h2>
      <p style={{ margin: '0 0 18px', color: COULEURS.texteSecond, fontSize: 17 }}>
        {n === 0
          ? 'Rien d\'urgent pour le moment.'
          : n === 1 ? 'Une chose demande votre attention' : `${n} choses demandent votre attention`}
      </p>

      {n === 0 ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '16px 0', borderTop: `1px solid ${COULEURS.ligneDouce}` }}>
          <span
            aria-hidden="true"
            style={{
              width: 40, height: 40, borderRadius: 12, flexShrink: 0, fontSize: 20,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: TONS_STATUT.succes.fond, color: TONS_STATUT.succes.couleur,
            }}
          >
            <CheckCircleOutlined />
          </span>
          <div style={{ fontWeight: 700, fontSize: 17 }}>Tout est à jour. Bonne journée !</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {lignes.map((l, i) => {
            const ton = TONS_STATUT[l.ton] || TONS_STATUT.info
            return (
              <div
                key={l.cle}
                style={{
                  display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center',
                  padding: '16px 0', borderTop: `1px solid ${COULEURS.ligneDouce}`,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 40, height: 40, borderRadius: 12, flexShrink: 0, fontSize: 19,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: ton.fond, color: ton.couleur,
                  }}
                >
                  {l.icone}
                </span>
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 17 }}>{l.phrase}</div>
                  {l.detail && <div style={{ color: COULEURS.texteSecond, fontSize: 15 }}>{l.detail}</div>}
                  {l.raccourcis?.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                      {l.raccourcis.map(r => (
                        <Button key={r.cle} size="small" style={{ minHeight: 38 }} onClick={r.onClick}>{r.libelle}</Button>
                      ))}
                    </div>
                  )}
                </div>
                <Button type={i === 0 ? 'primary' : 'default'} onClick={l.onClick}>
                  {l.bouton}
                </Button>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
