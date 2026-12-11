import { useState } from 'react'
import { api, setToken } from '../api'
import { DEMO_USERS } from '../constants'
import Icon from './Icon'
import { Avatar } from './ui'

const POINTS = [
  { icon: 'pipeline', title: 'One clean pipeline', text: 'Jobs, candidates and every stage move, with a full audit trail.' },
  { icon: 'intelligence', title: 'Explainable matching', text: 'Scores built only from evidence in each record, never from who someone is.' },
  { icon: 'shield-check', title: 'An assistant you approve', text: 'It cites its sources and prepares changes; nothing applies without your click.' },
]

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)

  async function login(name, pass) {
    setBusy(name || 'form')
    setError('')
    try {
      const { token, user } = await api('/auth/login/', { method: 'POST', body: { username: name, password: pass } })
      setToken(token)
      onLogin(user)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="login-page">
      <section className="login-aside">
        <div className="login-brand">
          <img src="/logo.svg" alt="" />
          <span>Recruit Desk</span>
        </div>
        <div className="login-pitch">
          <h1>Hiring, without the messy spreadsheet.</h1>
          <p>Track every candidate, match them to jobs with reasons you can check, and let an assistant do the legwork under your approval.</p>
          <ul>
            {POINTS.map((p) => (
              <li key={p.title}>
                <span className="lp-icon">
                  <Icon name={p.icon} size={16} />
                </span>
                <span>
                  <strong>{p.title}</strong>
                  <span>{p.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <span className="login-foot">Django · React · an LLM that cites its sources</span>
      </section>

      <section className="login-main">
        <div className="login-card">
          <div className="login-brand mobile">
            <img src="/logo.svg" alt="" />
            <span>Recruit Desk</span>
          </div>
          <h2>Sign in</h2>
          <p className="muted">Use a demo account below, or your own credentials.</p>

          <form
            className="login-form"
            onSubmit={(e) => {
              e.preventDefault()
              login(username, password)
            }}
          >
            <label>
              Username
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" />
            </label>
            <label>
              Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </label>
            {error && (
              <p className="error small row gap-sm">
                <Icon name="alert-circle" size={14} /> {error}
              </p>
            )}
            <button className="primary lg block" disabled={Boolean(busy) || !username || !password}>
              {busy === 'form' || busy === username ? <Icon name="loader" size={15} className="spin" /> : null}
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="demo-divider">
            <span>Demo accounts · password demo1234</span>
          </div>
          <div className="demo-users">
            {DEMO_USERS.map((u) => (
              <button key={u.username} className="demo-user" disabled={Boolean(busy)} onClick={() => login(u.username, 'demo1234')}>
                <Avatar name={u.username} size="sm" />
                <span className="grow">
                  <span className="row gap-sm">
                    <strong className="cap">{u.username}</strong>
                    <span className={`role role-${u.role.toLowerCase()}`}>{u.role}</span>
                  </span>
                  <span className="xsmall muted">{u.blurb}</span>
                </span>
                {busy === u.username ? <Icon name="loader" size={14} className="spin" /> : <Icon name="arrow" size={14} className="du-go" />}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
