import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer'
import { PdfEntete, PdfPied } from './StockPdfCommon'
import {
  fmtMontant, fmtQte, fmtDateIso, fmtDateHeure, grouperParType, fmtQuantitesParUnite, pdfTxt,
} from '../../utils/stock'

const s = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 8.5, color: '#1a2332', backgroundColor: '#ffffff', padding: '20 28 44' },

  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 10, marginBottom: 8 },
  docType: { fontSize: 17, fontFamily: 'Helvetica-Bold', color: '#1a2332' },
  genere: { fontSize: 7.5, color: '#64748b' },
  filtres: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  filtre: { fontSize: 7.5, borderWidth: 0.5, borderColor: '#cbd5e1', borderRadius: 3, padding: '2 6', color: '#475569' },

  table: { borderWidth: 0.5, borderColor: '#94a3b8', borderRadius: 2 },
  head: { flexDirection: 'row', padding: '5 6' },
  th: { fontSize: 7, fontFamily: 'Helvetica-Bold', color: '#ffffff', textTransform: 'uppercase' },
  groupRow: { flexDirection: 'row', padding: '5 6', backgroundColor: '#e2e8f0', borderTopWidth: 0.5, borderTopColor: '#94a3b8' },
  groupTxt: { fontSize: 8.5, fontFamily: 'Helvetica-Bold' },
  row: { flexDirection: 'row', padding: '4 6', borderTopWidth: 0.5, borderTopColor: '#e2e8f0' },
  rowAlt: { backgroundColor: '#f8fafc' },
  subRow: { flexDirection: 'row', padding: '5 6', borderTopWidth: 0.5, borderTopColor: '#94a3b8', backgroundColor: '#f1f5f9' },
  td: { fontSize: 8 },
  tdRef: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  num: { fontSize: 8, textAlign: 'right' },
  numB: { fontSize: 8, textAlign: 'right', fontFamily: 'Helvetica-Bold' },
  muted: { color: '#94a3b8' },

  cRef: { width: 85 }, cDes: { flex: 1, paddingRight: 6 }, cUn: { width: 42 }, cQte: { width: 60, textAlign: 'right' },
  cPuV: { width: 70, textAlign: 'right' }, cValV: { width: 88, textAlign: 'right' },
  cPuA: { width: 70, textAlign: 'right' }, cValA: { width: 88, textAlign: 'right' },

  totBox: { marginTop: 12, borderWidth: 0.5, borderColor: '#94a3b8', borderRadius: 3, alignSelf: 'flex-end', width: 340 },
  totTitle: { padding: '6 12', fontSize: 9, fontFamily: 'Helvetica-Bold', color: '#ffffff' },
  totRow: { flexDirection: 'row', justifyContent: 'space-between', padding: '5 12', borderTopWidth: 0.5, borderTopColor: '#e2e8f0' },
  totLabel: { fontSize: 8.5, color: '#475569' },
  totValue: { fontSize: 8.5, fontFamily: 'Helvetica-Bold', textAlign: 'right', maxWidth: 190 },
  note: { padding: '5 12', fontSize: 7.5, color: '#b45309', borderTopWidth: 0.5, borderTopColor: '#e2e8f0' },
  empty: { padding: 16, textAlign: 'center', color: '#94a3b8' },
})

export default function EtatStockPDF({ etat, filtres = {}, entreprise = {} }) {
  const E = entreprise
  const primary = E.couleurPrimaire || '#0d2c6e'
  const accent  = E.couleurAccent || '#f06020'
  const devise  = E.devise || 'MAD'
  const lignes  = etat?.lignes || []
  const groupes = grouperParType(lignes)
  const parType = Object.fromEntries((etat?.par_type || []).map(p => [p.type_produit || 'Sans type', p]))
  const t       = etat?.totaux || {}
  const dateTxt = fmtDateIso(etat?.date || filtres.date)

  const etiquettes = [
    filtres.type_produit ? `Type : ${filtres.type_produit}` : 'Tous types',
    filtres.exclure_zero ? 'Produits à zéro exclus' : null,
    filtres.alertes_seulement ? 'Ruptures / stocks faibles seulement' : null,
    filtres.reconstitue ? 'Stock reconstitué à partir des mouvements' : null,
  ].filter(Boolean)

  const m = (v) => pdfTxt(fmtMontant(v))

  return (
    <Document title={`Etat du stock ${dateTxt}`} author={E.nom || 'Etat du stock'}>
      <Page size="A4" orientation="landscape" style={s.page}>
        <PdfEntete entreprise={E} />

        <View style={s.titleRow}>
          <Text style={s.docType}>ÉTAT DU STOCK AU <Text style={{ color: accent }}>{dateTxt}</Text></Text>
          {etat?.genere_le && <Text style={s.genere}>Généré le {fmtDateHeure(etat.genere_le)}</Text>}
        </View>
        <View style={s.filtres}>
          {etiquettes.map(e => <Text key={e} style={s.filtre}>{e}</Text>)}
        </View>

        <View style={s.table}>
          <View style={[s.head, { backgroundColor: primary }]} fixed>
            <Text style={[s.th, s.cRef]}>Référence</Text>
            <Text style={[s.th, s.cDes]}>Désignation</Text>
            <Text style={[s.th, s.cUn]}>Unité</Text>
            <Text style={[s.th, s.cQte]}>Quantité</Text>
            <Text style={[s.th, s.cPuV]}>PU vente</Text>
            <Text style={[s.th, s.cValV]}>Valeur vente</Text>
            <Text style={[s.th, s.cPuA]}>PU achat</Text>
            <Text style={[s.th, s.cValA]}>Valeur achat</Text>
          </View>

          {lignes.length === 0 && <Text style={s.empty}>Aucun produit ne correspond aux filtres.</Text>}

          {groupes.map(g => {
            const st = parType[g.type]
            return (
              <View key={g.type}>
                <View style={s.groupRow} wrap={false} minPresenceAhead={30}>
                  <Text style={[s.groupTxt, { color: primary }]}>{g.type}</Text>
                </View>
                {g.lignes.map((l, i) => (
                  <View key={l.produit_id ?? i} style={[s.row, i % 2 === 1 ? s.rowAlt : {}]} wrap={false}>
                    <Text style={[s.tdRef, s.cRef]}>{l.reference}</Text>
                    <Text style={[s.td, s.cDes]}>{l.nom}</Text>
                    <Text style={[s.td, s.cUn]}>{l.unite}</Text>
                    <Text style={[s.numB, s.cQte]}>{pdfTxt(fmtQte(l.stock))}</Text>
                    <Text style={[s.num, s.cPuV]}>{m(l.prix_vente)}</Text>
                    <Text style={[s.num, s.cValV]}>{m(l.valeur_vente)}</Text>
                    <Text style={[s.num, s.cPuA, l.prix_achat == null ? s.muted : {}]}>{m(l.prix_achat)}</Text>
                    <Text style={[s.num, s.cValA, l.valeur_achat == null ? s.muted : {}]}>{m(l.valeur_achat)}</Text>
                  </View>
                ))}
                {st && (
                  <View style={s.subRow} wrap={false}>
                    <Text style={[s.groupTxt, s.cRef]}>Sous-total</Text>
                    <Text style={[s.td, s.cDes]}>
                      {st.nb_produits} produit(s) — {pdfTxt(fmtQuantitesParUnite(st.quantites_par_unite))}
                    </Text>
                    <Text style={[s.td, s.cUn]} />
                    <Text style={[s.td, s.cQte]} />
                    <Text style={[s.td, s.cPuV]} />
                    <Text style={[s.numB, s.cValV]}>{m(st.valeur_vente)}</Text>
                    <Text style={[s.td, s.cPuA]} />
                    <Text style={[s.numB, s.cValA]}>{m(st.valeur_achat)}</Text>
                  </View>
                )}
              </View>
            )
          })}
        </View>

        <View style={s.totBox} wrap={false}>
          <Text style={[s.totTitle, { backgroundColor: primary }]}>Totaux généraux</Text>
          <View style={s.totRow}>
            <Text style={s.totLabel}>Nombre de produits</Text>
            <Text style={s.totValue}>{t.nb_produits ?? lignes.length}</Text>
          </View>
          <View style={s.totRow}>
            <Text style={s.totLabel}>Quantités totales</Text>
            <Text style={s.totValue}>{pdfTxt(fmtQuantitesParUnite(t.quantites_par_unite))}</Text>
          </View>
          <View style={s.totRow}>
            <Text style={s.totLabel}>Valeur totale au prix de vente</Text>
            <Text style={s.totValue}>{m(t.valeur_vente)} {devise}</Text>
          </View>
          <View style={s.totRow}>
            <Text style={s.totLabel}>Valeur totale au prix d'achat</Text>
            <Text style={[s.totValue, { color: accent }]}>{m(t.valeur_achat)} {devise}</Text>
          </View>
          {t.nb_sans_prix_achat > 0 && (
            <Text style={s.note}>
              {t.nb_sans_prix_achat} produit(s) sans prix d'achat, exclu(s) de la valorisation achat
            </Text>
          )}
        </View>

        <PdfPied entreprise={E} />
      </Page>
    </Document>
  )
}
