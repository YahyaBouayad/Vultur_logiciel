import { useEffect, useMemo, useState } from 'react'
import { Card, Row, Col, Statistic, Table, Tag, Typography, Empty } from 'antd'
import { totalLignes, sousTotalLigne } from './tiersUtils'
import { COULEURS, POLICE_TITRE } from '../../theme'

const { Text } = Typography

// ─────────────────────────────────────────────────────────────────────────────
// Historique des documents d'un tiers (BL d'un client, bons de commande d'un fournisseur) :
// 4 indicateurs + tableau dépliable (détail des lignes). Chargé à l'affichage.
//
// <TiersHistorique
//   charger={() => Promise<doc[]>}
//   statutFini="livré"                   // statut « terminé » (livré / reçu)
//   kpis={(stats) => [{ titre, valeur, couleur, icone, suffix? }]}
//   colonnes={[...]}                     // colonnes du tableau des documents
//   nomProduit={(id) => string}
//   titre="Historique des bons de livraison"
//   texteEnAttente={(montant) => '… MAD en attente de livraison'}
//   vide="Aucun bon de livraison pour ce client"
// />
// ─────────────────────────────────────────────────────────────────────────────

export default function TiersHistorique({
  charger, statutFini, kpis, colonnes, nomProduit, titre, texteEnAttente, vide,
}) {
  const [documents, setDocuments] = useState([])
  const [chargement, setChargement] = useState(true)

  // Le composant est remonté à chaque fiche (key = id du tiers) : un seul chargement
  useEffect(() => {
    let actif = true
    Promise.resolve()
      .then(charger)
      .then(liste => { if (actif) setDocuments(Array.isArray(liste) ? liste : []) })
      .catch(() => { if (actif) setDocuments([]) })
      .finally(() => { if (actif) setChargement(false) })
    return () => { actif = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const stats = useMemo(() => {
    const finis   = documents.filter(d => d.statut === statutFini)
    const enCours = documents.filter(d => d.statut !== statutFini)
    return {
      total: documents.length,
      finis: finis.length,
      enCours: enCours.length,
      montantFini: finis.reduce((s, d) => s + totalLignes(d), 0),
      montantEnCours: enCours.reduce((s, d) => s + totalLignes(d), 0),
    }
  }, [documents, statutFini])

  const ligneColumns = [
    { title: 'Produit', dataIndex: 'produit_id', render: id => <Text strong>{nomProduit(id)}</Text> },
    { title: 'Qté', dataIndex: 'quantite', width: 60, align: 'center' },
    { title: 'Prix unit.', dataIndex: 'prix_unitaire', width: 120, render: v => `${Number(v).toFixed(2)} MAD` },
    {
      title: 'Remise', dataIndex: 'remise', width: 80, align: 'center',
      render: v => Number(v) > 0 ? <Tag color="orange">{Number(v)}%</Tag> : <Text type="secondary">—</Text>,
    },
    {
      title: 'Sous-total', key: 'soustotal', width: 130,
      render: (_, l) => <Text strong style={{ color: COULEURS.graphite }}>{sousTotalLigne(l).toFixed(2)} MAD</Text>,
    },
  ]

  return (
    <>
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        {kpis(stats).map(k => (
          <Col xs={12} sm={6} key={k.titre}>
            <Card size="small" style={{ borderRadius: 20, height: '100%' }} styles={{ body: { padding: '14px 16px' } }}>
              <Statistic
                title={<span style={{ fontSize: 15, color: COULEURS.texteSecond }}>{k.titre}</span>}
                value={k.valeur}
                suffix={k.suffix}
                styles={{ content: { fontFamily: POLICE_TITRE, fontSize: k.suffix ? 20 : 24, fontWeight: 600, color: COULEURS.graphite } }}
                prefix={k.icone && <span style={{ color: k.couleur || COULEURS.bleu, marginRight: 4 }}>{k.icone}</span>}
              />
            </Card>
          </Col>
        ))}
      </Row>

      <Card size="small" style={{ borderRadius: 20, overflow: 'hidden' }} styles={{ body: { padding: 0 } }}>
        <div style={{ padding: '12px 16px', borderBottom: `1px solid ${COULEURS.ligneDouce}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <Text strong style={{ fontFamily: POLICE_TITRE, fontWeight: 600, fontSize: 18, color: COULEURS.graphite }}>{titre}</Text>
          {stats.montantEnCours > 0 && (
            <Text type="secondary" style={{ fontSize: 14 }}>{texteEnAttente(stats.montantEnCours)}</Text>
          )}
        </div>
        {documents.length === 0 && !chargement ? (
          <Empty description={vide} style={{ padding: 40 }} />
        ) : (
          <Table
            columns={colonnes}
            dataSource={documents}
            rowKey="id"
            size="small"
            loading={chargement}
            pagination={documents.length > 10 ? { pageSize: 10, size: 'small' } : false}
            expandable={{
              expandedRowRender: (doc) => (
                <div style={{ padding: '8px 0', background: '#f7f8fa' }}>
                  <Table
                    size="small"
                    dataSource={doc.lignes}
                    rowKey="id"
                    pagination={false}
                    columns={ligneColumns}
                    style={{ margin: '0 8px' }}
                    summary={() => (
                      <Table.Summary.Row>
                        <Table.Summary.Cell index={0} colSpan={4} align="right">
                          <Text strong>Total HT</Text>
                        </Table.Summary.Cell>
                        <Table.Summary.Cell index={4}>
                          <Text strong style={{ color: COULEURS.graphite }}>{totalLignes(doc).toFixed(2)} MAD</Text>
                        </Table.Summary.Cell>
                      </Table.Summary.Row>
                    )}
                  />
                </div>
              ),
              rowExpandable: doc => (doc.lignes || []).length > 0,
            }}
          />
        )}
      </Card>
    </>
  )
}
