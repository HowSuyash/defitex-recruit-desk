import { useCallback, useEffect, useState } from 'react'
import { api, getToken, setToken } from './api'
import Assistant from './components/Assistant'
import Icon from './components/Icon'
import Login from './components/Login'
import { Avatar, Menu } from './components/ui'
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
      { id: 'dashboard', label: 'Overview', icon: 'dashboard', component: Dashboard },
      { id: 'jobs', label: 'Jobs', icon: 'jobs', component: Jobs, detail: JobDetail },
      { id: 'candidates', label: 'Candidates', icon: 'candidates', component: Candidates, detail: CandidateProfile },
      { id: 'pipeline', label: 'Hiring Pipeline', icon: 'pipeline', component: Pipeline },
    ],
  },
  {
    section: 'AI Workspace',
    items: [
      { id: 'assistant', label: 'AI Assistant', icon: 'assistant', component: null, badge: 'pending' },
      { id: 'intelligence', label: 'Candidate Intelligence', icon: 'intelligence', component: Intelligence },
      { id: 'evals', label: 'AI Evaluation Lab', icon: 'eval', component: EvalLab },
    ],
  },
  {
    section: 'Management',
    items: [
      { id: 'resumes', label: 'Resume Upload', icon: 'resume', component: Resumes, roles: ['admin', 'recruiter'] },
      { id: 'import', label: 'Import CSV', icon: 'upload', component: Import, roles: ['admin'] },
      { id: 'documents', label: 'Policy Documents', icon: 'docs', component: Documents },
      { id: 'activity', label: 'Activity & Audit Log', icon: 'activity', component: Activity },
    ],
  },
]

const COLLAPSE_KEY = 'recruit-desk-sidebar-collapsed'

export default function App() {
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(Boolean(getToken()))
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1')
  const [menuOpen, setMenuOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [pending, setPending] = useState(0)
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
    localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0')
  }, [collapsed])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route.page, route.id])

  // Proposals waiting for this user's decision, shown as a badge on the assistant.
  useEffect(() => {
    if (!user) return
    api('/assistant/actions/', { params: { status: 'pending' } })
      .then((list) => setPending(list.length))
      .catch(() => {})
  }, [user, dataVersion])

  // Ctrl/Cmd + J opens the quick assistant from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        setQuickOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const refresh = useCallback(() => setDataVersion((v) => v + 1), [])

  if (checking) {
    return (
      <div className="splash">
        <div className="splash-inner">
          <img src="/logo.svg" alt="" />
          <span className="small">Loading Recruit Desk…</span>
        </div>
      </div>
    )
  }
  if (!user) return <Login onLogin={(u) => setUser(u)} />

  const sections = NAV.map((s) => ({ ...s, items: s.items.filter((p) => !p.roles || p.roles.includes(user.role)) }))
  const all = sections.flatMap((s) => s.items)
  const current = all.find((p) => p.id === route.page) ?? all[0]
  const currentSection = sections.find((s) => s.items.includes(current))
  const onAssistantPage = current.id === 'assistant'
  const Page = route.id && current.detail ? current.detail : current.component
  const name = user.first_name || user.username

  const logout = () => {
    setToken(null)
    setUser(null)
    sessionStorage.clear()
  }

  return (
    <div className={`app ${collapsed ? 'collapsed' : ''} ${menuOpen ? 'menu-open' : ''}`}>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sb-brand">
          <a href="#/dashboard" className="sb-logo" aria-label="Recruit Desk, overview">
            <img src="/logo.svg" alt="" />
            <span className="sb-label">Recruit Desk</span>
          </a>
          <button
            className="icon-button sb-collapse"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon name={collapsed ? 'sidebar-open' : 'sidebar-close'} size={16} />
          </button>
          <button className="icon-button sb-close" onClick={() => setMenuOpen(false)} aria-label="Close menu">
            <Icon name="x" size={18} />
          </button>
        </div>

        <nav className="sb-nav">
          {sections.map((s) => (
            <div key={s.section} className="sb-group">
              <span className="sb-heading">{s.section}</span>
              {s.items.map((p) => {
                const active = p.id === current.id
                const badge = p.badge === 'pending' && pending > 0 ? pending : null
                return (
                  <a
                    key={p.id}
                    href={`#/${p.id}`}
                    className={`sb-item ${active ? 'active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    data-label={p.label}
                    onClick={() => setMenuOpen(false)}
                  >
                    <Icon name={p.icon} size={17} />
                    <span className="sb-label">{p.label}</span>
                    {badge && (
                      <span className="sb-badge" title={`${badge} proposal${badge === 1 ? '' : 's'} waiting for your approval`}>
                        {badge}
                      </span>
                    )}
                  </a>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="sb-foot">
          <Menu
            align="left"
            up
            label="Account"
            className="sb-account"
            trigger={({ toggle, props }) => (
              <button className="sb-user" onClick={toggle} {...props}>
                <Avatar name={name} size="sm" />
                <span className="sb-label sb-user-text">
                  <strong>{name}</strong>
                  <span>{user.role === 'viewer' ? 'Viewer · read only' : user.role === 'admin' ? 'Administrator' : 'Recruiter'}</span>
                </span>
                <Icon name="chevron-down" size={14} className="sb-label sb-chev" />
              </button>
            )}
            items={[
              { heading: true, label: `Signed in as ${user.username}` },
              { label: 'Activity & audit log', icon: 'activity', onClick: () => (window.location.hash = '#/activity') },
              { separator: true },
              { label: 'Log out', icon: 'logout', tone: 'danger', onClick: logout },
            ]}
          />
        </div>
      </aside>
      <div className="sb-scrim" onClick={() => setMenuOpen(false)} />

      <div className="main">
        <header className="topbar">
          <button className="icon-button topbar-menu" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Icon name="menu" size={19} />
          </button>
          <a href="#/dashboard" className="topbar-logo" aria-label="Recruit Desk">
            <img src="/logo.svg" alt="" />
          </a>
          <div className="crumbs">
            <span className="crumb-section">{currentSection?.section}</span>
            <Icon name="chevron-right" size={13} />
            <a href={`#/${current.id}`} className={route.id ? '' : 'crumb-current'}>
              {current.label}
            </a>
            {route.id && (
              <>
                <Icon name="chevron-right" size={13} />
                <span className="crumb-current">Details</span>
              </>
            )}
          </div>
          <div className="topbar-actions">
            {!onAssistantPage && (
              <button className="ask-ai" onClick={() => setQuickOpen(true)} title="Ask the assistant (Ctrl+J)">
                <Icon name="assistant" size={15} />
                <span>Ask AI</span>
                <kbd>Ctrl J</kbd>
              </button>
            )}
          </div>
        </header>

        <main className={`content ${onAssistantPage ? 'content-assistant' : ''}`}>
          {onAssistantPage ? (
            <Assistant user={user} onDataChanged={refresh} variant="page" />
          ) : (
            <div className="page" key={`${route.page}/${route.id ?? ''}`}>
              <Page
                key={`${route.page}/${route.id ?? ''}/${route.query}`}
                id={route.id}
                route={route}
                user={user}
                dataVersion={dataVersion}
                onChanged={refresh}
              />
            </div>
          )}
        </main>
      </div>

      {quickOpen && !onAssistantPage && (
        <>
          <div className="backdrop quick-backdrop" onClick={() => setQuickOpen(false)} />
          <Assistant user={user} onClose={() => setQuickOpen(false)} onDataChanged={refresh} variant="sheet" />
        </>
      )}
    </div>
  )
}
