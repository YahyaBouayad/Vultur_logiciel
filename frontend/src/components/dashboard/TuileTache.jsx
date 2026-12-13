import { COULEURS, POLICE_TITRE } from '../../theme'

// Grande tuile de tâche du tableau de bord : toute la tuile est un bouton.
// `sombre` : tuile graphite (la tâche la plus courante).
export default function TuileTache({ icone, titre, phrase, onClick, sombre = false }) {
  return (
    <button
      type="button"
      className="vultur-tuile"
      onClick={onClick}
      style={{
        width: '100%',
        height: '100%',
        minHeight: 168,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 14,
        padding: 22,
        boxSizing: 'border-box',
        textAlign: 'left',
        cursor: 'pointer',
        font: 'inherit',
        borderRadius: 20,
        border: `2px solid ${sombre ? COULEURS.graphite : COULEURS.ligneDouce}`,
        background: sombre ? COULEURS.graphite : COULEURS.blanc,
        color: sombre ? COULEURS.blanc : COULEURS.texte,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 26,
          background: sombre ? COULEURS.bleu : COULEURS.bleuTeinte,
          color: sombre ? COULEURS.blanc : COULEURS.bleuAction,
        }}
      >
        {icone}
      </span>
      <span style={{ fontFamily: POLICE_TITRE, fontSize: 22, fontWeight: 600, lineHeight: 1.25, color: sombre ? COULEURS.blanc : COULEURS.graphite }}>
        {titre}
      </span>
      <span style={{ fontSize: 16, lineHeight: 1.4, color: sombre ? COULEURS.menuDiscret : COULEURS.texteSecond }}>
        {phrase}
      </span>
    </button>
  )
}
