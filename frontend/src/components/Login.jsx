import { useState } from 'react'
import { api, setToken } from '../api'
import { DEMO_USERS } from '../constants'

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function login(name, pass) {
    setBusy(true)
    setError('')
    try {
      const { token, user } = await api('/auth/login/', { method: 'POST', body: { username: name, password: pass } })
      setToken(token)
      onLogin(user)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="brand big">
          <img className="brand-logo" src="/logo.svg" alt="" />
          <span>Recruit Desk</span>
        </div>
        <p className="muted">Track candidates without the messy spreadsheet, with an assistant that cites its sources.</p>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            login(username, password)
          }}
        >
          <label>
            Username
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="primary" disabled={busy || !username || !password}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <div className="demo-users">
          <p className="muted small">Demo accounts (password <code>demo1234</code>). Each role sees different permissions:</p>
          {DEMO_USERS.map((u) => (
            <button key={u.username} className="demo-user" disabled={busy} onClick={() => login(u.username, 'demo1234')}>
              <strong>{u.username}</strong>
              <span className={`role role-${u.role.toLowerCase()}`}>{u.role}</span>
              <span className="muted small">{u.blurb}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
