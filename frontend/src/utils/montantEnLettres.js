const UNITES = [
  '', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
  'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize',
  'dix-sept', 'dix-huit', 'dix-neuf',
]
const DIZAINES = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante']

// `devantMille` : « vingt » et « cent » ne prennent pas de s devant « mille »
// (QUATRE-VINGT MILLE, DEUX CENT MILLE) mais le prennent en fin de nombre (QUATRE-VINGTS, DEUX CENTS)
// ou devant « million(s) », qui est un nom (DEUX CENTS MILLIONS).
function belowHundred(n, devantMille = false) {
  if (n < 20) return UNITES[n]
  const d = Math.floor(n / 10)
  const u = n % 10
  if (d === 7) return u === 1 ? 'soixante et onze' : 'soixante-' + UNITES[10 + u]
  if (d === 8) return u === 0 ? (devantMille ? 'quatre-vingt' : 'quatre-vingts') : 'quatre-vingt-' + UNITES[u]
  if (d === 9) return 'quatre-vingt-' + UNITES[10 + u]
  if (u === 0) return DIZAINES[d]
  if (u === 1) return DIZAINES[d] + ' et un'
  return DIZAINES[d] + '-' + UNITES[u]
}

function belowThousand(n, devantMille = false) {
  if (n < 100) return belowHundred(n, devantMille)
  const c = Math.floor(n / 100)
  const rest = n % 100
  const cent = (c === 1 ? '' : UNITES[c] + ' ') + 'cent'
  if (rest === 0) return cent + (c > 1 && !devantMille ? 's' : '')
  return cent + ' ' + belowHundred(rest, devantMille)
}

function toWords(n) {
  if (n === 0) return 'zéro'
  if (n < 1000) return belowThousand(n)
  if (n < 1000000) {
    const k = Math.floor(n / 1000)
    const rest = n % 1000
    // « mille » est invariable
    const kStr = k === 1 ? 'mille' : belowThousand(k, true) + ' mille'
    return rest > 0 ? kStr + ' ' + belowThousand(rest) : kStr
  }
  const m = Math.floor(n / 1000000)
  const rest = n % 1000000
  const mStr = belowThousand(m) + ' million' + (m > 1 ? 's' : '')
  return rest > 0 ? mStr + ' ' + toWords(rest) : mStr
}

export function montantEnLettres(montant) {
  // Arrondi au centime AVANT de séparer entier / centimes : sinon 99,996 donnait
  // « QUATRE-VINGT-DIX-NEUF DIRHAMS ET CENT CENTIMES » au lieu de « CENT DIRHAMS »
  const totalCentimes = Math.round(Number(montant) * 100)
  const entier = Math.floor(totalCentimes / 100)
  const centimes = totalCentimes % 100
  // Singulier pour exactement un : UN DIRHAM, UN CENTIME
  let result = toWords(entier).toUpperCase() + (entier === 1 ? ' DIRHAM' : ' DIRHAMS')
  if (centimes > 0) result += ' ET ' + toWords(centimes).toUpperCase() + (centimes === 1 ? ' CENTIME' : ' CENTIMES')
  return result
}
