import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer'
import { PdfEntete, PdfPied } from './StockPdfCommon'
import { fmtQte, fmtDateHeure, grouperParType, perimetreLabel, pdfTxt } from '../../utils/stock'

const s = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 8.5, color: '#1a2332', backgroundColor: '#ffffff', padding: '20 28 44' },

  infoRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, marginBottom: 10 },
  docType: { fontSize: 17, fontFamily: 'Helvetica-Bold', marginBottom: 2 },
  docNum: { fontSize: 11, fontFamily: 'Helvetica-Bold' },
  box: { width: 230, borderWidth: 0.5, borderColor: '#cbd5e1', borderRadius: 4, padding: '7 10' },
  kv: { flexDirection: 'row', marginBottom: 2 },
  k: { fontSize: 8, color: '#64748b', width: 70 },
  v: { fontSize: 8, fontFamily: 'Helvetica-Bold', flex: 1 },
  aveugle: { fontSize: 7.5, color: '#b45309', marginTop: 3 },

  table: { borderWidth: 0.5, borderColor: '#94a3b8', borderRadius: 2 },
  head: { flexDirection: 'row', padding: '5 6' },
  th: { fontSize: 7, fontFamily: 'Helvetica-Bold', color: '#ffffff', textTransform: 'uppercase' },
  groupRow: { padding: '5 6', backgroundColor: '#e2e8f0', borderTopWidth: 0.5, borderTopColor: '#94a3b8' },
  groupTxt: { fontSize: 8.5, fontFamily: 'Helvetica-Bold' },
  row: { flexDirection: 'row', minHeight: 22, alignItems: 'center', borderTopWidth: 0.5, borderTopColor: '#cbd5e1' },
  rowAlt: { backgroundColor: '#f8fafc' },
  cell: { paddingHorizontal: 6, paddingVertical: 4 },
  td: { fontSize: 8 },
  tdRef: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  num: { fontSize: 8, textAlign: 'right' },
  saisie: { alignSelf: 'stretch', borderLeftWidth: 0.5, borderLeftColor: '#94a3b8' },

  cRef: { width: 78 }, cDes: { flex: 1 }, cUn: { width: 40 }, cTh: { width: 58, textAlign: 'right' },
  cQte: { width: 92 }, cObs: { width: 120 },

  sigRow: { flexDirection: 'row', marginTop: 22, gap: 18 },
  sigItem: { flex: 1, flexDirection: 'row', alignItems: 'flex-end' },
  sigLabel: { fontSize: 9, fontFamily: 'Helvetica-Bold', marginRight: 6 },
  sigLine: { flex: 1, borderBottomWidth: 0.7, borderBottomColor: '#475569', height: 14 },
})

export default function FeuilleComptagePDF({ inventaire, entreprise = {} }) {
  const E = entreprise
  const primary = E.couleurPrimaire || '#0d2c6e'
  const accent  = E.couleurAccent || '#f06020'
  const aveugle = !!inventaire?.comptage_aveugle
  const groupes = grouperParType(inventaire?.lignes || [])

  return (
    <Document title={`Feuille de comptage ${inventaire?.numero || ''}`} author={E.nom || 'Inventaire'}>
      <Page size="A4" style={s.page}>
        <PdfEntete entreprise={E} />

        <View style={s.infoRow}>
          <View>
            <Text style={s.docType}>FEUILLE DE COMPTAGE</Text>
            <Text style={[s.docNum, { color: accent }]}>N° : {inventaire?.numero}</Text>
          </View>
          <View style={s.box}>
            <View style={s.kv}><Text style={s.k}>Date :</Text><Text style={s.v}>{fmtDateHeure(inventaire?.date_creation)}</Text></View>
            <View style={s.kv}><Text style={s.k}>Périmètre :</Text><Text style={s.v}>{perimetreLabel(inventaire)}</Text></View>
            <View style={s.kv}><Text style={s.k}>Produits :</Text><Text style={s.v}>{inventaire?.lignes?.length || 0}</Text></View>
            {aveugle && <Text style={s.aveugle}>Comptage à l'aveugle : stock théorique non communiqué</Text>}
          </View>
        </View>

        <View style={s.table}>
          <View style={[s.head, { backgroundColor: primary }]} fixed>
            <Text style={[s.th, s.cRef]}>Référence</Text>
            <Text style={[s.th, s.cDes]}>Désignation</Text>
            <Text style={[s.th, s.cUn]}>Unité</Text>
            {!aveugle && <Text style={[s.th, s.cTh]}>Théorique</Text>}
            <Text style={[s.th, s.cQte, { paddingLeft: 6 }]}>Quantité comptée</Text>
            <Text style={[s.th, s.cObs, { paddingLeft: 6 }]}>Observations</Text>
          </View>

          {groupes.map(g => (
            <View key={g.type}>
              <View style={s.groupRow} wrap={false} minPresenceAhead={30}>
                <Text style={[s.groupTxt, { color: primary }]}>{g.type}</Text>
              </View>
              {g.lignes.map((l, i) => (
                <View key={l.id ?? i} style={[s.row, i % 2 === 1 ? s.rowAlt : {}]} wrap={false}>
                  <Text style={[s.tdRef, s.cRef, s.cell]}>{l.reference}</Text>
                  <Text style={[s.td, s.cDes, s.cell]}>{l.nom}</Text>
                  <Text style={[s.td, s.cUn, s.cell]}>{l.unite}</Text>
                  {!aveugle && <Text style={[s.num, s.cTh, s.cell]}>{pdfTxt(fmtQte(l.stock_theorique))}</Text>}
                  <View style={[s.cQte, s.saisie]} />
                  <View style={[s.cObs, s.saisie]} />
                </View>
              ))}
            </View>
          ))}
        </View>

        <View style={s.sigRow} wrap={false}>
          <View style={s.sigItem}><Text style={s.sigLabel}>Compté par :</Text><View style={s.sigLine} /></View>
          <View style={s.sigItem}><Text style={s.sigLabel}>Date :</Text><View style={s.sigLine} /></View>
          <View style={s.sigItem}><Text style={s.sigLabel}>Signature :</Text><View style={s.sigLine} /></View>
        </View>

        <PdfPied entreprise={E} gauche={`Feuille de comptage ${inventaire?.numero || ''}`} />
      </Page>
    </Document>
  )
}
