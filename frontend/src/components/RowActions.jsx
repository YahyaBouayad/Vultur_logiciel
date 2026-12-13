import { useState } from 'react'
import { Button, Dropdown, Modal, Space, Typography } from 'antd'
import { ExclamationCircleOutlined } from '@ant-design/icons'
import { COULEURS, TONS_STATUT } from '../theme'

const { Text } = Typography

// ─────────────────────────────────────────────────────────────────────────────
// Actions d'une ligne de tableau : au plus 2 boutons libellés visibles, le reste dans
// un menu « Plus ⋯ ». Chaque clic est isolé de la ligne (qui, elle, ouvre le détail).
//
// <RowActions
//   principales={[{ key, label, icon?, onClick, primary?, danger?, disabled?, confirm? }]}
//   autres={[ … mêmes items … ]}
// />
// confirm : { titre, texte?, okText? } → fenêtre de confirmation avant l'action.
// Un item `false`/`null` est ignoré (pratique pour les actions conditionnelles).
// ─────────────────────────────────────────────────────────────────────────────

const stop = (e) => e?.stopPropagation?.()

export default function RowActions({ principales = [], autres = [], size = 'middle' }) {
  const [aConfirmer, setAConfirmer] = useState(null)
  const [enCours, setEnCours] = useState(false)
  // Action directe (sans confirmation) en cours : son bouton est grisé jusqu'à la fin,
  // ce qui évite un double envoi sur un double clic
  const [enCoursKey, setEnCoursKey] = useState(null)

  const visibles = principales.filter(Boolean)
  const menu = autres.filter(Boolean)

  const declencher = async (item) => {
    if (!item || item.disabled) return
    if (item.confirm) {
      setAConfirmer(item)
      return
    }
    if (enCoursKey != null) return
    setEnCoursKey(item.key)
    try {
      await item.onClick?.()
    } finally {
      setEnCoursKey(null)
    }
  }

  const confirmer = async () => {
    const item = aConfirmer
    if (!item) return
    setEnCours(true)
    try {
      await item.onClick?.()
    } finally {
      setEnCours(false)
      setAConfirmer(null)
    }
  }

  return (
    // Le conteneur arrête aussi les clics venant de la fenêtre de confirmation
    // (les événements React remontent à travers les portails jusqu'à la ligne)
    <div onClick={stop} onDoubleClick={stop} style={{ display: 'inline-block' }}>
      <Space size={6} wrap={false}>
        {visibles.map(item => (
          <Button
            key={item.key}
            size={size}
            type={item.primary ? 'primary' : 'default'}
            danger={item.danger}
            icon={item.icon}
            disabled={item.disabled}
            loading={enCoursKey === item.key}
            onClick={(e) => { stop(e); declencher(item) }}
          >
            {item.label}
          </Button>
        ))}

        {menu.length > 0 && (
          <Dropdown
            trigger={['click']}
            placement="bottomRight"
            menu={{
              items: menu.map(item => ({
                key: item.key,
                label: <span style={{ fontSize: 15 }}>{item.label}</span>,
                icon: item.icon,
                danger: item.danger,
                disabled: item.disabled,
                style: { padding: '8px 14px' },
              })),
              onClick: ({ key, domEvent }) => {
                stop(domEvent)
                declencher(menu.find(i => String(i.key) === String(key)))
              },
            }}
          >
            <Button
              size={size}
              onClick={stop}
              style={{ height: 44, borderWidth: 2, borderColor: COULEURS.ligne, color: COULEURS.graphite, paddingInline: 16 }}
            >
              Plus <span aria-hidden="true" style={{ marginLeft: 2, fontWeight: 700 }}>⋯</span>
            </Button>
          </Dropdown>
        )}
      </Space>

      <Modal
        open={!!aConfirmer}
        title={
          <Space>
            <ExclamationCircleOutlined style={{ color: aConfirmer?.danger ? TONS_STATUT.danger.couleur : TONS_STATUT.alerte.couleur }} />
            {aConfirmer?.confirm?.titre || 'Confirmer ?'}
          </Space>
        }
        onOk={confirmer}
        onCancel={() => { if (!enCours) setAConfirmer(null) }}
        okText={aConfirmer?.confirm?.okText || 'Oui, confirmer'}
        cancelText="Non, revenir"
        okButtonProps={{ danger: !!aConfirmer?.danger, size: 'large' }}
        cancelButtonProps={{ size: 'large', disabled: enCours }}
        confirmLoading={enCours}
        mask={{ closable: !enCours }}
        width={460}
        destroyOnHidden
      >
        {aConfirmer?.confirm?.texte && (
          <Text style={{ fontSize: 15 }}>{aConfirmer.confirm.texte}</Text>
        )}
      </Modal>
    </div>
  )
}
