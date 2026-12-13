import { Form, Input, Button, Card, Typography, Alert } from 'antd'
import { UserOutlined, LockOutlined } from '@ant-design/icons'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useSettings } from '../context/SettingsContext'
import { COULEURS, POLICE_TITRE } from '../theme'

const { Title, Text } = Typography

export default function Login() {
  const { login } = useAuth()
  const { reload: reloadSettings } = useSettings()
  const navigate = useNavigate()
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  const onFinish = async ({ email, mot_de_passe }) => {
    setError(null)
    setLoading(true)
    try {
      await login(email, mot_de_passe)
      await reloadSettings()
      navigate('/dashboard')
    } catch {
      setError('Email ou mot de passe incorrect.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: COULEURS.menuFond,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 16,
    }}>
      <Card style={{ width: 440, maxWidth: '100%', borderRadius: 20, border: 'none' }} styles={{ body: { padding: 36 } }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <span
            aria-hidden="true"
            style={{ width: 56, height: 56, borderRadius: 16, background: COULEURS.bleu, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}
          >
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6l8 13 8-13" /></svg>
          </span>
          <Title level={2} style={{ margin: 0, color: COULEURS.graphite, fontFamily: POLICE_TITRE, fontWeight: 700, letterSpacing: -0.5 }}>Vultur</Title>
          <Text style={{ fontSize: 17, color: COULEURS.texteSecond }}>Connectez-vous à votre espace</Text>
        </div>

        {error && <Alert message={error} type="error" showIcon style={{ marginBottom: 16, fontSize: 16 }} />}

        <Form layout="vertical" onFinish={onFinish} size="large">
          <Form.Item name="email" rules={[{ required: true, message: 'Email requis' }]}>
            <Input prefix={<UserOutlined />} placeholder="Email" style={{ height: 52, fontSize: 17 }} />
          </Form.Item>

          <Form.Item name="mot_de_passe" rules={[{ required: true, message: 'Mot de passe requis' }]}>
            <Input.Password prefix={<LockOutlined />} placeholder="Mot de passe" style={{ height: 52, fontSize: 17 }} />
          </Form.Item>

          <Form.Item style={{ marginBottom: 0 }}>
            <Button type="primary" htmlType="submit" block loading={loading}
              style={{ height: 56, fontSize: 18 }}>
              Se connecter
            </Button>
          </Form.Item>
        </Form>
      </Card>
    </div>
  )
}
