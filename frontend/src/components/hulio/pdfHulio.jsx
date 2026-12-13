import { pdf } from '@react-pdf/renderer'
import FactureHulioPDF from '../pdf/FactureHulioPDF'
import FactureHulioSimplePDF from '../pdf/FactureHulioSimplePDF'

// Génère et télécharge le PDF d'une facture Hulio.
// simple = facture de l'officine (modèle carnet) ; sinon formulaire ANAM tiers payant
export async function telechargerFactureHulio(f, entreprise, simple = false) {
  const Doc = simple ? FactureHulioSimplePDF : FactureHulioPDF
  const blob = await pdf(<Doc facture={f} entreprise={entreprise} />).toBlob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${f.numero.replace(/\//g, '-')}${simple ? '-simple' : ''}.pdf`
  a.click()
  URL.revokeObjectURL(url)
}
