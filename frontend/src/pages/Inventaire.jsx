import {
  Table, Button, Input, Space, Tag, Typography, Modal, Form, InputNumber, Popconfirm,
  message, Tooltip, Select, Radio, Checkbox, Alert, Progress, Segmented,
  Spin, Empty, Card, Row, Col, Statistic,
} from 'antd'
import {
  PlusOutlined, SearchOutlined, DeleteOutlined, FilePdfOutlined, ArrowLeftOutlined,
  StopOutlined, CheckCircleOutlined, FolderOpenOutlined, EyeInvisibleOutlined,
  CloudSyncOutlined, CloudOutlined, WarningOutlined, ImportOutlined,
} from '@ant-design/icons'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { pdf } from '@react-pdf/renderer'
import api from '../api/axios'
import { useSettings } from '../context/SettingsContext'
import FeuilleComptagePDF from '../components/pdf/FeuilleComptagePDF'
import RapportInventairePDF from '../components/pdf/RapportInventairePDF'
import RowActions from '../components/RowActions'
import PageEnTete from '../components/PageEnTete'
import useActionUrl from '../hooks/useActionUrl'
import StatutPill from '../components/StatutPill'
import { COULEURS, POLICE_TITRE, TONS_STATUT } from '../theme'
import {
  TYPES_PRODUIT, TYPE_COLOR, MOTIFS_STOCK, STATUT_INVENTAIRE, perimetreLabel,
  fmtQte, fmtEcart, fmtMontant, fmtDateHeure, calculerTotauxEcarts, telechargerBlob, arrondiPy,
} from '../utils/stock'

const { Title, Text } = Typography

// Ton de la pastille de statut d'un inventaire (affichage seul)
const TON_INVENTAIRE = { en_cours: 'info', 'validé': 'succes', 'annulé': 'neutre' }
const VERT = TONS_STATUT.succes.couleur
const ROUGE = TONS_STATUT.danger.couleur
const STYLE_KPI = {
  title:   { fontSize: 16, color: COULEURS.texteSecond },
  content: { fontFamily: POLICE_TITRE, fontWeight: 600, color: COULEURS.graphite },
}

const AUTOSAVE_MS = 800
const DELAIS_NOUVEL_ESSAI_MS = [3000, 10000]  // nouvel essai automatique (réseau / 5xx), puis bouton « Réessayer »

const toNum = (v) => (v === null || v === undefined || v === '' ? null : Number(v))
// Arrondi à 3 décimales identique au backend (round() de Python)
const arrondi3 = (v) => (v === null || v === undefined ? null : arrondiPy(Number(v), 3))
const errMsg = (e, def = 'Erreur') => {
  const d = e?.response?.data?.detail
  if (typeof d === 'string') return d
  if (Array.isArray(d)) return d.map(x => x.msg).join(' ; ')
  return def
}

function normaliserLigne(l) {
  return {
    ...l,
    stock_theorique: toNum(l.stock_theorique),
    quantite_comptee: toNum(l.quantite_comptee),
    prix_vente: toNum(l.prix_vente),
    prix_achat: toNum(l.prix_achat),
    motif: l.motif || null,
    notes: l.notes || '',
  }
}

function ecartLigne(l) {
  if (l.quantite_comptee === null || l.stock_theorique === null) return null
  return arrondi3(l.quantite_comptee - l.stock_theorique)
}

// Ids visibles selon filtre + recherche (calculés à la demande, pas à chaque frappe :
// une ligne saisie ne disparaît pas du filtre « Non comptés » pendant la saisie)
function idsVisibles(lignes, filtre, recherche) {
  const q = recherche.trim().toLowerCase()
  return lignes.filter(l => {
    if (q && !(l.reference || '').toLowerCase().includes(q) && !(l.nom || '').toLowerCase().includes(q)) return false
    if (filtre === 'non_comptes') return l.quantite_comptee === null
    if (filtre === 'ecarts') { const e = ecartLigne(l); return e !== null && e !== 0 }
    return true
  }).map(l => l.id)
}

async function genererPdf(element, nom) {
  const blob = await pdf(element).toBlob()
  telechargerBlob(blob, nom)
}

// ═══════════════════════════════════════════════════════════════════════
// Ligne de comptage (mémorisée : seule la ligne modifiée se re-rend)
// ═══════════════════════════════════════════════════════════════════════
const LigneComptage = memo(function LigneComptage({ ligne, aveugle, readOnly, erreur, onChange, onKeyNav, registerInput }) {
  const ecart = aveugle ? null : ecartLigne(ligne)
  const compte = ligne.quantite_comptee !== null
  const afficherMotif = compte && (aveugle ? true : ecart !== null && ecart !== 0)
  const fond = !compte ? undefined : ecart > 0 ? TONS_STATUT.succes.fond : ecart < 0 ? TONS_STATUT.danger.fond : '#f7f8fa'
  const couleurEcart = ecart > 0 ? VERT : ecart < 0 ? ROUGE : COULEURS.texteSecond

  return (
    <tr className="inv-row" style={{ background: erreur ? TONS_STATUT.danger.fond : fond }}>
      <td>
        <Text code style={{ fontSize: 14 }}>{ligne.reference}</Text>
        {erreur && (
          <Tooltip title={`Non enregistrée : ${erreur}`}>
            <WarningOutlined style={{ color: ROUGE, marginLeft: 4 }} />
          </Tooltip>
        )}
      </td>
      <td style={{ fontWeight: 500 }}>{ligne.nom}</td>
      <td>
        {ligne.type_produit
          ? <Tag color={TYPE_COLOR[ligne.type_produit] || 'default'} style={{ fontSize: 13, marginRight: 0 }}>{ligne.type_produit}</Tag>
          : <Text type="secondary">—</Text>}
      </td>
      <td style={{ color: COULEURS.texteSecond }}>{ligne.unite}</td>
      {!aveugle && <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtQte(ligne.stock_theorique)}</td>}
      <td>
        {readOnly ? (
          <Text strong={compte} type={compte ? undefined : 'secondary'}>{compte ? fmtQte(ligne.quantite_comptee) : 'non compté'}</Text>
        ) : (
          <Space.Compact style={{ width: '100%' }}>
            <InputNumber
              ref={(el) => registerInput(ligne.id, el)}
              value={ligne.quantite_comptee}
              status={erreur ? 'error' : undefined}
              min={0}
              max={1e8}
              keyboard={false}
              controls={false}
              decimalSeparator=","
              placeholder="—"
              style={{ width: '100%' }}
              onChange={(v) => onChange(ligne.id, { quantite_comptee: v === null || v === '' ? null : arrondi3(v) })}
              onKeyDown={(e) => onKeyNav(ligne.id, e)}
              onFocus={(e) => e.target.select()}
            />
            {!aveugle && (
              <Tooltip title="Reporter le stock théorique (ligne conforme)">
                <Button
                  tabIndex={-1}
                  icon={<ImportOutlined />}
                  onClick={() => onChange(ligne.id, { quantite_comptee: ligne.stock_theorique })}
                />
              </Tooltip>
            )}
          </Space.Compact>
        )}
      </td>
      {!aveugle && (
        <td style={{ textAlign: 'right', fontWeight: 700, color: couleurEcart }}>
          {compte ? fmtEcart(ecart) : ''}
        </td>
      )}
      <td>
        {afficherMotif && (readOnly ? (
          <Text>{MOTIFS_STOCK.find(m => m.value === ligne.motif)?.label || 'Inventaire'}</Text>
        ) : (
          <Select
            size="small"
            value={ligne.motif}
            placeholder="Inventaire"
            allowClear
            style={{ width: '100%' }}
            options={MOTIFS_STOCK}
            onChange={(v) => onChange(ligne.id, { motif: v || null })}
          />
        ))}
      </td>
      <td>
        {readOnly
          ? <Text type="secondary" style={{ fontSize: 14 }}>{ligne.notes}</Text>
          : (
            <Input
              size="small"
              value={ligne.notes}
              placeholder="Notes"
              tabIndex={-1}
              onChange={(e) => onChange(ligne.id, { notes: e.target.value })}
            />
          )}
      </td>
    </tr>
  )
})

// ═══════════════════════════════════════════════════════════════════════
// Écran de comptage d'un inventaire
// ═══════════════════════════════════════════════════════════════════════
function ComptageInventaire({ inventaireId, onRetour }) {
  const { settings } = useSettings()
  const [inv, setInv]             = useState(null)   // métadonnées (sans les lignes)
  const [lignes, setLignes]       = useState([])
  const [erreur, setErreur]       = useState(null)
  const [filtre, setFiltre]       = useState('tous')
  const [recherche, setRecherche] = useState('')
  const [visibleIds, setVisibleIds] = useState([])
  const [saveStatus, setSaveStatus] = useState('saved') // saved | pending | saving | retry | error
  const [erreursLignes, setErreursLignes] = useState({}) // { ligne_id: message } : lignes refusées par le serveur
  const [essaiDemande, setEssaiDemande] = useState(0)   // déclencheur du nouvel essai automatique
  const [pdfLoading, setPdfLoading] = useState(null)
  const [recap, setRecap]         = useState(null)
  const [validating, setValidating] = useState(false)

  const lignesRef     = useRef([])
  const visibleRef    = useRef([])
  const inputsRef     = useRef(new Map())
  const dirtyRef      = useRef(new Set())
  const timerRef      = useRef(null)
  const essaiTimerRef = useRef(null)   // nouvel essai automatique programmé
  const essaisRef     = useRef(0)      // nombre de nouveaux essais automatiques déjà faits
  const erreursRef    = useRef(new Set()) // ids des lignes refusées (miroir synchrone de erreursLignes)
  const enCoursRef    = useRef(0)      // PUT en cours (beforeunload doit aussi avertir)
  const chaineRef     = useRef(Promise.resolve(true))
  const rechercheRef  = useRef(null)
  const filtreRef     = useRef({ filtre: 'tous', recherche: '' })

  useEffect(() => { lignesRef.current = lignes }, [lignes])

  const appliquerVisibles = useCallback((ids) => {
    visibleRef.current = ids
    setVisibleIds(ids)
  }, [])

  const appliquerDetail = useCallback((data) => {
    const { lignes: ls, ...meta } = data
    const norm = (ls || []).map(normaliserLigne)
    lignesRef.current = norm
    setInv(meta)
    setLignes(norm)
    appliquerVisibles(idsVisibles(norm, filtreRef.current.filtre, filtreRef.current.recherche))
  }, [appliquerVisibles])

  useEffect(() => {
    let actif = true
    api.get(`/inventaires/${inventaireId}`)
      .then(r => { if (actif) appliquerDetail(r.data) })
      .catch(e => { if (actif) setErreur(errMsg(e, 'Inventaire introuvable')) })
    return () => { actif = false }
  }, [inventaireId, appliquerDetail])

  const readOnly = !inv || inv.statut !== 'en_cours'
  const aveugle  = !!inv?.comptage_aveugle && inv?.statut === 'en_cours'

  // ── Sauvegarde automatique ───────────────────────────────────────────
  // Les sauvegardes sont chaînées (jamais deux PUT en parallèle) ; renvoie true si tout est enregistré.
  // - réponse OK : stock théorique (relu par le serveur à la saisie) et date de comptage mis à jour
  //   localement, sauf pour une ligne dont la quantité a été retapée entre-temps ;
  // - 400 / 422 : la ligne en cause est identifiée (index 422, « ligne N » dans le message 400) ou,
  //   à défaut, les lignes sont renvoyées une par une : une ligne invalide ne bloque pas les autres ;
  //   elle est signalée dans le tableau et n'est plus renvoyée tant qu'elle n'est pas modifiée ;
  // - erreur réseau / 5xx : nouvel essai automatique (3 s, puis 10 s), puis bouton « Réessayer ».
  const appliquerReponse = useCallback((data, payload) => {
    const meta = { ...data }
    delete meta.lignes
    setInv(prev => ({ ...prev, ...meta }))
    const serveur = new Map((data.lignes || []).map(l => [l.id, l]))
    const envoye = new Map(payload.map(x => [x.ligne_id, x.quantite_comptee]))
    setLignes(prev => prev.map(l => {
      const srv = serveur.get(l.id)
      if (!srv || !envoye.has(l.id)) return l
      // Quantité retapée depuis l'envoi : ne rien écraser (un nouvel enregistrement suivra)
      if (l.quantite_comptee !== envoye.get(l.id)) return l
      return { ...l, stock_theorique: toNum(srv.stock_theorique), date_comptage: srv.date_comptage ?? null }
    }))
  }, [])

  const envoyerLot = useCallback((lot) => {
    // Renvoie { ok } ou { echec: 'reseau' | 'global', message } ; les erreurs de ligne sont absorbées
    const envoyer = async (payload) => {
      enCoursRef.current++
      try {
        const r = await api.put(`/inventaires/${inventaireId}/lignes`, payload)
        if (r?.data) appliquerReponse(r.data, payload)
        return { ok: true }
      } catch (e) {
        const status = e?.response?.status
        const message = errMsg(e)
        if (!status || status >= 500) return { echec: 'reseau', message }
        if (status !== 400 && status !== 422) return { echec: 'global', message }
        if (status === 400 && /inventaire en cours/i.test(message)) return { echec: 'global', message }
        // Ligne en cause : index dans le corps (422 : loc = ["body", index, champ]) ou id cité (400)
        let fautive = null
        const detail = e?.response?.data?.detail
        if (status === 422 && Array.isArray(detail)) {
          const idx = detail.find(d => Array.isArray(d?.loc) && Number.isInteger(d.loc[1]))?.loc[1]
          if (idx !== undefined && payload[idx]) fautive = payload[idx].ligne_id
        } else {
          const m = /\bligne (\d+)\b/i.exec(message)
          if (m && payload.some(x => x.ligne_id === Number(m[1]))) fautive = Number(m[1])
        }
        if (fautive === null && payload.length === 1) fautive = payload[0].ligne_id
        if (fautive !== null) {
          const texte = status === 422 ? 'quantité invalide (nombre ≥ 0, au plus 100 000 000)' : message
          erreursRef.current.add(fautive)
          setErreursLignes(prev => ({ ...prev, [fautive]: texte }))
          const reste = payload.filter(x => x.ligne_id !== fautive)
          return reste.length ? envoyer(reste) : { ok: true }
        }
        // Ligne non identifiable : renvoi une par une
        let resultat = { ok: true }
        for (const item of payload) {
          const r = await envoyer([item])
          if (!r.ok) { resultat = r; if (r.echec === 'global') break }
        }
        return resultat
      } finally {
        enCoursRef.current--
      }
    }
    return envoyer(lot)
  }, [inventaireId, appliquerReponse])

  const flush = useCallback(() => {
    clearTimeout(timerRef.current)
    clearTimeout(essaiTimerRef.current)
    chaineRef.current = chaineRef.current.then(async () => {
      if (dirtyRef.current.size === 0) return true
      const ids = [...dirtyRef.current]
      dirtyRef.current = new Set()
      const parId = new Map(lignesRef.current.map(l => [l.id, l]))
      const payload = ids.map(id => parId.get(id)).filter(Boolean).map(l => ({
        ligne_id: l.id,
        quantite_comptee: l.quantite_comptee,
        motif: l.motif || null,
        notes: l.notes ? l.notes : null,
      }))
      setSaveStatus('saving')
      const r = await envoyerLot(payload)
      if (r.ok) {
        essaisRef.current = 0
        setSaveStatus(dirtyRef.current.size ? 'pending' : 'saved')
        return dirtyRef.current.size === 0
      }
      // Échec : les lignes restent à enregistrer (celles déjà enregistrées seront renvoyées sans effet)
      ids.filter(id => !erreursRef.current.has(id)).forEach(id => dirtyRef.current.add(id))
      if (r.echec === 'reseau' && essaisRef.current < DELAIS_NOUVEL_ESSAI_MS.length) {
        const delai = DELAIS_NOUVEL_ESSAI_MS[essaisRef.current++]
        setSaveStatus('retry')
        essaiTimerRef.current = setTimeout(() => setEssaiDemande(n => n + 1), delai)
      } else {
        essaisRef.current = 0
        setSaveStatus('error')
        message.error(`Enregistrement impossible : ${r.message}`)
      }
      return false
    })
    return chaineRef.current
  }, [envoyerLot])

  // Nouvel essai automatique programmé par flush (compteur incrémenté à l'échéance du délai)
  useEffect(() => { if (essaiDemande) flush() }, [essaiDemande, flush])

  const onChange = useCallback((id, patch) => {
    setLignes(prev => prev.map(l => (l.id === id ? { ...l, ...patch } : l)))
    // Ligne modifiée : son éventuelle erreur est effacée, elle sera renvoyée
    erreursRef.current.delete(id)
    setErreursLignes(prev => {
      if (!(id in prev)) return prev
      const suite = { ...prev }
      delete suite[id]
      return suite
    })
    dirtyRef.current.add(id)
    essaisRef.current = 0
    setSaveStatus('pending')
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => { flush() }, AUTOSAVE_MS)
  }, [flush])

  // Enregistre ce qui reste en quittant l'écran ; avertit si on ferme l'onglet avec des modifications
  useEffect(() => {
    const avant = (e) => {
      // Modifications non envoyées OU enregistrement en cours (PUT non terminé)
      if (dirtyRef.current.size > 0 || enCoursRef.current > 0) { e.preventDefault(); e.returnValue = '' }
    }
    window.addEventListener('beforeunload', avant)
    return () => {
      window.removeEventListener('beforeunload', avant)
      clearTimeout(essaiTimerRef.current)
      if (dirtyRef.current.size > 0) flush()
    }
  }, [flush])

  // ── Navigation clavier ───────────────────────────────────────────────
  const registerInput = useCallback((id, el) => {
    if (el) inputsRef.current.set(id, el)
    else inputsRef.current.delete(id)
  }, [])

  const focusLigne = useCallback((id) => {
    const el = inputsRef.current.get(id)
    if (!el) return false
    el.focus({ preventScroll: true })
    const input = el.nativeElement?.querySelector?.('input') || el
    input.closest?.('tr')?.scrollIntoView({ block: 'nearest' })
    input.select?.()
    return true
  }, [])

  const onKeyNav = useCallback((id, e) => {
    if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    const ids = visibleRef.current
    const i = ids.indexOf(id)
    const j = e.key === 'ArrowUp' ? i - 1 : i + 1
    if (j >= 0 && j < ids.length) focusLigne(ids[j])
    else if (j >= ids.length && e.key === 'Enter') rechercheRef.current?.focus()
  }, [focusLigne])

  const changerFiltre = (f) => {
    filtreRef.current.filtre = f
    setFiltre(f)
    appliquerVisibles(idsVisibles(lignesRef.current, f, filtreRef.current.recherche))
  }

  const changerRecherche = (q) => {
    filtreRef.current.recherche = q
    setRecherche(q)
    appliquerVisibles(idsVisibles(lignesRef.current, filtreRef.current.filtre, q))
  }

  const allerPremierResultat = () => {
    const ids = visibleRef.current
    if (ids.length === 0) message.info('Aucun produit ne correspond à la recherche')
    else if (!focusLigne(ids[0])) message.info('Inventaire en lecture seule')
  }

  // ── Compteurs ────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    let comptees = 0, ecarts = 0
    for (const l of lignes) {
      if (l.quantite_comptee === null) continue
      comptees++
      const e = ecartLigne(l)
      if (e !== null && e !== 0) ecarts++
    }
    return { total: lignes.length, comptees, ecarts }
  }, [lignes])

  const parId = useMemo(() => new Map(lignes.map(l => [l.id, l])), [lignes])
  const visibles = useMemo(() => visibleIds.map(id => parId.get(id)).filter(Boolean), [visibleIds, parId])

  // ── PDF ──────────────────────────────────────────────────────────────
  const pdfFeuille = async () => {
    setPdfLoading('feuille')
    try {
      await genererPdf(<FeuilleComptagePDF inventaire={{ ...inv, lignes }} entreprise={settings} />,
        `Feuille-comptage-${inv.numero}.pdf`)
    } catch {
      message.error('Erreur lors de la génération du PDF')
    } finally { setPdfLoading(null) }
  }

  const pdfRapport = async () => {
    setPdfLoading('rapport')
    try {
      let data = { ...inv, lignes }
      if (inv.statut === 'en_cours') {
        await flush()
        data = (await api.get(`/inventaires/${inventaireId}`)).data
      }
      await genererPdf(<RapportInventairePDF inventaire={data} entreprise={settings} />,
        `Rapport-inventaire-${inv.numero}${data.statut === 'validé' ? '' : '-provisoire'}.pdf`)
    } catch {
      message.error('Erreur lors de la génération du PDF')
    } finally { setPdfLoading(null) }
  }

  // ── Annulation / validation ──────────────────────────────────────────
  const annuler = async () => {
    try {
      await flush()
      const r = await api.post(`/inventaires/${inventaireId}/annuler`)
      if (r?.data?.lignes) appliquerDetail(r.data)
      else setInv(prev => ({ ...prev, statut: 'annulé' }))
      message.success('Inventaire annulé')
    } catch (e) {
      message.error(errMsg(e))
    }
  }

  const ouvrirValidation = async () => {
    const ok = await flush()
    if (!ok) { message.error('Des modifications n\'ont pas pu être enregistrées : réessayez avant de valider'); return }
    const nbErreurs = Object.keys(erreursLignes).length
    if (nbErreurs) { message.error(`${nbErreurs} ligne(s) refusée(s) par le serveur (signalées dans le tableau) : corrigez-les avant de valider`); return }
    setRecap(calculerTotauxEcarts(lignesRef.current))
  }

  const valider = async () => {
    setValidating(true)
    try {
      const nonComptes = recap.nb_lignes - recap.nb_comptees
      const r = await api.post(`/inventaires/${inventaireId}/valider`, { non_comptes: nonComptes > 0 ? 'inchange' : 'refuser' })
      if (r?.data?.lignes) appliquerDetail(r.data)
      else appliquerDetail((await api.get(`/inventaires/${inventaireId}`)).data)
      setRecap(null)
      message.success('Inventaire validé : le stock a été ajusté')
    } catch (e) {
      message.error(errMsg(e, 'Validation impossible'))
    } finally {
      setValidating(false)
    }
  }

  const retour = async () => {
    await flush()
    onRetour()
  }

  if (erreur) {
    return (
      <div>
        <Button icon={<ArrowLeftOutlined />} onClick={onRetour} style={{ marginBottom: 16 }}>Retour</Button>
        <Alert type="error" showIcon title={erreur} />
      </div>
    )
  }
  if (!inv) return <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 80 }}><Spin size="large" /></div>

  const statut = STATUT_INVENTAIRE[inv.statut] || { label: inv.statut, color: 'default' }
  const pct = stats.total ? Math.round((stats.comptees / stats.total) * 100) : 0

  const indicateur = readOnly ? null : {
    saved:   <Text type="secondary"><CloudOutlined /> Enregistré</Text>,
    pending: <Text type="secondary"><CloudSyncOutlined /> Enregistrement…</Text>,
    saving:  <Text type="secondary"><CloudSyncOutlined spin /> Enregistrement…</Text>,
    retry:   <Text type="warning"><CloudSyncOutlined /> Connexion perdue, nouvel essai automatique…</Text>,
    error:   (
      <Space size={6}>
        <Text type="danger"><WarningOutlined /> Erreur d'enregistrement</Text>
        <Button size="small" onClick={() => flush()}>Réessayer</Button>
      </Space>
    ),
  }[saveStatus]

  const nonComptesRecap = recap ? recap.nb_lignes - recap.nb_comptees : 0
  const nbLignesEnErreur = Object.keys(erreursLignes).length

  return (
    <div>
      <style>{`
        .inv-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 15px; }
        .inv-table thead th { position: sticky; top: 0; z-index: 2; background: #f7f8fa; color: ${COULEURS.texteSecond};
          font-weight: 700; text-align: left; padding: 10px 8px; border-bottom: 1px solid ${COULEURS.ligneDouce}; white-space: nowrap; }
        .inv-table td { padding: 6px 8px; border-bottom: 1px solid ${COULEURS.ligneDouce}; vertical-align: middle; }
        .inv-row:focus-within td { background: ${COULEURS.bleuTeinte}; }
        .inv-row:focus-within td:first-child { box-shadow: inset 4px 0 0 ${COULEURS.bleu}; }
      `}</style>

      {/* En-tête */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
        <Space size={12} wrap>
          <Button icon={<ArrowLeftOutlined />} onClick={retour}>Retour</Button>
          <Title level={2} style={{ margin: 0, color: COULEURS.graphite, fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 28 }}>{inv.numero}</Title>
          <StatutPill ton={TON_INVENTAIRE[inv.statut] || 'neutre'}>{statut.label}</StatutPill>
          <Text type="secondary">{perimetreLabel(inv)}</Text>
          {inv.comptage_aveugle && <Tag icon={<EyeInvisibleOutlined />} color="gold">Comptage à l'aveugle</Tag>}
          {indicateur}
          {!readOnly && nbLignesEnErreur > 0 && (
            <Text type="danger"><WarningOutlined /> {nbLignesEnErreur} ligne(s) non enregistrée(s)</Text>
          )}
        </Space>
        <Space wrap>
          <Button icon={<FilePdfOutlined />} loading={pdfLoading === 'feuille'} onClick={pdfFeuille}>
            Feuille de comptage
          </Button>
          <Button icon={<FilePdfOutlined />} loading={pdfLoading === 'rapport'} onClick={pdfRapport}>
            {inv.statut === 'validé' ? 'Rapport d\'inventaire' : 'Rapport provisoire'}
          </Button>
          {inv.statut === 'en_cours' && (
            <>
              <Popconfirm title="Annuler cet inventaire ?" description="Le comptage sera abandonné, le stock ne sera pas modifié."
                okText="Oui, annuler" cancelText="Non" onConfirm={annuler}>
                <Button danger icon={<StopOutlined />}>Annuler l'inventaire</Button>
              </Popconfirm>
              <Button type="primary" icon={<CheckCircleOutlined />} onClick={ouvrirValidation}>
                Valider l'inventaire
              </Button>
            </>
          )}
        </Space>
      </div>

      <div style={{ background: COULEURS.blanc, borderRadius: 20, padding: 20, border: `1px solid ${COULEURS.ligneDouce}` }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 260px', minWidth: 220 }}>
            <Text style={{ fontSize: 15, color: COULEURS.texteSecond }}>
              Progression : <b>{stats.comptees}</b> / {stats.total} comptés
              {!aveugle && <> · <b style={{ color: stats.ecarts ? ROUGE : undefined }}>{stats.ecarts}</b> écart(s)</>}
            </Text>
            <Progress percent={pct} size="small" strokeColor={pct === 100 ? VERT : COULEURS.bleu} style={{ margin: 0 }} />
          </div>
          <Input
            ref={rechercheRef}
            prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
            placeholder="Référence ou nom… (Entrée = 1er résultat)"
            value={recherche}
            onChange={(e) => changerRecherche(e.target.value)}
            onPressEnter={allerPremierResultat}
            onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); allerPremierResultat() } }}
            allowClear
            style={{ width: 320 }}
          />
          <Segmented
            value={filtre}
            onChange={changerFiltre}
            options={[
              { label: `Tous (${stats.total})`, value: 'tous' },
              { label: `Non comptés (${stats.total - stats.comptees})`, value: 'non_comptes' },
              { label: `Écarts (${aveugle ? '?' : stats.ecarts})`, value: 'ecarts', disabled: aveugle },
            ]}
          />
        </div>

        {aveugle && (
          <Alert type="warning" showIcon style={{ marginBottom: 12 }}
            title="Comptage à l'aveugle : le stock théorique et les écarts sont masqués jusqu'à la validation." />
        )}
        {!readOnly && (
          <Text type="secondary" style={{ display: 'block', fontSize: 15, marginBottom: 10 }}>
            Saisie rapide : <b>Entrée</b> ou <b>↓</b> passe à la ligne suivante, <b>↑</b> à la précédente. Enregistrement automatique.
            {' '}Le stock théorique d'une ligne est relu au moment où sa quantité est saisie : saisissez-la au moment
            du comptage (ou peu après si vous comptez sur papier) et évitez tout mouvement sur un produit entre son
            comptage papier et la saisie.
          </Text>
        )}

        <div style={{ maxHeight: 'calc(100vh - 330px)', minHeight: 300, overflow: 'auto', border: `1px solid ${COULEURS.ligneDouce}`, borderRadius: 12 }}>
          <table className="inv-table">
            <colgroup>
              <col style={{ width: 130 }} />
              <col />
              <col style={{ width: 190 }} />
              <col style={{ width: 70 }} />
              {!aveugle && <col style={{ width: 95 }} />}
              <col style={{ width: aveugle ? 140 : 165 }} />
              {!aveugle && <col style={{ width: 80 }} />}
              <col style={{ width: 170 }} />
              <col style={{ width: 180 }} />
            </colgroup>
            <thead>
              <tr>
                <th>Référence</th>
                <th>Nom</th>
                <th>Type</th>
                <th>Unité</th>
                {!aveugle && <th style={{ textAlign: 'right' }}>Théorique</th>}
                <th>Quantité comptée</th>
                {!aveugle && <th style={{ textAlign: 'right' }}>Écart</th>}
                <th>Motif</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map(l => (
                <LigneComptage
                  key={l.id}
                  ligne={l}
                  aveugle={aveugle}
                  readOnly={readOnly}
                  erreur={erreursLignes[l.id]}
                  onChange={onChange}
                  onKeyNav={onKeyNav}
                  registerInput={registerInput}
                />
              ))}
            </tbody>
          </table>
          {visibles.length === 0 && <Empty style={{ padding: 32 }} description="Aucune ligne à afficher" />}
        </div>
      </div>

      {/* Modal récapitulatif de validation */}
      <Modal
        title={`Valider l'inventaire ${inv.numero}`}
        open={!!recap}
        onCancel={() => setRecap(null)}
        width={620}
        footer={[
          <Button key="annuler" onClick={() => setRecap(null)}>Annuler</Button>,
          <Button key="ok" type="primary" loading={validating} onClick={valider}>
            {nonComptesRecap > 0 ? 'Valider (non comptés inchangés)' : 'Valider et ajuster le stock'}
          </Button>,
        ]}
      >
        {recap && (
          <>
            <Row gutter={12} style={{ marginBottom: 16 }}>
              <Col span={12}><Card size="small" style={{ borderRadius: 20 }}><Statistic title="Lignes comptées" value={recap.nb_comptees} suffix={`/ ${recap.nb_lignes}`} styles={STYLE_KPI} /></Card></Col>
              <Col span={12}>
                <Card size="small" style={{ borderRadius: 20 }}>
                  <Statistic title="Non comptées" value={nonComptesRecap}
                    styles={{ ...STYLE_KPI, content: { ...STYLE_KPI.content, color: nonComptesRecap ? TONS_STATUT.alerte.couleur : VERT } }} />
                </Card>
              </Col>
            </Row>

            {aveugle ? (
              <Alert type="info" showIcon style={{ marginBottom: 12 }}
                title="Comptage à l'aveugle : les écarts et leur valorisation seront révélés après la validation (rapport d'inventaire)." />
            ) : (
              <div style={{ marginBottom: 12 }}>
                <Text strong>Écarts ({recap.nb_ecarts} ligne(s))</Text>
                <table style={{ width: '100%', marginTop: 6, borderCollapse: 'collapse', fontSize: 15 }}>
                  <thead>
                    <tr style={{ background: '#f7f8fa' }}>
                      <th style={{ textAlign: 'left', padding: '6px 10px' }} />
                      <th style={{ textAlign: 'right', padding: '6px 10px' }}>Prix de vente</th>
                      <th style={{ textAlign: 'right', padding: '6px 10px' }}>Prix d'achat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ['Gains', recap.gains_vente, recap.gains_achat],
                      ['Pertes', recap.pertes_vente, recap.pertes_achat],
                      ['Écart net', recap.ecart_net_vente, recap.ecart_net_achat],
                    ].map(([lib, v, a]) => (
                      <tr key={lib} style={{ borderTop: `1px solid ${COULEURS.ligneDouce}`, fontWeight: lib === 'Écart net' ? 700 : 500 }}>
                        <td style={{ padding: '6px 10px', color: COULEURS.texteSecond }}>{lib}</td>
                        {[v, a].map((x, i) => (
                          <td key={i} style={{ padding: '6px 10px', textAlign: 'right', color: x > 0 ? VERT : x < 0 ? ROUGE : undefined }}>
                            {x > 0 ? '+' : ''}{fmtMontant(x)} {settings.devise || 'MAD'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!aveugle && recap.nb_sans_prix_achat > 0 && (
              <Text type="warning" style={{ display: 'block', fontSize: 15, marginBottom: 12 }}>
                {recap.nb_sans_prix_achat} écart(s) sur des produits sans prix d'achat, exclu(s) de la valorisation achat.
              </Text>
            )}

            {nonComptesRecap > 0 && (
              <Alert type="warning" showIcon style={{ marginBottom: 12 }}
                title={`${nonComptesRecap} ligne(s) n'ont pas été comptées`}
                description="Elles seront considérées comme inchangées (aucun ajustement). Pour les compter d'abord, cliquez sur « Annuler »." />
            )}
            <Text type="secondary" style={{ fontSize: 15 }}>
              La validation applique les écarts au stock (mouvements d'entrée / sortie) et ne peut pas être annulée.
            </Text>
          </>
        )}
      </Modal>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════
// Page : liste des inventaires
// ═══════════════════════════════════════════════════════════════════════
export default function Inventaire() {
  const { settings } = useSettings()
  const [liste, setListe]         = useState([])
  const [loading, setLoading]     = useState(true)
  const [ouvertId, setOuvertId]   = useState(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [creating, setCreating]   = useState(false)
  const [produits, setProduits]   = useState([])
  const [pdfLoading, setPdfLoading] = useState(null)
  const [form] = Form.useForm()
  const perimetre = Form.useWatch('perimetre', form)

  const chargerListe = useCallback(() => (
    api.get('/inventaires')
      .then(r => setListe(r.data))
      .catch(e => message.error(errMsg(e, 'Impossible de charger les inventaires')))
      .finally(() => setLoading(false))
  ), [])

  useEffect(() => { chargerListe() }, [chargerListe])

  const ouvrirCreation = () => {
    form.resetFields()
    setModalOpen(true)
    if (produits.length === 0) api.get('/produits').then(r => setProduits(r.data)).catch(() => {})
  }

  const creer = async (values) => {
    setCreating(true)
    try {
      const body = {
        perimetre: values.perimetre,
        comptage_aveugle: !!values.comptage_aveugle,
        notes: values.notes || null,
      }
      if (values.perimetre === 'type') body.type_produit = values.type_produit
      if (values.perimetre === 'selection') body.produit_ids = values.produit_ids
      const r = await api.post('/inventaires', body)
      message.success(`Inventaire ${r.data.numero} créé (${r.data.lignes?.length ?? r.data.nb_lignes ?? 0} produit(s))`)
      setModalOpen(false)
      setOuvertId(r.data.id)
    } catch (e) {
      message.error(errMsg(e, 'Création impossible'))
    } finally {
      setCreating(false)
    }
  }

  const annuler = async (id) => {
    try {
      await api.post(`/inventaires/${id}/annuler`)
      message.success('Inventaire annulé')
      chargerListe()
    } catch (e) { message.error(errMsg(e)) }
  }

  const supprimer = async (id) => {
    try {
      await api.delete(`/inventaires/${id}`)
      message.success('Inventaire supprimé')
      chargerListe()
    } catch (e) { message.error(errMsg(e)) }
  }

  const telechargerPdf = async (record, type) => {
    setPdfLoading(record.id)
    try {
      const data = (await api.get(`/inventaires/${record.id}`)).data
      if (type === 'feuille') {
        await genererPdf(<FeuilleComptagePDF inventaire={data} entreprise={settings} />, `Feuille-comptage-${data.numero}.pdf`)
      } else {
        await genererPdf(<RapportInventairePDF inventaire={data} entreprise={settings} />,
          `Rapport-inventaire-${data.numero}${data.statut === 'validé' ? '' : '-provisoire'}.pdf`)
      }
    } catch {
      message.error('Erreur lors de la génération du PDF')
    } finally {
      setPdfLoading(null)
    }
  }

  const retourListe = () => {
    setOuvertId(null)
    chargerListe()
  }

  // ?ouvrir=<id> → ouvre l'inventaire ; ?nouveau=1 → fenêtre de création
  useActionUrl({
    pret: !loading,
    onOuvrir: (id) => setOuvertId(id),
    // Si un comptage est affiché, on revient d'abord à la liste (où se trouve la fenêtre de
    // création) ; le démontage du comptage envoie les saisies non encore enregistrées (flush)
    onNouveau: () => {
      if (ouvertId) { setOuvertId(null); chargerListe() }
      ouvrirCreation()
    },
  })

  if (ouvertId) return <ComptageInventaire key={ouvertId} inventaireId={ouvertId} onRetour={retourListe} />

  const actionsInventaire = (r) => {
    const enGeneration = pdfLoading === r.id
    return {
      principales: [
        r.statut === 'en_cours'
          ? { key: 'ouvrir', label: 'Compter', icon: <FolderOpenOutlined />, primary: true, onClick: () => setOuvertId(r.id) }
          : { key: 'ouvrir', label: 'Consulter', icon: <FolderOpenOutlined />, onClick: () => setOuvertId(r.id) },
      ],
      autres: [
        {
          key: 'feuille', icon: <FilePdfOutlined />, disabled: enGeneration,
          label: enGeneration ? 'PDF en cours de création…' : 'Feuille de comptage (PDF)',
          onClick: () => telechargerPdf(r, 'feuille'),
        },
        {
          key: 'rapport', icon: <FilePdfOutlined />, disabled: enGeneration,
          label: r.statut === 'validé' ? 'Rapport d\'inventaire (PDF)' : 'Rapport provisoire (PDF)',
          onClick: () => telechargerPdf(r, 'rapport'),
        },
        r.statut === 'en_cours' && {
          key: 'annuler', label: 'Annuler l\'inventaire', icon: <StopOutlined />,
          onClick: () => annuler(r.id),
          confirm: {
            titre: `Annuler l'inventaire ${r.numero} ?`,
            texte: 'Le comptage sera abandonné. Le stock ne sera pas modifié.',
            okText: 'Oui, annuler l\'inventaire',
          },
        },
        r.statut !== 'validé' && {
          key: 'supprimer', label: 'Supprimer l\'inventaire', icon: <DeleteOutlined />, danger: true,
          onClick: () => supprimer(r.id),
          confirm: {
            titre: `Supprimer l'inventaire ${r.numero} ?`,
            texte: 'Les quantités déjà comptées seront perdues. Le stock ne sera pas modifié.',
            okText: 'Oui, supprimer',
          },
        },
      ],
    }
  }

  const columns = [
    {
      title: 'Numéro', dataIndex: 'numero', key: 'numero', width: 140,
      render: (v) => <Text strong style={{ color: COULEURS.graphite }}>{v}</Text>,
    },
    {
      title: 'Date', dataIndex: 'date_creation', key: 'date', width: 170,
      render: (v, r) => (
        <div>
          <div>{fmtDateHeure(v)}</div>
          {r.date_validation && <Text type="secondary" style={{ fontSize: 13 }}>Validé le {fmtDateHeure(r.date_validation)}</Text>}
        </div>
      ),
    },
    {
      title: 'Périmètre', key: 'perimetre',
      render: (_, r) => (
        <Space size={4} wrap>
          <span>{perimetreLabel(r)}</span>
          {r.comptage_aveugle && <Tooltip title="Comptage à l'aveugle"><EyeInvisibleOutlined style={{ color: TONS_STATUT.alerte.couleur }} /></Tooltip>}
        </Space>
      ),
    },
    {
      title: 'Statut', dataIndex: 'statut', key: 'statut', width: 110,
      render: (v) => { const s = STATUT_INVENTAIRE[v] || { label: v, color: 'default' }; return <StatutPill ton={TON_INVENTAIRE[v] || 'neutre'} taille="petit">{s.label}</StatutPill> },
    },
    {
      title: 'Progression', key: 'progression', width: 180,
      render: (_, r) => {
        const pct = r.nb_lignes ? Math.round((r.nb_comptees / r.nb_lignes) * 100) : 0
        return (
          <div>
            <Text style={{ fontSize: 13 }}>{r.nb_comptees} / {r.nb_lignes} comptés</Text>
            <Progress percent={pct} size="small" showInfo={false} style={{ margin: 0 }}
              strokeColor={pct === 100 ? VERT : COULEURS.bleu} />
          </div>
        )
      },
    },
    {
      title: 'Écarts', dataIndex: 'nb_ecarts', key: 'nb_ecarts', width: 80, align: 'center',
      render: (v, r) => (r.comptage_aveugle && r.statut === 'en_cours')
        ? <Text type="secondary">—</Text>
        : <Text strong style={{ color: v ? ROUGE : COULEURS.texteSecond }}>{v ?? 0}</Text>,
    },
    {
      title: 'Actions', key: 'actions', width: 210,
      render: (_, r) => <RowActions {...actionsInventaire(r)} />,
    },
  ]

  return (
    <div>
      <PageEnTete
        titre="Inventaire"
        actions={
          <Button type="primary" size="large" icon={<PlusOutlined />} onClick={ouvrirCreation}>
            Nouvel inventaire
          </Button>
        }
      />

      <div style={{ background: COULEURS.blanc, borderRadius: 20, padding: 20, border: `1px solid ${COULEURS.ligneDouce}` }}>
        <Table
          columns={columns}
          dataSource={liste}
          rowKey="id"
          loading={loading}
          pagination={{ pageSize: 20, showTotal: (t) => `${t} inventaire(s)` }}
          locale={{ emptyText: 'Aucun inventaire. Cliquez sur « Nouvel inventaire » pour commencer.' }}
          onRow={(r) => ({ onClick: () => setOuvertId(r.id), style: { cursor: 'pointer' } })}
        />
      </div>

      <Modal
        title="Nouvel inventaire"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText="Créer l'inventaire"
        cancelText="Annuler"
        confirmLoading={creating}
        width={560}
      >
        <Form form={form} layout="vertical" onFinish={creer} initialValues={{ perimetre: 'complet', comptage_aveugle: false }}
          style={{ marginTop: 16 }}>
          <Form.Item name="perimetre" label="Périmètre">
            <Radio.Group optionType="button" buttonStyle="solid" options={[
              { value: 'complet', label: 'Complet' },
              { value: 'type', label: 'Par type de produit' },
              { value: 'selection', label: 'Sélection de produits' },
            ]} />
          </Form.Item>
          {perimetre === 'type' && (
            <Form.Item name="type_produit" label="Type de produit" rules={[{ required: true, message: 'Type requis' }]}>
              <Select placeholder="Choisir un type" options={[
                ...TYPES_PRODUIT.map(t => ({
                  value: t, label: <Tag color={TYPE_COLOR[t]} style={{ margin: 0 }}>{t}</Tag>,
                })),
                // Valeur reconnue par le backend : produits dont le type n'est pas renseigné
                { value: 'Sans type', label: <Tag style={{ margin: 0 }}>Sans type</Tag> },
              ]} />
            </Form.Item>
          )}
          {perimetre === 'selection' && (
            <Form.Item name="produit_ids" label="Produits" rules={[{ required: true, message: 'Sélectionnez au moins un produit' }]}>
              <Select
                mode="multiple"
                showSearch
                allowClear
                placeholder="Rechercher par référence ou nom…"
                optionFilterProp="label"
                maxTagCount="responsive"
                loading={produits.length === 0}
                options={produits.map(p => ({ value: p.id, label: `${p.reference} — ${p.nom}` }))}
              />
            </Form.Item>
          )}
          <Form.Item name="comptage_aveugle" valuePropName="checked" style={{ marginBottom: 4 }}>
            <Checkbox>Comptage à l'aveugle</Checkbox>
          </Form.Item>
          <Text type="secondary" style={{ display: 'block', fontSize: 15, marginBottom: 16 }}>
            Le stock théorique et les écarts ne sont pas affichés pendant le comptage (ni sur la feuille de comptage),
            pour éviter que le compteur soit influencé. Ils sont révélés à la validation.
          </Text>
          <Form.Item name="notes" label="Notes">
            <Input.TextArea rows={2} placeholder="Ex : inventaire annuel, magasin principal…" />
          </Form.Item>
          <Alert type="info" showIcon
            title="Le stock théorique d'une ligne est relu au moment où sa quantité comptée est saisie."
            description={<>
              Saisissez donc chaque quantité au moment du comptage, ou peu après si vous comptez sur papier,
              et évitez les mouvements (livraisons, réceptions…) sur un produit entre son comptage papier et la saisie.
              Les mouvements enregistrés après la saisie sont conservés à la validation.
            </>} />
        </Form>
      </Modal>
    </div>
  )
}
