import { useEffect, useRef, useState } from 'react'
import { AutoComplete, Input, Spin } from 'antd'
import {
  SearchOutlined, FileDoneOutlined, FileTextOutlined, FileProtectOutlined,
  TeamOutlined, MedicineBoxOutlined, ShopOutlined, InboxOutlined,
  ShoppingCartOutlined, AppstoreOutlined, AuditOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import api from '../api/axios'
import { COULEURS } from '../theme'

// Libellé français, icône et ordre d'affichage de chaque type renvoyé par GET /recherche
const TYPES = [
  { type: 'facture',       libelle: 'Factures',          icone: <FileDoneOutlined /> },
  { type: 'bl',            libelle: 'Bons de livraison', icone: <FileTextOutlined /> },
  { type: 'avoir',         libelle: 'Avoirs',            icone: <FileProtectOutlined /> },
  { type: 'client',        libelle: 'Clients',           icone: <TeamOutlined /> },
  { type: 'patient',       libelle: 'Patients Hulio',    icone: <MedicineBoxOutlined /> },
  { type: 'fournisseur',   libelle: 'Fournisseurs',      icone: <ShopOutlined /> },
  { type: 'produit',       libelle: 'Produits',          icone: <InboxOutlined /> },
  { type: 'demande_achat', libelle: "Demandes d'achat",  icone: <ShoppingCartOutlined /> },
  { type: 'bon_commande',  libelle: 'Bons de commande',  icone: <AppstoreOutlined /> },
  { type: 'inventaire',    libelle: 'Inventaires',       icone: <AuditOutlined /> },
]

const DELAI_MS = 250
const MIN_CARACTERES = 2

const cleResultat = r => `${r.type}|${r.id}`

function construireOptions(resultats) {
  const groupes = []
  const connus = new Set(TYPES.map(t => t.type))
  const definitions = [
    ...TYPES,
    // Type inattendu (ajout futur côté serveur) : affiché quand même, en fin de liste
    ...[...new Set(resultats.map(r => r.type))]
      .filter(t => !connus.has(t))
      .map(t => ({ type: t, libelle: t, icone: <SearchOutlined /> })),
  ]
  for (const def of definitions) {
    const items = resultats.filter(r => r.type === def.type)
    if (!items.length) continue
    groupes.push({
      label: (
        <span style={{ fontSize: 14, fontWeight: 700, color: COULEURS.texteSecond }}>
          {def.libelle}
        </span>
      ),
      options: items.map(r => ({
        value: cleResultat(r),
        label: (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '2px 0' }}>
            <span style={{ fontSize: 18, color: COULEURS.bleuAction, flexShrink: 0 }}>{def.icone}</span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: COULEURS.graphite, whiteSpace: 'normal' }}>{r.titre}</div>
              {r.sous_titre && (
                <div style={{ fontSize: 14, color: COULEURS.texteSecond, whiteSpace: 'normal' }}>{r.sous_titre}</div>
              )}
            </div>
          </div>
        ),
      })),
    })
  }
  return groupes
}

export default function RechercheGlobale() {
  const navigate = useNavigate()
  const [texte, setTexte] = useState('')
  const [resultats, setResultats] = useState([])
  const [chargement, setChargement] = useState(false)
  const [ouvert, setOuvert] = useState(false)
  const champRef = useRef(null)
  const minuteurRef = useRef(null)
  const requeteRef = useRef(0)

  // Raccourci clavier Ctrl+K (ou Cmd+K) : place le curseur dans la recherche
  useEffect(() => {
    const surTouche = e => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        champRef.current?.focus()
        setOuvert(true)
      }
    }
    window.addEventListener('keydown', surTouche)
    return () => window.removeEventListener('keydown', surTouche)
  }, [])

  useEffect(() => () => clearTimeout(minuteurRef.current), [])

  const lancerRecherche = valeur => {
    setTexte(valeur)
    setOuvert(true)
    clearTimeout(minuteurRef.current)
    const q = valeur.trim()
    const numero = ++requeteRef.current
    if (q.length < MIN_CARACTERES) {
      setResultats([])
      setChargement(false)
      return
    }
    setChargement(true)
    minuteurRef.current = setTimeout(() => {
      api.get('/recherche', { params: { q } })
        .then(r => {
          if (numero !== requeteRef.current) return // réponse périmée
          setResultats(Array.isArray(r.data) ? r.data : [])
        })
        .catch(() => {
          if (numero === requeteRef.current) setResultats([])
        })
        .finally(() => {
          if (numero === requeteRef.current) setChargement(false)
        })
    }, DELAI_MS)
  }

  const choisir = cle => {
    const r = resultats.find(x => cleResultat(x) === cle)
    if (!r?.url) return
    clearTimeout(minuteurRef.current)
    requeteRef.current++
    setTexte('')
    setResultats([])
    setChargement(false)
    setOuvert(false)
    champRef.current?.blur()
    navigate(r.url)
  }

  const q = texte.trim()
  let contenuVide = null
  if (q.length >= MIN_CARACTERES) {
    contenuVide = chargement
      ? <div style={{ padding: 12, textAlign: 'center' }}><Spin size="small" /> <span style={{ marginLeft: 8, color: '#64748b' }}>Recherche…</span></div>
      : <div style={{ padding: 12, color: '#64748b', fontSize: 15 }}>Aucun résultat pour « {q} »</div>
  } else if (q.length > 0) {
    contenuVide = <div style={{ padding: 12, color: '#64748b', fontSize: 14 }}>Tapez au moins 2 caractères…</div>
  }

  return (
    <AutoComplete
      ref={champRef}
      value={texte}
      options={chargement && !resultats.length ? [] : construireOptions(resultats)}
      onSearch={lancerRecherche}
      onSelect={choisir}
      open={ouvert && (q.length > 0)}
      onOpenChange={setOuvert}
      filterOption={false}
      defaultActiveFirstOption
      notFoundContent={contenuVide}
      popupMatchSelectWidth={560}
      listHeight={440}
      style={{ width: '100%', maxWidth: 720 }}
    >
      <Input
        size="large"
        aria-label="Recherche globale"
        style={{ height: 54, borderRadius: 14, borderWidth: 2, borderColor: COULEURS.ligne, background: '#fff', fontSize: 17, paddingInline: 16 }}
        placeholder="Rechercher une facture, un client, un produit…"
        prefix={<SearchOutlined style={{ color: COULEURS.graphite, fontSize: 20, marginRight: 6 }} />}
        suffix={
          chargement
            ? <Spin size="small" />
            : <span style={{ fontSize: 14, color: COULEURS.texteSecond, border: `1px solid ${COULEURS.ligne}`, borderRadius: 6, padding: '2px 8px' }}>Ctrl K</span>
        }
      />
    </AutoComplete>
  )
}
