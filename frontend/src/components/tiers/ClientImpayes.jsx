import { Table, Tag, Typography, Empty, Button, Space } from 'antd'
import { DollarOutlined, EyeOutlined } from '@ant-design/icons'
import { formatMontant, formatDate } from './tiersUtils'

const { Text } = Typography

// Factures impayées d'un client (données de GET /factures/impayes, montants TTC calculés par le serveur).
// « Encaisser » ouvre la fenêtre de paiement commune ; « Voir » ouvre la facture.
export default function ClientImpayes({ impayes, chargement, onEncaisser, onVoir }) {
  if (!chargement && impayes.length === 0) {
    return <Empty description="Aucune facture impayée pour ce client" style={{ padding: 32 }} />
  }

  const totalSolde = impayes.reduce((s, f) => s + Number(f.solde || 0), 0)

  const columns = [
    { title: 'Facture', dataIndex: 'numero', render: v => <Text strong>{v}</Text> },
    { title: 'Date', dataIndex: 'date_emission', width: 105, render: formatDate },
    {
      title: 'Échéance',
      dataIndex: 'date_echeance',
      width: 150,
      render: (v, f) => (
        <Space orientation="vertical" size={0}>
          <span>{formatDate(v)}</span>
          {f.jours_retard > 0
            ? <Tag color="red">En retard de {f.jours_retard} j</Tag>
            : <Tag color="blue">Pas encore échue</Tag>}
        </Space>
      ),
    },
    { title: 'Total TTC', dataIndex: 'montant_ttc', width: 130, align: 'right', render: formatMontant },
    {
      title: 'Reste à payer',
      dataIndex: 'solde',
      width: 140,
      align: 'right',
      render: v => <Text strong style={{ color: '#dc2626' }}>{formatMontant(v)}</Text>,
    },
    {
      title: '',
      key: 'actions',
      align: 'right',
      render: (_, f) => (
        <Space size={6}>
          <Button type="primary" icon={<DollarOutlined />} onClick={() => onEncaisser(f)}>Encaisser</Button>
          <Button icon={<EyeOutlined />} onClick={() => onVoir(f)}>Voir</Button>
        </Space>
      ),
    },
  ]

  return (
    <>
      {impayes.length > 0 && (
        <div style={{ marginBottom: 12, fontSize: 15 }}>
          <Text>Total restant à payer : </Text>
          <Text strong style={{ color: '#dc2626', fontSize: 17 }}>{formatMontant(totalSolde)}</Text>
          <Text type="secondary"> (TTC, avoirs et paiements déjà déduits)</Text>
        </div>
      )}
      <Table
        columns={columns}
        dataSource={impayes}
        rowKey="id"
        size="small"
        loading={chargement}
        scroll={{ x: 'max-content' }}
        pagination={impayes.length > 10 ? { pageSize: 10, size: 'small' } : false}
      />
    </>
  )
}
