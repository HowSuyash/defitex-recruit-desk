import { useState } from 'react'
import { api } from '../api'
import CandidateForm from '../components/CandidateForm'
import StageBadge from '../components/StageBadge'
import { Drawer, EmptyState, ErrorBanner, Loading, PageHeader } from '../components/ui'
import { noticeText, STAGES } from '../constants'
import { initials } from '../format'
import { navigate } from '../router'
import useApi from '../useApi'

const NOTICE_FILTERS = [
  { value: '', label: 'Any notice period' },
  { value: '0', label: 'Immediate joiners' },
  { value: '15', label: '15 days or less' },
  { value: '30', label: '30 days or less' },
  { value: '60', label: '60 days or less' },
]

export default function Candidates({ user, dataVersion, onChanged, route }) {
  const [filters, setFilters] = useState(() => ({
    q: route.query.get('q') ?? '',
    stage: route.query.get('stage') ?? '',
    job: route.query.get('job') ?? '',
    max_notice_days: route.query.get('max_notice_days') ?? '',
  }))
  const [adding, setAdding] = useState(false)
  const jobs = useApi('/jobs/', null, dataVersion)
  const { data, error, loading, reload } = useApi('/candidates/', filters, dataVersion)
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }))
  const filtered = Object.values(filters).some(Boolean)

  // Recruiters may only add candidates to their own jobs, so only offer those.
  const addableJobs = (jobs.data ?? []).filter((j) => user.role === 'admin' || j.recruiter === user.id)

  async function create(values) {
    const created = await api('/candidates/', { method: 'POST', body: values })
    setAdding(false)
    onChanged()
    navigate(`candidates/${created.id}`)
  }

  return (
    <>
      <PageHeader
        title="Candidates"
        subtitle="Search and filter everyone. Open a profile for match analysis and full history."
        actions={
          user.role !== 'viewer' && (
            <>
              <a className="button" href="#/resumes">
                Upload resume
              </a>
              <button className="primary" onClick={() => setAdding(true)}>
                Add candidate
              </button>
            </>
          )
        }
      />

      <div className="filters">
        <input placeholder="Search name, email, skill, city…" value={filters.q} onChange={set('q')} aria-label="Search" />
        <select value={filters.stage} onChange={set('stage')} aria-label="Stage">
          <option value="">All stages</option>
          {STAGES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <select value={filters.job} onChange={set('job')} aria-label="Job">
          <option value="">All jobs</option>
          {(jobs.data ?? []).map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </select>
        <select value={filters.max_notice_days} onChange={set('max_notice_days')} aria-label="Notice period">
          {NOTICE_FILTERS.map((n) => (
            <option key={n.value} value={n.value}>
              {n.label}
            </option>
          ))}
        </select>
        {filtered && (
          <button className="link small" onClick={() => setFilters({ q: '', stage: '', job: '', max_notice_days: '' })}>
            Clear filters
          </button>
        )}
      </div>

      <ErrorBanner error={error} onRetry={reload} />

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
              <tr
                key={c.id}
                onClick={() => navigate(`candidates/${c.id}`)}
                onKeyDown={(e) => e.key === 'Enter' && navigate(`candidates/${c.id}`)}
                tabIndex={0}
                className="clickable"
              >
                <td>
                  <div className="person">
                    <span className="avatar">{initials(c.full_name)}</span>
                    <div>
                      <strong>{c.full_name}</strong>
                      <div className="muted small">{c.email || c.phone || 'No contact details'}</div>
                    </div>
                  </div>
                </td>
                <td>{c.job_title ?? <span className="muted">—</span>}</td>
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
        {loading && !data && <Loading rows={6} />}
        {!loading && data?.length === 0 && (
          <EmptyState icon="search" title={filtered ? 'No candidates match these filters' : 'No candidates yet'}>
            {filtered ? 'Try clearing a filter.' : 'Add one, upload a resume, or import a spreadsheet.'}
          </EmptyState>
        )}
      </div>
      {data?.length > 0 && <p className="small muted table-foot">{data.length} candidate(s)</p>}

      {adding && (
        <Drawer title="Add candidate" onClose={() => setAdding(false)}>
          <CandidateForm
            jobs={addableJobs}
            initial={{ job: addableJobs.length === 1 ? addableJobs[0].id : '' }}
            onSubmit={create}
            onCancel={() => setAdding(false)}
            submitLabel="Add candidate"
          />
        </Drawer>
      )}
    </>
  )
}
