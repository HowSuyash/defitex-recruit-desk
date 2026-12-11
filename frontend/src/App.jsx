import { useCallback, useEffect, useState } from 'react'
import { api, getToken, setToken } from './api'
import Assistant from './components/Assistant'
import Icon from './components/Icon'
import Login from './components/Login'
import { initials } from './format'
import Activity from './pages/Activity'
import CandidateProfile from './pages/CandidateProfile'
import Candidates from './pages/Candidates'
import Dashboard from './pages/Dashboard'
import Documents from './pages/Documents'
import EvalLab from './pages/EvalLab'
import Import from './pages/Import'
import Intelligence from './pages/Intelligence'
import JobDetail from './pages/JobDetail'
import Jobs from './pages/Jobs'
import Pipeline from './pages/Pipeline'
import Resumes from './pages/Resumes'
import { useRoute } from './router'

const NAV = [
  {
    section: 'Workspace',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', component: Dashboard },
      { id: 'jobs', label: 'Jobs', icon: 'jobs', component: Jobs, detail: JobDetail },
      { id: 'candidates', label: 'Candidates', icon: 'candidates', component: Candidates, detail: CandidateProfile },
      { id: 'pipeline', label: 'Hiring Pipeline', icon: 'pipeline', component: Pipeline },
    ],
  },
  {
    section: 'AI',
    items: [
      { id: 'assistant', label: 'AI Assistant', icon: 'assistant', component: null },
      { id: 'intelligence', label: 'Candidate Intelligence', icon: 'intelligence', component: Intelligence },
      { id: 'evals', label: 'AI Evaluation Lab', icon: 'eval', component: EvalLab },
    ],
  },
  {
    section: 'Records',
    items: [
      { id: 'activity', label: 'Activity & Audit Log', icon: 'activity', component: Activity },
      { id: 'resumes', label: 'Resume Upload', icon: 'resume', component: Resumes, roles: ['admin', 'recruiter'] },
      { id: 'import', label: 'Import CSV', icon: 'upload', component: Import, roles: ['admin'] },
      { id: 'documents', label: 'Policy Documents', icon: 'docs', component: Documents },
    ],
  },
]

const PANEL_KEY = 'recruit-desk-assistant-open'

export default function App() {
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(Boolean(getToken()))
  const [assistantOpen, setAssistantOpen] = useState(() => {
    const saved = localStorage.getItem(PANEL_KEY)
    return saved === null ? window.innerWidth >= 1500 : saved === '1'
  })
  const [menuOpen, setMenuOpen] = useState(false)
  // Bumped whenever data changes elsewhere (e.g. an approved assistant action), so open pages reload.
  const [dataVersion, setDataVersion] = useState(0)
  const route = useRoute()

  useEffect(() => {
    if (!getToken()) return
    api('/auth/me/')
      .then(setUser)
      .catch(() => setToken(null))
      .finally(() => setChecking(false))
  }, [])

  useEffect(() => {
    const onExpired = () => setUser(null)
    window.addEventListener('auth:expired', onExpired)
    return () => window.removeEventListener('auth:expired', onExpired)
  }, [])

  useEffect(() => {
    localStorage.setItem(PANEL_KEY, assistantOpen ? '1' : '0')
  }, [assistantOpen])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route.page, route.id])

  const refresh = useCallback(() => setDataVersion((v) => v + 1), [])

  if (checking) return <div className="splash">Loading…</div>
  if (!user) return <Login onLogin={(u) => setUser(u)} />

  const sections = NAV.map((s) => ({ ...s, items: s.items.filter((p) => !p.roles || p.roles.includes(user.role)) }))
  const all = sections.flatMap((s) => s.items)
  const current = all.find((p) => p.id === route.page) ?? all[0]
  const onAssistantPage = current.id === 'assistant'
  const Page = route.id && current.detail ? current.detail : current.component

  const logout = () => {
    setToken(null)
    setUser(null)
    sessionStorage.clear()
  }

  return (
    <div className={`shell ${assistantOpen && !onAssistantPage ? 'with-assistant' : ''} ${menuOpen ? 'menu-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src="/logo.svg" alt="" />
          <span>Recruit Desk</span>
          <button className="menu-toggle" onClick={() => setMenuOpen((o) => !o)} aria-label="Menu">
            <Icon name={menuOpen ? 'x' : 'menu'} />
          </button>
        </div>
        <nav>
          {sections.map((s) => (
            <div key={s.section} className="nav-section">
              <span className="nav-heading">{s.section}</span>
              {s.items.map((p) => (
                <a
                  key={p.id}
                  href={`#/${p.id}`}
                  className={p.id === current.id ? 'active' : ''}
                  aria-current={p.id === current.id ? 'page' : undefined}
                  onClick={() => setMenuOpen(false)}
                >
                  <Icon name={p.icon} />
                  {p.label}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="who">
            <span className="avatar sm">{initials(user.first_name || user.username)}</span>
            <div>
              <strong>{user.first_name || user.username}</strong>
              <span className={`role role-${user.role}`}>{user.role}</span>
            </div>
          </div>
          <button className="icon-button" onClick={logout} aria-label="Log out" title="Log out">
            <Icon name="logout" />
          </button>
        </div>
      </aside>

      <main className="content">
        {onAssistantPage ? (
          <Assistant user={user} onDataChanged={refresh} variant="page" />
        ) : (
          <Page
            key={`${route.page}/${route.id ?? ''}/${route.query}`}
            id={route.id}
            route={route}
            user={user}
            dataVersion={dataVersion}
            onChanged={refresh}
          />
        )}
      </main>

      {!onAssistantPage &&
        (assistantOpen ? (
          <Assistant user={user} onClose={() => setAssistantOpen(false)} onDataChanged={refresh} />
        ) : (
          <button className="assistant-fab" onClick={() => setAssistantOpen(true)}>
            <Icon name="assistant" /> Ask AI
          </button>
        ))}
    </div>
  )
}
