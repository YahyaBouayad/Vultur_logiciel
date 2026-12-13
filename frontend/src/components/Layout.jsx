import { Suspense, useEffect, useState } from 'react'
import { Layout, Avatar, Dropdown, Typography, Spin } from 'antd'
import { LogoutOutlined, SettingOutlined } from '@ant-design/icons'
import { useNavigate, useLocation, Outlet } from 'react-router-dom'
import api from '../api/axios'
import { useAuth } from '../context/AuthContext'
import { useImpayes } from '../context/ImpayesContext'
import RechercheGlobale from './RechercheGlobale'
import BoutonNouveau from './BoutonNouveau'
import { COULEURS, POLICE_TITRE } from '../theme'

const { Sider, Header, Content } = Layout
const { Text } = Typography

const LARGEUR_MENU = 264

// Menu à plat, groupes toujours ouverts : aucun clic pour « déplier » une rubrique.
const GROUPES_MENU = [
  { titre: null, items: [
    { key: '/dashboard', label: 'Tableau de bord' },
  ] },
  { titre: 'Ventes', items: [
    { key: '/bons-livraison',  label: 'Bons de livraison' },
    { key: '/factures',        label: 'Factures', badge: 'retard' },
    { key: '/suivi-paiements', label: 'Encaissements' },
    { key: '/avoirs',          label: 'Avoirs' },
    { key: '/clients',         label: 'Clients' },
  ] },
  { titre: 'Achats', items: [
    { key: '/demandes-achat', label: "Demandes d’achat" },
    { key: '/achats',         label: 'Bons de commande' },
    { key: '/fournisseurs',   label: 'Fournisseurs' },
  ] },
  { titre: 'Stock', items: [
    { key: '/produits',   label: 'Produits' },
    { key: '/inventaire', label: 'Inventaire' },
    { key: '/production', label: 'Production' },
  ] },
  { titre: 'Suivi', items: [
    { key: '/suivi-hulio',  label: 'Suivi Hulio', badge: 'hulio' },
    { key: '/comptabilite', label: 'Comptabilité' },
  ] },
]

function Pastille({ count }) {
  if (!count) return null
  return (
    <span
      aria-label={`${count} à traiter`}
      style={{
        minWidth: 26, height: 26, borderRadius: 13, background: COULEURS.bleu, color: '#fff',
        fontSize: 14, fontWeight: 700, display: 'inline-flex', alignItems: 'center',
        justifyContent: 'center', padding: '0 7px', boxSizing: 'border-box', flexShrink: 0,
      }}
    >
      {count}
    </span>
  )
}

function ElementMenu({ actif, label, count, onClick, icone }) {
  return (
    <button
      type="button"
      className="vultur-menu-item"
      aria-current={actif ? 'page' : undefined}
      onClick={onClick}
    >
      {icone ?? (
        <span
          aria-hidden="true"
          style={{
            width: 8, height: 8, borderRadius: 4, flexShrink: 0,
            background: actif ? COULEURS.bleu : 'transparent',
          }}
        />
      )}
      <span style={{ flex: 1 }}>{label}</span>
      <Pastille count={count} />
    </button>
  )
}

export default function AppLayout() {
  const navigate  = useNavigate()
  const location  = useLocation()
  const { user, logout } = useAuth()
  const { impayes } = useImpayes()

  const nbRetard = impayes.filter(i => i.niveau === 'retard' || i.niveau === 'critique').length

  // Rappels échus + livraisons Hulio en retard, rafraîchis à chaque changement de page
  const [nbHulio, setNbHulio] = useState(0)
  useEffect(() => {
    api.get('/hulio/alertes').then(r => setNbHulio(r.data.total)).catch(() => {})
  }, [location.pathname])

  const compteurs = { retard: nbRetard, hulio: nbHulio }

  const userMenu = {
    items: [
      {
        key: 'logout',
        icon: <LogoutOutlined />,
        label: 'Se déconnecter',
        danger: true,
        onClick: () => { logout(); navigate('/login') },
      },
    ],
  }

  const initiale = (user?.nom || '?').trim().charAt(0).toUpperCase()

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        width={LARGEUR_MENU}
        style={{
          background: COULEURS.menuFond,
          position: 'fixed',
          height: '100vh',
          left: 0,
          top: 0,
          zIndex: 20,
        }}
      >
        <nav
          aria-label="Menu principal"
          style={{ display: 'flex', flexDirection: 'column', height: '100vh', padding: '20px 16px 14px', boxSizing: 'border-box', color: '#fff' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 10px', marginBottom: 16, flexShrink: 0 }}>
            <span
              aria-hidden="true"
              style={{ width: 38, height: 38, borderRadius: 12, background: COULEURS.bleu, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6l8 13 8-13" /></svg>
            </span>
            <span style={{ fontFamily: POLICE_TITRE, fontWeight: 700, fontSize: 26, letterSpacing: -0.5 }}>Vultur</span>
          </div>

          <div className="vultur-menu-scroll" style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {GROUPES_MENU.map((g, i) => (
              <div key={g.titre || i} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {g.titre && (
                  <div style={{ padding: '0 12px 2px', color: COULEURS.menuTitres, fontSize: 14 }}>{g.titre}</div>
                )}
                {g.items.map(it => (
                  <ElementMenu
                    key={it.key}
                    label={it.label}
                    actif={location.pathname === it.key}
                    count={it.badge ? compteurs[it.badge] : 0}
                    onClick={() => navigate(it.key)}
                  />
                ))}
              </div>
            ))}
          </div>

          {/* Paramètres en bas (la page Admin n'a pas de lien : accès direct par /admin) */}
          <div style={{ flexShrink: 0, borderTop: `1px solid ${COULEURS.menuLigne}`, paddingTop: 10, marginTop: 10 }}>
            <ElementMenu
              label="Paramètres"
              actif={location.pathname === '/parametres'}
              onClick={() => navigate('/parametres')}
              icone={<SettingOutlined aria-hidden="true" style={{ fontSize: 18, width: 8, display: 'flex', justifyContent: 'center' }} />}
            />
          </div>
        </nav>
      </Sider>

      <Layout style={{ marginLeft: LARGEUR_MENU }}>
        <Header
          style={{
            background: COULEURS.fond,
            padding: '18px 32px 0',
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            position: 'sticky',
            top: 0,
            zIndex: 10,
            height: 'auto',
            lineHeight: 'normal',
          }}
        >
          <div style={{ flex: 1, minWidth: 180 }}>
            <RechercheGlobale />
          </div>

          <BoutonNouveau />

          <Dropdown menu={userMenu} placement="bottomRight" trigger={['click']}>
            <button
              type="button"
              aria-label="Mon compte"
              style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', flexShrink: 0, border: 'none', background: 'transparent', font: 'inherit', minHeight: 44, padding: '0 4px' }}
            >
              <Avatar size={40} style={{ background: COULEURS.graphite, fontWeight: 700 }}>{initiale}</Avatar>
              <Text strong style={{ fontSize: 16 }}>{user?.nom}</Text>
            </button>
          </Dropdown>
        </Header>

        <Content style={{ padding: '24px 32px 40px', minHeight: 'calc(100vh - 90px)' }}>
          <Suspense fallback={<div style={{ display: 'flex', justifyContent: 'center', paddingTop: 80 }}><Spin size="large" /></div>}>
            <Outlet />
          </Suspense>
        </Content>
      </Layout>
    </Layout>
  )
}
