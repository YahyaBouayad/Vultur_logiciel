// Statuts métier courants → ton et libellé (affichage seul ; les règles restent côté serveur).
// Une facture « émise » avec un acompte s'affiche « Acompte reçu », en retard « En retard ».
// soldeNul : la facture émise ne doit plus rien (ex. entièrement couverte par un avoir).
export function statutFacture(statut, { paye = 0, enRetard = false, soldeNul = false } = {}) {
  if (statut === 'payée')   return { ton: 'succes', libelle: 'Payée' }
  if (statut === 'annulée') return { ton: 'neutre', libelle: 'Annulée', symbole: '✕' }
  if (soldeNul)             return { ton: 'neutre', libelle: 'Soldée', symbole: '✓' }
  if (enRetard)             return { ton: 'danger', libelle: 'En retard' }
  if (paye > 0.01)          return { ton: 'partiel', libelle: 'Acompte reçu' }
  return { ton: 'neutre', libelle: 'À encaisser' }
}

export const STATUT_BL = {
  brouillon: { ton: 'neutre', libelle: 'Brouillon' },
  validé:    { ton: 'info',   libelle: 'Validé' },
  livré:     { ton: 'succes', libelle: 'Livré' },
}
