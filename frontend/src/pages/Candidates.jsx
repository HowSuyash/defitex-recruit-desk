import { useState } from 'react'
import { api } from '../api'
import CandidateDrawer from '../components/CandidateDrawer'
import CandidateForm from '../components/CandidateForm'
import StageBadge from '../components/StageBadge'
import { noticeText, STAGES } from '../constants'
import useApi from '../useApi'

const NOTICE_FILTERS = [
  { value: '', label: 'Any notice period' },
  { value: '0', label: 'Immediate joiners' },
  { value: '15', label: '15 days or less' },
  { value: '30', label: '30 days or less' },
  { value: '60', label: '60 days or less' },
]

export default function Candidates({ user, dataVersion, onChanged }) {
  const [filters, setFilters] = useState({ q: '', stage: '', job: '', max_notice_days: '' })
  const [openId, setOpenId] = useState(null)
  const [adding, setAdding] = useState(false)
  const jobs = useApi('/jobs/', null, dataVersion)
  const { data, error, loading } = useApi('/candidates/', filters, dataVersion)
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }))

  // Recruiters may only add candidates to their own jobs, so only offer those.
  const addableJobs = (jobs.data ?? []).filter((j) => user.role === 'admin' || j.recruiter === user.id)

  async function create(values) {
    await api('/candidates/', { method: 'POST', body: values })
    setAdding(false)
    onChanged()
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Candidates</h1>
          <p className="muted">Search and filter everyone. Click a row for details and history.</p>
        </div>
        {user.role !== 'viewer' && (
          <button className="primary" onClick={() => setAdding(true)}>
            Add candidate
          </button>
        )}
      </header>

      <div className="filters">
        <input placeholder="Search name, email, skill, city…" value={filters.q} onChange={set('q')} />
        <select value={filters.stage} onChange={set('stage')}>
          <option value="">All stages</option>
          {STAGES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <select value={filters.job} onChange={set('job')}>
          <option value="">All jobs</option>
          {(jobs.data ?? []).map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </select>
        <select value={filters.max_notice_days} onChange={set('max_notice_days')}>
          {NOTICE_FILTERS.map((n) => (
            <option key={n.value} value={n.value}>
              {n.label}
            </option>
          ))}
        </select>
      </div>

      {error && <p className="error banner">{error}</p>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Job</th>
              <th>Stage</th>
              <th>Notice</th>
              <th>Exp.</th>
              <th>Location</th>
              <th>Skills</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((c) => (
              <tr key={c.id} onClick={() => setOpenId(c.id)} className="clickable">
                <td>
                  <strong>{c.full_name}</strong>
                  <div className="muted small">{c.email || c.phone}</div>
                </td>
                <td>{c.job_title ?? '—'}</td>
                <td>
                  <StageBadge stage={c.stage} />
                </td>
                <td>{noticeText(c.notice_period_days)}</td>
                <td>{c.experience_years !== null ? `${Number(c.experience_years)}y` : '—'}</td>
                <td>{c.location || '—'}</td>
                <td className="skills">{c.skills || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && data?.length === 0 && <p className="empty">No candidates match these filters.</p>}
      </div>

      {openId && (
        <CandidateDrawer id={openId} user={user} dataVersion={dataVersion} onClose={() => setOpenId(null)} onChanged={onChanged} />
      )}

      {adding && (
        <div className="drawer-backdrop" onClick={() => setAdding(false)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()}>
            <h2>Add candidate</h2>
            <CandidateForm
              jobs={addableJobs}
              initial={{ job: addableJobs.length === 1 ? addableJobs[0].id : '' }}
              onSubmit={create}
              onCancel={() => setAdding(false)}
              submitLabel="Add candidate"
            />
          </aside>
        </div>
      )}
    </>
  )
}
