import { useCallback, useEffect, useState } from 'react'
import { api, getToken, setToken } from './api'
import Assistant from './components/Assistant'
import Login from './components/Login'
import Candidates from './pages/Candidates'
import Documents from './pages/Documents'
import Import from './pages/Import'
import Jobs from './pages/Jobs'
import Pipeline from './pages/Pipeline'

const PAGES = [
  { id: 'pipeline', label: 'Pipeline', component: Pipeline },
  { id: 'candidates', label: 'Candidates', component: Candidates },
  { id: 'jobs', label: 'Jobs', component: Jobs },
  { id: 'import', label: 'Import CSV', component: Import, adminOnly: true },
  { id: 'documents', label: 'Documents', component: Documents },
]

// Tiny hash router: #/candidates -> "candidates". Enough for five pages.
function useHashPage() {
  const read = () => window.location.hash.replace(/^#\/?/, '') || 'pipeline'
  const [page, setPage] = useState(read)
  useEffect(() => {
    const onChange = () => setPage(read())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return page
}

export default function App() {
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(Boolean(getToken()))
  const [assistantOpen, setAssistantOpen] = useState(true)
  // Bumped whenever data changes elsewhere (e.g. an approved assistant action),
  // so open pages know to reload.
  const [dataVersion, setDataVersion] = useState(0)
  const page = useHashPage()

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

  const refresh = useCallback(() => setDataVersion((v) => v + 1), [])

  if (checking) return <div className="splash">Loading…</div>
  if (!user) return <Login onLogin={(u) => setUser(u)} />

  const visible = PAGES.filter((p) => !p.adminOnly || user.role === 'admin')
  const current = visible.find((p) => p.id === page) ?? visible[0]
  const Page = current.component

  const logout = () => {
    setToken(null)
    setUser(null)
    sessionStorage.clear()
  }

  return (
    <div className={`shell ${assistantOpen ? 'with-assistant' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">R</span>
          <span>Recruit Desk</span>
        </div>
        <nav>
          {visible.map((p) => (
            <a key={p.id} href={`#/${p.id}`} className={p.id === current.id ? 'active' : ''}>
              {p.label}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="who">
            <strong>{user.first_name || user.username}</strong>
            <span className={`role role-${user.role}`}>{user.role}</span>
          </div>
          <button className="link" onClick={logout}>
            Log out
          </button>
        </div>
      </aside>

      <main className="content">
        <Page user={user} dataVersion={dataVersion} onChanged={refresh} />
      </main>

      {assistantOpen ? (
        <Assistant user={user} onClose={() => setAssistantOpen(false)} onDataChanged={refresh} />
      ) : (
        <button className="assistant-fab" onClick={() => setAssistantOpen(true)}>
          Ask the assistant
        </button>
      )}
    </div>
  )
}
