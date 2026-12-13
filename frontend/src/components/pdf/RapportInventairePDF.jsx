import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer'
import { PdfEntete, PdfPied, PdfFiligrane } from './StockPdfCommon'
import {
  fmtQte, fmtEcart, fmtMontant, fmtDateHeure, perimetreLabel, motifLabel,
  calculerTotauxEcarts, STATUT_INVENTAIRE, pdfTxt,
} from '../../utils/stock'

const s = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 8.5, color: '#1a2332', backgroundColor: '#ffffff', padding: '20 28 44' },

  infoRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, marginBottom: 10 },
  docType: { fontSize: 17, fontFamily: 'Helvetica-Bold', marginBottom: 2 },
  docNum: { fontSize: 11, fontFamily: 'Helvetica-Bold' },
  provisoire: { marginTop: 5, fontSize: 9, fontFamily: 'Helvetica-Bold', color: '#dc2626' },
  box: { width: 260, borderWidth: 0.5, borderColor: '#cbd5e1', borderRadius: 4, padding: '7 10' },
  kv: { flexDirection: 'row', marginBottom: 2, alignItems: 'center' },
  k: { fontSize: 8, color: '#64748b', width: 80 },
  v: { fontSize: 8, fontFamily: 'Helvetica-Bold', flex: 1 },
  badge: { borderRadius: 3, padding: '1 6', fontSize: 7.5, fontFamily: 'Helvetica-Bold', color: '#ffffff' },

  table: { borderWidth: 0.5, borderColor: '#94a3b8', borderRadius: 2 },
  head: { flexDirection: 'row', padding: '5 6' },
  th: { fontSize: 7, fontFamily: 'Helvetica-Bold', color: '#ffffff', textTransform: 'uppercase' },
  row: { flexDirection: 'row', padding: '4 6', borderTopWidth: 0.5, borderTopColor: '#e2e8f0' },
  rowAlt: { backgroundColor: '#f8fafc' },
  td: { fontSize: 8 },
  tdRef: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  num: { fontSize: 8, textAlign: 'right' },
  numB: { fontSize: 8, textAlign: 'right', fontFamily: 'Helvetica-Bold' },
  pos: { color: '#16a34a' }, neg: { color: '#dc2626' }, muted: { color: '#94a3b8' },

  cRef: { width: 80 }, cDes: { flex: 1, paddingRight: 6 }, cTh: { width: 58, textAlign: 'right' },
  cCo: { width: 58, textAlign: 'right' }, cEc: { width: 52, textAlign: 'right' },
  cMo: { width: 88, paddingLeft: 10 }, cVv: { width: 82, textAlign: 'right' }, cVa: { width: 82, textAlign: 'right' },

  totWrap: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, gap: 14 },
  resume: { flex: 1, borderWidth: 0.5, borderColor: '#cbd5e1', borderRadius: 4, padding: '8 12' },
  resumeTitle: { fontSize: 7, fontFamily: 'Helvetica-Bold', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 },
  totBox: { width: 380, borderWidth: 0.5, borderColor: '#94a3b8', borderRadius: 3 },
  totHead: { flexDirection: 'row', padding: '5 12' },
  totRow: { flexDirection: 'row', padding: '5 12', borderTopWidth: 0.5, borderTopColor: '#e2e8f0' },
  totL: { flex: 1, fontSize: 8.5, color: '#475569' },
  totV: { width: 110, fontSize: 8.5, fontFamily: 'Helvetica-Bold', textAlign: 'right' },
  totTh: { width: 110, fontSize: 7.5, fontFamily: 'Helvetica-Bold', color: '#ffffff', textAlign: 'right', textTransform: 'uppercase' },
  note: { fontSize: 7.5, color: '#b45309', padding: '4 12', borderTopWidth: 0.5, borderTopColor: '#e2e8f0' },

  sigRow: { flexDirection: 'row', marginTop: 16, gap: 14 },
  sigBox: { flex: 1, borderWidth: 0.5, borderColor: '#cbd5e1', borderRadius: 4, padding: '8 12', minHeight: 70 },
  sigLabel: { fontSize: 7, fontFamily: 'Helvetica-Bold', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5 },
})

export default function RapportInventairePDF({ inventaire, entreprise = {} }) {
  const E = entreprise
  const primary   = E.couleurPrimaire || '#0d2c6e'
  const accent    = E.couleurAccent || '#f06020'
  const devise    = E.devise || 'MAD'
  const inv       = inventaire || {}
  const lignes    = inv.lignes || []
  const provisoire = inv.statut !== 'validé'
  const statut    = STATUT_INVENTAIRE[inv.statut] || { label: inv.statut, pdf: '#64748b' }
  const calc      = calculerTotauxEcarts(lignes)
  const t         = { ...calc, ...(inv.totaux || {}) }
  const masque    = inv.comptage_aveugle && inv.statut === 'en_cours'
  const m  = (v) => pdfTxt(fmtMontant(v))
  // Comptage aveugle provisoire : écarts non communiqués → « — » (et non « +0,00 »)
  const mAbs = (v) => (masque ? '—' : v ? pdfTxt(fmtMontant(-Math.abs(Number(v)))) : m(0))
  const mPos = (v) => (masque ? '—' : `+${pdfTxt(fmtMontant(Math.abs(Number(v || 0))))}`)
  const signe = (v) => (masque ? {} : v > 0 ? s.pos : v < 0 ? s.neg : {})
  const mSigne = (v) => (masque || v == null ? '—' : `${v > 0 ? '+' : ''}${m(v)}`)

  return (
    <Document title={`Rapport d'inventaire ${inv.numero || ''}`} author={E.nom || 'Inventaire'}>
      <Page size="A4" orientation="landscape" style={s.page}>
        {provisoire && <PdfFiligrane texte="PROVISOIRE" />}
        <PdfEntete entreprise={E} />

        <View style={s.infoRow}>
          <View>
            <Text style={s.docType}>RAPPORT D'INVENTAIRE</Text>
            <Text style={[s.docNum, { color: accent }]}>N° : {inv.numero}</Text>
            {provisoire && <Text style={s.provisoire}>PROVISOIRE — inventaire non validé, écarts non appliqués au stock</Text>}
          </View>
          <View style={s.box}>
            <View style={s.kv}><Text style={s.k}>Créé le :</Text><Text style={s.v}>{fmtDateHeure(inv.date_creation)}</Text></View>
            <View style={s.kv}><Text style={s.k}>Validé le :</Text><Text style={s.v}>{fmtDateHeure(inv.date_validation)}</Text></View>
            <View style={s.kv}>
              <Text style={s.k}>Statut :</Text>
              <Text style={[s.badge, { backgroundColor: statut.pdf }]}>{statut.label}</Text>
            </View>
            <View style={s.kv}><Text style={s.k}>Périmètre :</Text><Text style={s.v}>{perimetreLabel(inv)}</Text></View>
            {inv.comptage_aveugle && <View style={s.kv}><Text style={s.k}>Mode :</Text><Text style={s.v}>Comptage à l'aveugle</Text></View>}
          </View>
        </View>

        <View style={s.table}>
          <View style={[s.head, { backgroundColor: primary }]} fixed>
            <Text style={[s.th, s.cRef]}>Référence</Text>
            <Text style={[s.th, s.cDes]}>Désignation</Text>
            <Text style={[s.th, s.cTh]}>Théorique</Text>
            <Text style={[s.th, s.cCo]}>Compté</Text>
            <Text style={[s.th, s.cEc]}>Écart</Text>
            <Text style={[s.th, s.cMo]}>Motif</Text>
            <Text style={[s.th, s.cVv]}>Écart val. vente</Text>
            <Text style={[s.th, s.cVa]}>Écart val. achat</Text>
          </View>
          {lignes.map((l, i) => {
            const nonCompte = l.quantite_comptee == null
            const ecart = l.ecart
            return (
              <View key={l.id ?? i} style={[s.row, i % 2 === 1 ? s.rowAlt : {}]} wrap={false}>
                <Text style={[s.tdRef, s.cRef]}>{l.reference}</Text>
                <Text style={[s.td, s.cDes]}>{l.nom} <Text style={s.muted}>({l.unite})</Text></Text>
                <Text style={[s.num, s.cTh, masque ? s.muted : {}]}>{masque ? 'masqué' : pdfTxt(fmtQte(l.stock_theorique))}</Text>
                <Text style={[s.num, s.cCo, nonCompte ? s.muted : {}]}>
                  {nonCompte ? (provisoire ? 'non compté' : 'inchangé') : pdfTxt(fmtQte(l.quantite_comptee))}
                </Text>
                <Text style={[s.numB, s.cEc, signe(ecart)]}>{ecart == null ? '—' : pdfTxt(fmtEcart(ecart))}</Text>
                <Text style={[s.td, s.cMo]}>{ecart ? (motifLabel(l.motif) || 'Inventaire') : ''}</Text>
                <Text style={[s.num, s.cVv, signe(l.ecart_valeur_vente)]}>{ecart ? mSigne(l.ecart_valeur_vente) : '—'}</Text>
                <Text style={[s.num, s.cVa, signe(l.ecart_valeur_achat)]}>{ecart ? mSigne(l.ecart_valeur_achat) : '—'}</Text>
              </View>
            )
          })}
        </View>

        <View style={s.totWrap} wrap={false}>
          <View style={s.resume}>
            <Text style={s.resumeTitle}>Résumé</Text>
            <Text style={s.td}>Lignes : {t.nb_lignes}   ·   Comptées : {t.nb_comptees}   ·   Avec écart : {masque || t.nb_ecarts == null ? '—' : t.nb_ecarts}</Text>
            {inv.notes ? <Text style={[s.td, { marginTop: 6, color: '#475569' }]}>Notes : {inv.notes}</Text> : null}
            {masque && <Text style={[s.td, { marginTop: 6, color: '#b45309' }]}>Comptage à l'aveugle : écarts révélés après validation.</Text>}
          </View>
          <View style={s.totBox}>
            <View style={[s.totHead, { backgroundColor: primary }]}>
              <Text style={[s.totL, { color: '#ffffff', fontFamily: 'Helvetica-Bold', fontSize: 8.5 }]}>Totaux ({devise})</Text>
              <Text style={s.totTh}>Prix de vente</Text>
              <Text style={s.totTh}>Prix d'achat</Text>
            </View>
            <View style={s.totRow}>
              <Text style={s.totL}>Gains (excédents)</Text>
              <Text style={[s.totV, masque ? s.muted : s.pos]}>{mPos(t.gains_vente)}</Text>
              <Text style={[s.totV, masque ? s.muted : s.pos]}>{mPos(t.gains_achat)}</Text>
            </View>
            <View style={s.totRow}>
              <Text style={s.totL}>Pertes (manquants)</Text>
              <Text style={[s.totV, masque ? s.muted : s.neg]}>{mAbs(t.pertes_vente)}</Text>
              <Text style={[s.totV, masque ? s.muted : s.neg]}>{mAbs(t.pertes_achat)}</Text>
            </View>
            <View style={s.totRow}>
              <Text style={[s.totL, { fontFamily: 'Helvetica-Bold', color: '#1a2332' }]}>Écart net</Text>
              <Text style={[s.totV, signe(t.ecart_net_vente)]}>{mSigne(t.ecart_net_vente)}</Text>
              <Text style={[s.totV, signe(t.ecart_net_achat)]}>{mSigne(t.ecart_net_achat)}</Text>
            </View>
            {!masque && calc.nb_sans_prix_achat > 0 && (
              <Text style={s.note}>{calc.nb_sans_prix_achat} écart(s) sur des produits sans prix d'achat, exclu(s) de la valorisation achat</Text>
            )}
          </View>
        </View>

        <View style={s.sigRow} wrap={false}>
          <View style={s.sigBox}><Text style={s.sigLabel}>Responsable</Text></View>
          <View style={s.sigBox}><Text style={s.sigLabel}>Comptable</Text></View>
        </View>

        <PdfPied entreprise={E} gauche={`Rapport d'inventaire ${inv.numero || ''}${provisoire ? ' — PROVISOIRE' : ''}`} />
      </Page>
    </Document>
  )
}
