import { useState } from 'react'
import { api } from '../api'
import CandidateDrawer from '../components/CandidateDrawer'
import CandidateForm from '../components/CandidateForm'
import { useFeedback } from '../components/feedbackContext'
import Icon from '../components/Icon'
import StageBadge from '../components/StageBadge'
import { Avatar, Drawer, EmptyState, ErrorBanner, Loading, PageHeader } from '../components/ui'
import { noticeText, STAGES } from '../constants'
import { daysSince, formatDate } from '../format'
import { navigate } from '../router'
import useApi from '../useApi'

const NOTICE_FILTERS = [
  { value: '', label: 'Any notice' },
  { value: '0', label: 'Immediate' },
  { value: '15', label: '≤ 15 days' },
  { value: '30', label: '≤ 30 days' },
  { value: '60', label: '≤ 60 days' },
]
const NONE = { q: '', stage: '', job: '', max_notice_days: '' }

const skillsOf = (text) =>
  (text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export default function Candidates({ user, dataVersion, onChanged, route }) {
  const [filters, setFilters] = useState(() => ({
    q: route.query.get('q') ?? '',
    stage: route.query.get('stage') ?? '',
    job: route.query.get('job') ?? '',
    max_notice_days: route.query.get('max_notice_days') ?? '',
  }))
  const [adding, setAdding] = useState(false)
  const [peek, setPeek] = useState(null)
  const { toast } = useFeedback()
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
    toast(`${created.full_name} was added.`, { title: 'Candidate added' })
    navigate(`candidates/${created.id}`)
  }

  return (
    <>
      <PageHeader
        title="Candidates"
        subtitle="Everyone in the hiring pipeline. Open a profile for the match analysis and full history."
        actions={
          user.role !== 'viewer' && (
            <>
              <a className="button-link" href="#/resumes">
                <Icon name="resume" size={15} /> Upload resume
              </a>
              <button className="primary" onClick={() => setAdding(true)}>
                <Icon name="user-plus" size={15} /> Add candidate
              </button>
            </>
          )
        }
      />

      <div className="stage-filter" role="tablist" aria-label="Filter by stage">
        {[{ value: '', label: 'All stages' }, ...STAGES].map((s) => (
          <button
            key={s.value || 'all'}
            role="tab"
            aria-selected={filters.stage === s.value}
            className={filters.stage === s.value ? 'active' : ''}
            onClick={() => setFilters((f) => ({ ...f, stage: s.value }))}
          >
            {s.value && <span className={`dot-${s.value} sf-dot`} />}
            {s.label}
          </button>
        ))}
      </div>

      <div className="toolbar">
        <div className="search toolbar-search">
          <Icon name="search" size={15} />
          <input placeholder="Search name, email, skill or city" value={filters.q} onChange={set('q')} aria-label="Search candidates" />
        </div>
        <select className="toolbar-select" value={filters.job} onChange={set('job')} aria-label="Job">
          <option value="">All jobs</option>
          {(jobs.data ?? []).map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </select>
        <select className="toolbar-select narrow" value={filters.max_notice_days} onChange={set('max_notice_days')} aria-label="Notice period">
          {NOTICE_FILTERS.map((n) => (
            <option key={n.value} value={n.value}>
              {n.label}
            </option>
          ))}
        </select>
        {filtered && (
          <button className="ghost sm" onClick={() => setFilters(NONE)}>
            <Icon name="x" size={14} /> Clear
          </button>
        )}
        <span className="push muted small result-count">
          {data ? `${data.length} candidate${data.length === 1 ? '' : 's'}` : ''}
          {loading && data && <Icon name="loader" size={13} className="spin" />}
        </span>
      </div>

      <ErrorBanner error={error} onRetry={reload} />

      <div className="table-wrap">
        <table className="candidates-table">
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Job</th>
              <th>Stage</th>
              <th className="num">Exp.</th>
              <th>Notice</th>
              <th className="hide-md">Skills</th>
              <th className="hide-md">Applied</th>
              <th className="shrink">
                <span className="sr-only">Quick view</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((c) => {
              const skills = skillsOf(c.skills)
              const days = daysSince(c.stage_changed_at)
              return (
                <tr
                  key={c.id}
                  onClick={() => navigate(`candidates/${c.id}`)}
                  onKeyDown={(e) => e.key === 'Enter' && navigate(`candidates/${c.id}`)}
                  tabIndex={0}
                  className="clickable"
                >
                  <td>
                    <div className="cell-person">
                      <Avatar name={c.full_name} />
                      <div className="truncate">
                        <strong className="truncate">{c.full_name}</strong>
                        <span className="sub truncate">{[c.location, c.email || c.phone].filter(Boolean).join(' · ') || 'No contact details'}</span>
                      </div>
                    </div>
                  </td>
                  <td className="job-cell">{c.job_title ?? <span className="muted">No job</span>}</td>
                  <td>
                    <StageBadge stage={c.stage} />
                    {days !== null && ['applied', 'screening', 'interview', 'offer'].includes(c.stage) && (
                      <div className={`xsmall ${days >= 14 ? 'warn-text' : 'muted'}`}>{days}d in stage</div>
                    )}
                  </td>
                  <td className="num">{c.experience_years !== null ? `${Number(c.experience_years)}y` : <span className="muted">—</span>}</td>
                  <td className="nowrap">{noticeText(c.notice_period_days)}</td>
                  <td className="hide-md">
                    {skills.length ? (
                      <div className="chips nowrap-chips">
                        {skills.slice(0, 3).map((s) => (
                          <span key={s} className="skill">
                            {s}
                          </span>
                        ))}
                        {skills.length > 3 && <span className="skill more">+{skills.length - 3}</span>}
                      </div>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="hide-md nowrap muted">{formatDate(c.applied_on)}</td>
                  <td className="shrink" onClick={(e) => e.stopPropagation()}>
                    <button className="icon-button sm" onClick={() => setPeek(c.id)} aria-label={`Quick view ${c.full_name}`} title="Quick view">
                      <Icon name="eye" size={15} />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {loading && !data && (
          <div className="table-loading">
            <Loading rows={6} />
          </div>
        )}
        {!loading && data?.length === 0 && (
          <EmptyState
            icon="search"
            title={filtered ? 'No candidates match these filters' : 'No candidates yet'}
            action={filtered && <button onClick={() => setFilters(NONE)}>Clear filters</button>}
          >
            {filtered ? 'Try removing a filter.' : 'Add one, upload a resume, or import a spreadsheet.'}
          </EmptyState>
        )}
      </div>

      {adding && (
        <Drawer title="Add candidate" subtitle="Only the basics are required; everything else can be added later." onClose={() => setAdding(false)}>
          <CandidateForm
            jobs={addableJobs}
            initial={{ job: addableJobs.length === 1 ? addableJobs[0].id : '' }}
            onSubmit={create}
            onCancel={() => setAdding(false)}
            submitLabel="Add candidate"
          />
        </Drawer>
      )}
      {peek && (
        <CandidateDrawer id={peek} user={user} dataVersion={dataVersion} onClose={() => setPeek(null)} onChanged={onChanged} />
      )}
    </>
  )
}
