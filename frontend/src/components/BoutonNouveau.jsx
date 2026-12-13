import { Button, Dropdown } from 'antd'
import {
  PlusOutlined, DownOutlined, FileTextOutlined, TeamOutlined, InboxOutlined,
  ShoppingCartOutlined, AppstoreOutlined, AuditOutlined, MedicineBoxOutlined,
  FileProtectOutlined, ExperimentOutlined, ShopOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'

// Raccourcis de création : chaque entrée ouvre directement le formulaire de la page
// (convention ?nouveau=1 du cahier des charges, lue par useActionUrl dans chaque page)
const CREATIONS = [
  { key: 'bl',          label: 'Bon de livraison', icon: <FileTextOutlined />,     url: '/bons-livraison?nouveau=1' },
  { key: 'client',      label: 'Client',           icon: <TeamOutlined />,         url: '/clients?nouveau=1' },
  { key: 'produit',     label: 'Produit',          icon: <InboxOutlined />,        url: '/produits?nouveau=1' },
  { key: 'da',          label: "Demande d'achat",  icon: <ShoppingCartOutlined />, url: '/demandes-achat?nouveau=1' },
  { key: 'bc',          label: 'Bon de commande',  icon: <AppstoreOutlined />,     url: '/achats?nouveau=1' },
  { key: 'fournisseur', label: 'Fournisseur',      icon: <ShopOutlined />,         url: '/fournisseurs?nouveau=1' },
  { key: 'inventaire',  label: 'Inventaire',       icon: <AuditOutlined />,        url: '/inventaire?nouveau=1' },
  { key: 'patient',     label: 'Patient Hulio',    icon: <MedicineBoxOutlined />,  url: '/suivi-hulio?nouveau=1' },
  { key: 'avoir',       label: 'Avoir',            icon: <FileProtectOutlined />,  url: '/avoirs?nouveau=1' },
  { key: 'fabrication', label: 'Fabrication',      icon: <ExperimentOutlined />,   url: '/production?nouveau=1' },
]

export default function BoutonNouveau() {
  const navigate = useNavigate()

  const items = CREATIONS.map(c => ({
    key: c.key,
    icon: <span style={{ fontSize: 16 }}>{c.icon}</span>,
    label: <span style={{ fontSize: 15, padding: '4px 0', display: 'inline-block' }}>{c.label}</span>,
  }))

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      menu={{
        items,
        onClick: ({ key }) => {
          const c = CREATIONS.find(x => x.key === key)
          if (c) navigate(c.url)
        },
      }}
    >
      <Button type="primary" size="large" icon={<PlusOutlined />} style={{ height: 54, paddingInline: 24, borderRadius: 14, fontSize: 18 }}>
        Nouveau <DownOutlined style={{ fontSize: 12 }} />
      </Button>
    </Dropdown>
  )
}
