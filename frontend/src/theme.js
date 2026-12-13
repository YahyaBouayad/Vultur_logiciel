// Charte graphique Vultur (maquette « graphite et bleu électrique »).
// Le graphite structure, le bleu fait agir : un seul bouton bleu plein par écran.
// Toutes les couleurs de l'interface viennent d'ici ; ne pas recopier les codes en dur.

export const COULEURS = {
  // Menu latéral
  menuFond:      '#141a22',
  menuSelection: '#2c3644',
  menuLigne:     '#343f4f',
  menuTexte:     '#dde2e9',
  menuTitres:    '#9aa6b6',
  menuDiscret:   '#d0d6df',

  // Structure et texte
  graphite:      '#1f2733', // titres, boutons secondaires, panneau « Ce mois-ci »
  texte:         '#1a1f27',
  texteSecond:   '#4b5462',
  fond:          '#f3f4f6',
  blanc:         '#ffffff',
  ligne:         '#dfe4ef',
  ligneDouce:    '#e3e8f2',
  survolLigne:   '#fafafa',

  // Action
  bleu:          '#3b82f6', // repères, graphiques, badges, contour de focus
  bleuAction:    '#2257d6', // bouton principal (texte blanc lisible)
  bleuActionFonce: '#1a46b0',
  bleuTeinte:    '#eef4ff', // fonds d'icône, encart « Reste à payer »
  bleuBordure:   '#bcd2fb',
}

// Statuts : couleur + mot + symbole (reconnaissable même sans distinguer les couleurs)
export const TONS_STATUT = {
  succes: { couleur: '#1f7a4d', fond: '#e3f4ea', symbole: '✓' },
  info:   { couleur: '#1d4ed8', fond: '#e6edfd', symbole: '●' },
  partiel:{ couleur: '#1d4ed8', fond: '#e6edfd', symbole: '◐' },
  neutre: { couleur: '#3b4566', fond: '#eef0f5', symbole: '○' },
  danger: { couleur: '#b42318', fond: '#fde8e6', symbole: '▲' },
  alerte: { couleur: '#8a5a00', fond: '#fff4d6', symbole: '◆' },
}

export const POLICE_TEXTE = "'Atkinson Hyperlegible', system-ui, -apple-system, 'Segoe UI', sans-serif"
export const POLICE_TITRE = "Lexend, 'Atkinson Hyperlegible', system-ui, sans-serif"

// Thème Ant Design appliqué à toute l'application (ConfigProvider dans App.jsx)
export const THEME_ANTD = {
  token: {
    colorPrimary:          COULEURS.bleuAction,
    colorInfo:             COULEURS.bleuAction,
    colorLink:             COULEURS.bleuAction,
    colorSuccess:          TONS_STATUT.succes.couleur,
    colorError:            TONS_STATUT.danger.couleur,
    colorText:             COULEURS.texte,
    colorTextHeading:      COULEURS.graphite,
    colorTextSecondary:    COULEURS.texteSecond,
    colorTextDescription:  COULEURS.texteSecond,
    colorBgLayout:         COULEURS.fond,
    colorBorder:           '#cfd5e0',
    colorBorderSecondary:  COULEURS.ligneDouce,
    fontFamily:            POLICE_TEXTE,
    fontSize:              16,
    controlHeight:         44,
    controlHeightLG:       52,
    controlHeightSM:       34,
    borderRadius:          12,
    borderRadiusLG:        20,
    borderRadiusSM:        8,
    boxShadowTertiary:     'none',
  },
  components: {
    Button: {
      fontWeight:          700,
      primaryShadow:       'none',
      defaultShadow:       'none',
      dangerShadow:        'none',
      defaultColor:        COULEURS.graphite,
      defaultBorderColor:  '#c9d0dc',
      contentFontSizeLG:   18,
      borderRadiusLG:      14,
    },
    Card: {
      headerFontSize:      20,
      boxShadowTertiary:   'none',
    },
    Table: {
      headerBg:            '#f7f8fa',
      headerColor:         COULEURS.texteSecond,
      rowHoverBg:          COULEURS.survolLigne,
      borderColor:         COULEURS.ligneDouce,
      cellPaddingBlock:    14,
      cellPaddingInline:   12,
      cellFontSize:        15,
      headerBorderRadius:  12,
    },
    Tabs: {
      titleFontSize:       17,
      itemSelectedColor:   COULEURS.graphite,
      inkBarColor:         COULEURS.bleu,
    },
    Drawer: { colorBgMask: 'rgba(20, 26, 34, 0.28)' },
    Modal:  { titleFontSize: 22 },
    Segmented: {
      itemSelectedBg:      COULEURS.graphite,
      itemSelectedColor:   COULEURS.blanc,
      trackBg:             '#e8ebf0',
    },
    Progress: { defaultColor: COULEURS.bleu, remainingColor: '#e3e8f2' },
  },
}
