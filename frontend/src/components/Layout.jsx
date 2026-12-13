import { Suspense, useEffect, useState } from 'react'
import { Layout, Menu, Avatar, Dropdown, Typography, Spin } from 'antd'
import {
  DashboardOutlined, InboxOutlined, TeamOutlined, ShopOutlined,
  FileTextOutlined, ShoppingCartOutlined, LogoutOutlined,
  UserOutlined, FileDoneOutlined, AppstoreOutlined,
  ShoppingOutlined, DatabaseOutlined, SettingOutlined,
  AccountBookOutlined, FileProtectOutlined, CreditCardOutlined,
  ExperimentOutlined, MedicineBoxOutlined, AuditOutlined,
} from '@ant-design/icons'
import { useNavigate, useLocation, Outlet } from 'react-router-dom'
import api from '../api/axios'
import { useAuth } from '../context/AuthContext'
import { useImpayes } from '../context/ImpayesContext'
import RechercheGlobale from './RechercheGlobale'
import BoutonNouveau from './BoutonNouveau'

const { Sider, Header, Content } = Layout
const { Text } = Typography

const LARGEUR_MENU = 232

// Groupes du menu et pages qu'ils contiennent (sert à ouvrir le bon groupe selon la page)
const GROUPES = {
  ventes: ['/bons-livraison', '/factures', '/suivi-paiements', '/avoirs', '/clients'],
  achats: ['/demandes-achat', '/achats', '/fournisseurs'],
  stock:  ['/produits', '/inventaire', '/production'],
}

const groupeDe = chemin =>
  Object.keys(GROUPES).find(g => GROUPES[g].includes(chemin)) || null

function BadgeCount({ count }) {
  if (!count) return null
  return (
    <span style={{
      background: '#ef4444', color: '#fff', borderRadius: 10,
      fontSize: 12, fontWeight: 700, padding: '1px 7px', marginLeft: 6, lineHeight: '18px',
    }}>
      {count}
    </span>
  )
}

function buildMenuItems(nbRetard, nbHulio) {
  return [
    {
      key: '/dashboard',
      icon: <DashboardOutlined />,
      label: 'Tableau de bord',
    },
    {
      key: 'ventes',
      icon: <ShoppingOutlined />,
      label: 'Ventes',
      children: [
        { key: '/bons-livraison', icon: <FileTextOutlined />, label: 'Bons de livraison' },
        {
          key: '/factures',
          icon: <FileDoneOutlined />,
          label: (
            <span style={{ display: 'flex', alignItems: 'center' }}>
              Factures <BadgeCount count={nbRetard} />
            </span>
          ),
        },
        { key: '/suivi-paiements', icon: <CreditCardOutlined />,  label: 'Encaissements' },
        { key: '/avoirs',          icon: <FileProtectOutlined />, label: 'Avoirs' },
        { key: '/clients',         icon: <TeamOutlined />,        label: 'Clients' },
      ],
    },
    {
      key: 'achats',
      icon: <ShoppingCartOutlined />,
      label: 'Achats',
      children: [
        { key: '/demandes-achat', icon: <FileTextOutlined />, label: 'Demandes d\'achat' },
        { key: '/achats',         icon: <AppstoreOutlined />, label: 'Bons de commande' },
        { key: '/fournisseurs',   icon: <ShopOutlined />,     label: 'Fournisseurs' },
      ],
    },
    {
      key: 'stock',
      icon: <DatabaseOutlined />,
      label: 'Stock',
      children: [
        { key: '/produits',   icon: <InboxOutlined />,      label: 'Produits' },
        { key: '/inventaire', icon: <AuditOutlined />,      label: 'Inventaire' },
        { key: '/production', icon: <ExperimentOutlined />, label: 'Production' },
      ],
    },
    {
      key: '/suivi-hulio',
      icon: <MedicineBoxOutlined />,
      label: (
        <span style={{ display: 'flex', alignItems: 'center' }}>
          Suivi Hulio <BadgeCount count={nbHulio} />
        </span>
      ),
    },
    {
      key: '/comptabilite',
      icon: <AccountBookOutlined />,
      label: 'Comptabilité',
    },
  ]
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

  // Groupes ouverts : le groupe de la page courante s'ouvre automatiquement à chaque
  // changement de page ; les groupes ouverts à la main par l'utilisateur restent ouverts.
  const [openKeys, setOpenKeys] = useState(() => {
    const g = groupeDe(location.pathname)
    return g ? [g] : []
  })
  const [cheminPrecedent, setCheminPrecedent] = useState(location.pathname)
  if (cheminPrecedent !== location.pathname) {
    setCheminPrecedent(location.pathname)
    const g = groupeDe(location.pathname)
    if (g && !openKeys.includes(g)) setOpenKeys([...openKeys, g])
  }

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

  const surParametres = location.pathname === '/parametres'

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        width={LARGEUR_MENU}
        style={{
          background: '#1e293b',
          position: 'fixed',
          height: '100vh',
          left: 0,
          top: 0,
          zIndex: 20,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
          <div style={{ padding: '20px 20px 14px', borderBottom: '1px solid #334155', flexShrink: 0 }}>
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: 700, letterSpacing: 1 }}>
              Vultur
            </Text>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden' }}>
            <Menu
              mode="inline"
              selectedKeys={[location.pathname]}
              openKeys={openKeys}
              onOpenChange={setOpenKeys}
              onClick={({ key }) => {
                if (key.startsWith('/')) navigate(key)
              }}
              items={buildMenuItems(nbRetard, nbHulio)}
              style={{ background: '#1e293b', border: 'none', marginTop: 8, fontSize: 15 }}
              theme="dark"
            />
          </div>

          {/* Bouton Paramètres (la page Admin n'a plus de lien : accès direct par /admin) */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => navigate('/parametres')}
            onKeyDown={e => { if (e.key === 'Enter') navigate('/parametres') }}
            style={{
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '14px 24px',
              cursor: 'pointer',
              color: surParametres ? '#fff' : '#94a3b8',
              background: surParametres ? '#334155' : 'transparent',
              transition: 'all 0.2s',
              borderTop: '1px solid #334155',
            }}
            onMouseEnter={e => {
              if (!surParametres) {
                e.currentTarget.style.background = '#273549'
                e.currentTarget.style.color = '#e2e8f0'
              }
            }}
            onMouseLeave={e => {
              if (!surParametres) {
                e.currentTarget.style.background = 'transparent'
                e.currentTarget.style.color = '#94a3b8'
              }
            }}
          >
            <SettingOutlined style={{ fontSize: 16 }} />
            <span style={{ fontSize: 15 }}>Paramètres</span>
          </div>
        </div>
      </Sider>

      <Layout style={{ marginLeft: LARGEUR_MENU }}>
        <Header
          style={{
            background: '#fff',
            padding: '0 24px',
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            borderBottom: '1px solid #f0f0f0',
            position: 'sticky',
            top: 0,
            zIndex: 10,
            height: 68,
            lineHeight: 'normal',
          }}
        >
          <div style={{ flex: 1, minWidth: 180 }}>
            <RechercheGlobale />
          </div>

          <BoutonNouveau />

          <Dropdown menu={userMenu} placement="bottomRight" trigger={['click']}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', flexShrink: 0 }}>
              <Avatar icon={<UserOutlined />} style={{ background: '#3b82f6' }} />
              <Text strong style={{ fontSize: 15 }}>{user?.nom}</Text>
            </div>
          </Dropdown>
        </Header>

        <Content style={{ margin: '24px', minHeight: 'calc(100vh - 116px)' }}>
          <Suspense fallback={<div style={{ display: 'flex', justifyContent: 'center', paddingTop: 80 }}><Spin size="large" /></div>}>
            <Outlet />
          </Suspense>
        </Content>
      </Layout>
    </Layout>
  )
}
