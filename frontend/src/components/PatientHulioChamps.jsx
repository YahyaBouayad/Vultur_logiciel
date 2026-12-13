import { Form, Input, Divider, Row, Col } from 'antd'
import { COULEURS, POLICE_TITRE } from '../theme'

// Champs du formulaire « patient Hulio », à placer dans un <Form> Ant Design.
// Mêmes champs, libellés et validations que les formulaires actuels de Clients.jsx
// (type « hulio ») et de Suivi Hulio (nouveau patient).
//
// <PatientHulioChamps />                    → identité + assurance (Suivi Hulio, nouveau patient)
// <PatientHulioChamps mode="assurance" />   → seulement l'assurance (Clients : nom, téléphone,
//                                             adresse… sont déjà les champs communs du client)
//
// Rappel pour l'enregistrement (inchangé) : POST /clients { ...valeurs, type_client: 'hulio', ice: null }.

export default function PatientHulioChamps({ mode = 'complet', autoFocus = false }) {
  return (
    <>
      {mode !== 'assurance' && (
        <>
          <Form.Item name="nom" label="Nom du patient" rules={[{ required: true, message: 'Nom requis' }]}>
            <Input autoFocus={autoFocus} placeholder="Nom et prénom" />
          </Form.Item>
          <Form.Item name="telephone" label="Téléphone">
            <Input placeholder="Ex : +212 6 00 00 00 00" />
          </Form.Item>
          <Form.Item name="contact" label="Personne à contacter">
            <Input placeholder="Optionnel" />
          </Form.Item>
          <Form.Item name="mail" label="Email">
            <Input placeholder="Optionnel" />
          </Form.Item>
          <Form.Item name="adresse" label="Adresse de livraison">
            <Input placeholder="Ex : 12 avenue Hassan II, Casablanca" />
          </Form.Item>
        </>
      )}

      <Divider titlePlacement="start" style={{ fontSize: 17, fontFamily: POLICE_TITRE, fontWeight: 600, color: COULEURS.graphite }}>Assurance (facture ANAM)</Divider>
      <Form.Item name="nom_assure" label="Nom et prénom de l'assuré" extra="Laisser vide si le patient est lui-même l'assuré">
        <Input />
      </Form.Item>
      <Row gutter={12}>
        <Col xs={24} sm={12}>
          <Form.Item name="immatriculation" label="N° d'immatriculation de l'assuré">
            <Input />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item name="numero_prise_en_charge" label="N° de prise en charge">
            <Input />
          </Form.Item>
        </Col>
      </Row>
    </>
  )
}
