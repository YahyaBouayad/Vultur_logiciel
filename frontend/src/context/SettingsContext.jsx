import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { message } from 'antd'
import api from '../api/axios'

const SettingsContext = createContext(null)

export const DEFAULT_SETTINGS = {
  // Société
  nom: '',
  adresse: '',
  ville: '',
  telephone: '',
  email: '',
  ice: '',
  rc: '',
  // Comptes bancaires
  rib1: '', rib1Label: '',
  rib2: '', rib2Label: '',
  rib3: '', rib3Label: '',
  ribActif: 1,
  rib: '',  // calculé = RIB du compte actif, utilisé par les PDFs
  // Facturation
  tva: 20,
  delaiPaiement: 30,
  devise: 'MAD',
  prefixeFacture: 'FAC',
  // Personnalisation PDF
  logo: null,
  signature: null,
  cachet: null,
  couleurPrimaire: '#0d2c6e',
  couleurAccent: '#f06020',
  conditionsPaiement: '',
  mentionsLegales: '',
  piedDePage: '',
  afficherRemise: true,
  // Production
  prodAfficherCout: true,
  prodAfficherBatches: true,
  prodAfficherStats: true,
  // Demandes d'achat
  prefixeDemande: 'DA',
  compteurDemande: 1,
  dureeArchivageDemandes: 90,
  // Officine (factures Hulio)
  officineNom: '', officineAdresse: '', officineVille: '',
  officineTelephone: '', officineFax: '', officineInpe: '',
  officinePatente: '', officineRc: '', officineIf: '', officineCnss: '',
  officineLogo: null,
  officinePharmacien: '', officineIce: '', officineRib: '',
  tvaHulio: 0,
  retenueHulio: 0,
  prefixeFactureHulio: 'HUL',
  compteurFactureHulio: 1,
}

// snake_case API → camelCase frontend
function fromApi(data) {
  return {
    nom:                data.nom                ?? '',
    adresse:            data.adresse            ?? '',
    ville:              data.ville              ?? '',
    telephone:          data.telephone          ?? '',
    email:              data.email              ?? '',
    ice:                data.ice                ?? '',
    rc:                 data.rc                 ?? '',
    rib1:              data.rib_1              ?? '',
    rib1Label:         data.rib_1_label        ?? '',
    rib2:              data.rib_2              ?? '',
    rib2Label:         data.rib_2_label        ?? '',
    rib3:              data.rib_3              ?? '',
    rib3Label:         data.rib_3_label        ?? '',
    ribActif:          data.rib_actif          ?? 1,
    rib: (() => {
      const actif = data.rib_actif ?? 1
      if (actif === 2) return data.rib_2 || ''
      if (actif === 3) return data.rib_3 || ''
      return data.rib_1 || ''
    })(),
    tva:                data.tva                ?? 20,
    delaiPaiement:      data.delai_paiement     ?? 30,
    devise:             data.devise             ?? 'MAD',
    prefixeFacture:     data.prefixe_facture    ?? 'FAC',
    logo:               data.logo               ?? null,
    signature:          data.signature          ?? null,
    cachet:             data.cachet             ?? null,
    couleurPrimaire:    data.couleur_primaire    ?? '#0d2c6e',
    couleurAccent:      data.couleur_accent      ?? '#f06020',
    conditionsPaiement: data.conditions_paiement ?? '',
    mentionsLegales:    data.mentions_legales    ?? '',
    piedDePage:         data.pied_de_page        ?? '',
    afficherRemise:     data.afficher_remise     ?? true,
    prodAfficherCout:    data.prod_afficher_cout    ?? true,
    prodAfficherBatches: data.prod_afficher_batches ?? true,
    prodAfficherStats:   data.prod_afficher_stats   ?? true,
    prefixeDemande:          data.prefixe_demande           ?? 'DA',
    compteurDemande:         data.compteur_demande          ?? 1,
    dureeArchivageDemandes:  data.duree_archivage_demandes  ?? 90,
    officineNom:          data.officine_nom          ?? '',
    officineAdresse:      data.officine_adresse      ?? '',
    officineVille:        data.officine_ville        ?? '',
    officineTelephone:    data.officine_telephone    ?? '',
    officineFax:          data.officine_fax          ?? '',
    officineInpe:         data.officine_inpe         ?? '',
    officinePatente:      data.officine_patente      ?? '',
    officineRc:           data.officine_rc           ?? '',
    officineIf:           data.officine_if           ?? '',
    officineCnss:         data.officine_cnss         ?? '',
    officineLogo:         data.officine_logo         || null,
    officinePharmacien:   data.officine_pharmacien   ?? '',
    officineIce:          data.officine_ice          ?? '',
    officineRib:          data.officine_rib          ?? '',
    tvaHulio:             data.tva_hulio             ?? 0,
    retenueHulio:         data.retenue_hulio         ?? 0,
    prefixeFactureHulio:  data.prefixe_facture_hulio  ?? 'HUL',
    compteurFactureHulio: data.compteur_facture_hulio ?? 1,
  }
}

// camelCase frontend → snake_case API
const CAMEL_TO_SNAKE = {
  delaiPaiement:      'delai_paiement',
  prefixeFacture:     'prefixe_facture',
  couleurPrimaire:    'couleur_primaire',
  couleurAccent:      'couleur_accent',
  conditionsPaiement: 'conditions_paiement',
  mentionsLegales:    'mentions_legales',
  piedDePage:         'pied_de_page',
  afficherRemise:      'afficher_remise',
  prodAfficherCout:    'prod_afficher_cout',
  prodAfficherBatches: 'prod_afficher_batches',
  prodAfficherStats:   'prod_afficher_stats',
  prefixeDemande:          'prefixe_demande',
  compteurDemande:         'compteur_demande',
  dureeArchivageDemandes:  'duree_archivage_demandes',
  officineNom:          'officine_nom',
  officineAdresse:      'officine_adresse',
  officineVille:        'officine_ville',
  officineTelephone:    'officine_telephone',
  officineFax:          'officine_fax',
  officineInpe:         'officine_inpe',
  officinePatente:      'officine_patente',
  officineRc:           'officine_rc',
  officineIf:           'officine_if',
  officineCnss:         'officine_cnss',
  officineLogo:         'officine_logo',
  officinePharmacien:   'officine_pharmacien',
  officineIce:          'officine_ice',
  officineRib:          'officine_rib',
  tvaHulio:             'tva_hulio',
  retenueHulio:         'retenue_hulio',
  prefixeFactureHulio:  'prefixe_facture_hulio',
  compteurFactureHulio: 'compteur_facture_hulio',
  rib1:       'rib_1',
  rib1Label:  'rib_1_label',
  rib2:       'rib_2',
  rib2Label:  'rib_2_label',
  rib3:       'rib_3',
  rib3Label:  'rib_3_label',
  ribActif:   'rib_actif',
}

function toApi(updates) {
  const result = {}
  for (const [k, v] of Object.entries(updates)) {
    result[CAMEL_TO_SNAKE[k] || k] = v
  }
  return result
}

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [loaded, setLoaded]     = useState(false)

  const reload = useCallback(() => {
    return api.get('/parametres')
      .then(r => {
        setSettings({ ...DEFAULT_SETTINGS, ...fromApi(r.data) })
        setLoaded(true)
      })
      .catch(() => { setLoaded(true) })
  }, [])

  // Charge uniquement si un token est déjà présent (page refresh avec session active)
  // Sinon, `reload()` est appelé explicitement après le login
  useEffect(() => {
    if (localStorage.getItem('token')) reload()
    else setLoaded(true)
  }, [reload])

  const saveSettings = useCallback(async (updates) => {
    let snapshot
    setSettings(prev => { snapshot = prev; return { ...prev, ...updates } })
    try {
      const r = await api.put('/parametres', toApi(updates))
      setSettings({ ...DEFAULT_SETTINGS, ...fromApi(r.data) })
    } catch {
      if (snapshot) setSettings(snapshot)
      message.error('Erreur lors de la sauvegarde des paramètres')
    }
  }, [])

  return (
    <SettingsContext.Provider value={{ settings, saveSettings, reload, loaded }}>
      {children}
    </SettingsContext.Provider>
  )
}

export const useSettings = () => useContext(SettingsContext)
