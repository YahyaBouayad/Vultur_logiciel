import { Typography } from 'antd'

const { Text } = Typography

// Nom (client, fournisseur…) dans une cellule de tableau : une seule ligne,
// coupé par « … » au-delà de `largeurMax`, nom complet au survol.
// Évite qu'un nom trop long étire ou écrase la colonne et décale le reste de la ligne.
// <NomCellule nom={client?.nom} />
export default function NomCellule({ nom, largeurMax = 260, strong = true, style }) {
  if (!nom) return <Text type="secondary">—</Text>
  return (
    <Text
      strong={strong}
      ellipsis={{ tooltip: nom }}
      style={{ display: 'block', maxWidth: largeurMax, ...style }}
    >
      {nom}
    </Text>
  )
}
