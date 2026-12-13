import { Text, View, Image, StyleSheet } from '@react-pdf/renderer'

// En-tête, pied de page et filigrane communs aux PDF du module Stock / Inventaire
// (même rendu que BLPDF / FacturePDF : logo, coordonnées société, séparateur couleur primaire)

const s = StyleSheet.create({
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: '0 0 10' },
  logoBox: { flex: 1 },
  logo: { height: 46, objectFit: 'contain', objectPositionX: 0 },
  logoPlaceholder: { fontSize: 16, fontFamily: 'Helvetica-Bold' },
  companyBlock: { alignItems: 'flex-end', paddingLeft: 16 },
  companyName: { fontSize: 12, fontFamily: 'Helvetica-Bold', marginBottom: 3 },
  companyLine: { fontSize: 7.5, color: '#475569', marginBottom: 1.5, textAlign: 'right' },
  iceText: { fontSize: 7.5, fontFamily: 'Helvetica-Bold', marginTop: 3, textAlign: 'right' },
  separator: { height: 2 },
  footer: {
    position: 'absolute', bottom: 16, left: 28, right: 28,
    borderTopWidth: 0.5, borderTopColor: '#cbd5e1',
    paddingTop: 6, flexDirection: 'row', justifyContent: 'space-between',
  },
  footerText: { fontSize: 7, color: '#94a3b8' },
  watermark: {
    position: 'absolute', top: '42%', left: 0, right: 0,
    textAlign: 'center', fontSize: 90, fontFamily: 'Helvetica-Bold',
    color: '#dc2626', opacity: 0.1, transform: 'rotate(-28deg)',
  },
})

export function PdfEntete({ entreprise = {} }) {
  const E = entreprise
  const primary = E.couleurPrimaire || '#0d2c6e'
  return (
    <View>
      <View style={s.headerRow}>
        <View style={s.logoBox}>
          {E.logo
            ? <Image src={E.logo} style={s.logo} />
            : <Text style={[s.logoPlaceholder, { color: primary }]}>{E.nom || 'Votre société'}</Text>}
        </View>
        <View style={s.companyBlock}>
          {E.nom       && <Text style={[s.companyName, { color: primary }]}>{E.nom}</Text>}
          {E.adresse   && <Text style={s.companyLine}>{E.adresse}</Text>}
          {E.ville     && <Text style={s.companyLine}>{E.ville}</Text>}
          {E.telephone && <Text style={s.companyLine}>{E.telephone}</Text>}
          {E.ice       && <Text style={[s.iceText, { color: primary }]}>ICE : {E.ice}</Text>}
          {E.rc        && <Text style={[s.companyLine, { fontFamily: 'Helvetica-Bold' }]}>RC : {E.rc}</Text>}
        </View>
      </View>
      <View style={[s.separator, { backgroundColor: primary }]} />
    </View>
  )
}

export function PdfPied({ entreprise = {}, gauche }) {
  const E = entreprise
  const txt = gauche || E.piedDePage || [E.nom, E.adresse, E.ville].filter(Boolean).join('  —  ')
  return (
    <View style={s.footer} fixed>
      <Text style={s.footerText}>{txt}</Text>
      <Text style={s.footerText} render={({ pageNumber, totalPages }) => `Page ${pageNumber} / ${totalPages}`} />
    </View>
  )
}

export function PdfFiligrane({ texte }) {
  return <Text style={s.watermark} fixed>{texte}</Text>
}
