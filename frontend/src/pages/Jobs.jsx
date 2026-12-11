import { useState } from 'react'
import { api } from '../api'
import { useFeedback } from '../components/feedbackContext'
import Icon from '../components/Icon'
import { Avatar, Drawer, EmptyState, ErrorBanner, Menu, PageHeader, Segmented, Skeleton } from '../components/ui'
import { link, navigate } from '../router'
import useApi from '../useApi'

const EMPTY = { title: '', department: '', location: '', recruiter: '' }
const VIEW_KEY = 'recruit-desk-jobs-view'

const skillsOf = (text) =>
  (text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export default function Jobs({ user, dataVersion, onChanged }) {
  const { data, error, loading, reload } = useApi('/jobs/', null, dataVersion)
  const users = useApi(user.role === 'admin' ? '/users/' : null, null, dataVersion)
  const { toast } = useFeedback()
  const [form, setForm] = useState(EMPTY)
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('open')
  const [view, setView] = useState(() => localStorage.getItem(VIEW_KEY) ?? 'cards')
  const isAdmin = user.role === 'admin'
  const recruiters = (users.data ?? []).filter((u) => u.role === 'recruiter')

  const changeView = (v) => {
    setView(v)
    localStorage.setItem(VIEW_KEY, v)
  }

  async function create(e) {
    e.preventDefault()
    setFormError('')
    try {
      const job = await api('/jobs/', { method: 'POST', body: { ...form, recruiter: form.recruiter || null } })
      setForm(EMPTY)
      setCreating(false)
      onChanged()
      toast(`${job.title} was created. Add its requirements next.`, { title: 'Job created' })
      navigate(`jobs/${job.id}`, { tab: 'requirements' })
    } catch (err) {
      setFormError(err.message)
    }
  }

  async function update(job, changes, message) {
    try {
      await api(`/jobs/${job.id}/`, { method: 'PATCH', body: changes })
      onChanged()
      toast(message)
    } catch (err) {
      toast(err.message, { tone: 'error', title: 'Could not update the job' })
    }
  }

  const all = data ?? []
  const counts = { open: all.filter((j) => j.status === 'open').length, closed: all.filter((j) => j.status === 'closed').length }
  const q = query.trim().toLowerCase()
  const jobs = all
    .filter((j) => status === 'all' || j.status === status)
    .filter((j) => !q || [j.title, j.department, j.location, j.required_skills, j.recruiter_name].join(' ').toLowerCase().includes(q))

  const adminMenu = (j) => [
    { heading: true, label: 'Owner recruiter' },
    ...[{ id: null, username: 'Unassigned' }, ...recruiters].map((r) => ({
      key: `owner-${r.id}`,
      label: r.username,
      icon: (j.recruiter ?? null) === r.id ? 'check' : 'user',
      disabled: (j.recruiter ?? null) === r.id,
      onClick: () => update(j, { recruiter: r.id }, r.id ? `${j.title} is now owned by ${r.username}.` : `${j.title} has no owner now.`),
    })),
    { separator: true },
    j.status === 'open'
      ? { label: 'Close job', icon: 'lock', onClick: () => update(j, { status: 'closed' }, `${j.title} is closed.`) }
      : { label: 'Reopen job', icon: 'reset', onClick: () => update(j, { status: 'open' }, `${j.title} is open again.`) },
  ]

  return (
    <>
      <PageHeader
        title="Jobs"
        subtitle="Every job has an owner recruiter. Only the owner or an admin can change that job's candidates, in the app and through the assistant."
        actions={
          isAdmin && (
            <button className="primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={15} /> New job
            </button>
          )
        }
      />

      <div className="toolbar">
        <div className="search toolbar-search">
          <Icon name="search" size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, skill, team or owner" aria-label="Search jobs" />
        </div>
        <Segmented
          label="Job status"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'open', label: `Open ${counts.open}` },
            { value: 'closed', label: `Closed ${counts.closed}` },
            { value: 'all', label: 'All' },
          ]}
        />
        <div className="push">
          <Segmented
            label="Layout"
            value={view}
            onChange={changeView}
            options={[
              { value: 'cards', icon: 'grid', label: '', title: 'Cards' },
              { value: 'table', icon: 'list', label: '', title: 'Table' },
            ]}
          />
        </div>
      </div>

      <ErrorBanner error={error} onRetry={reload} />

      {loading && !data ? (
        <div className="job-grid">
          {[0, 1, 2].map((i) => (
            <div key={i} className="job-card">
              <Skeleton width="60%" height={16} />
              <Skeleton width="40%" />
              <Skeleton height={44} className="block" />
            </div>
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="jobs"
            title={all.length === 0 ? 'No jobs yet' : 'No jobs match'}
            action={
              all.length === 0 && isAdmin ? (
                <button className="primary" onClick={() => setCreating(true)}>
                  <Icon name="plus" size={15} /> Create the first job
                </button>
              ) : (
                q && (
                  <button onClick={() => setQuery('')}>
                    Clear search
                  </button>
                )
              )
            }
          >
            {all.length === 0 ? (isAdmin ? 'Create a job, then add its requirements so candidates can be matched.' : 'An admin creates jobs.') : 'Try another search or status.'}
          </EmptyState>
        </div>
      ) : view === 'cards' ? (
        <div className="job-grid">
          {jobs.map((j) => {
            const required = skillsOf(j.required_skills)
            return (
              <article key={j.id} className={`job-card ${j.status}`}>
                <div className="jc-head">
                  <div className="jc-title">
                    <a href={`#/jobs/${j.id}`} className="jc-name">
                      {j.title}
                    </a>
                    <span className="jc-sub">
                      {[j.department, j.location].filter(Boolean).join(' · ') || 'No team or location set'}
                    </span>
                  </div>
                  {isAdmin && (
                    <Menu
                      align="right"
                      label={`Manage ${j.title}`}
                      items={adminMenu(j)}
                      trigger={({ toggle, props }) => (
                        <button className="icon-button sm" onClick={toggle} {...props}>
                          <Icon name="more" size={16} />
                        </button>
                      )}
                    />
                  )}
                </div>

                <p className="jc-desc">{j.description || <span className="muted">No description yet.</span>}</p>

                <div className="jc-skills">
                  {required.length ? (
                    <>
                      {required.slice(0, 5).map((s) => (
                        <span key={s} className="skill">
                          {s}
                        </span>
                      ))}
                      {required.length > 5 && <span className="skill more">+{required.length - 5}</span>}
                    </>
                  ) : (
                    <span className="chip warn">
                      <Icon name="alert" size={12} /> No requirements: can't be matched yet
                    </span>
                  )}
                </div>

                <div className="jc-facts">
                  <span>
                    <Icon name="candidates" size={14} />
                    <strong>{j.candidate_count}</strong> applicant{j.candidate_count === 1 ? '' : 's'}
                  </span>
                  <span>
                    <Icon name="trend" size={14} />
                    {j.min_experience_years ? `${Number(j.min_experience_years)}+ yrs` : 'Any experience'}
                  </span>
                  <span className={`status ${j.status}`}>{j.status === 'open' ? 'Hiring' : 'Closed'}</span>
                </div>

                <div className="jc-foot">
                  <span className="row gap-sm jc-owner">
                    {j.recruiter_name ? (
                      <>
                        <Avatar name={j.recruiter_name} size="xs" />
                        <span className="cap">{j.recruiter_name}</span>
                        {j.recruiter === user.id && <span className="chip accent">You</span>}
                      </>
                    ) : (
                      <span className="muted">Unassigned</span>
                    )}
                  </span>
                  <a className="button-link sm" href={link(`jobs/${j.id}`, { tab: 'ranking' })}>
                    <Icon name="target" size={14} /> Match candidates
                  </a>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Job</th>
                <th>Required skills</th>
                <th>Owner</th>
                <th className="num">Applicants</th>
                <th>Status</th>
                <th className="shrink">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr
                  key={j.id}
                  className="clickable"
                  tabIndex={0}
                  onClick={() => navigate(`jobs/${j.id}`)}
                  onKeyDown={(e) => e.key === 'Enter' && navigate(`jobs/${j.id}`)}
                >
                  <td>
                    <strong>{j.title}</strong>
                    <div className="muted small">{[j.department, j.location].filter(Boolean).join(' · ') || '—'}</div>
                  </td>
                  <td className="skills-cell">
                    {j.required_skills || <span className="chip warn">Not set</span>}
                    {j.min_experience_years && <div className="muted small">{Number(j.min_experience_years)}+ years</div>}
                  </td>
                  <td>
                    {j.recruiter_name ? (
                      <span className="row gap-sm">
                        <Avatar name={j.recruiter_name} size="xs" />
                        <span className="cap">{j.recruiter_name}</span>
                      </span>
                    ) : (
                      <span className="muted">Unassigned</span>
                    )}
                  </td>
                  <td className="num strong">{j.candidate_count}</td>
                  <td>
                    <span className={`status ${j.status}`}>{j.status === 'open' ? 'Hiring' : 'Closed'}</span>
                  </td>
                  <td className="shrink" onClick={(e) => e.stopPropagation()}>
                    <div className="row gap-xs">
                      <a className="button-link sm" href={link(`jobs/${j.id}`, { tab: 'ranking' })}>
                        Match
                      </a>
                      {isAdmin && (
                        <Menu
                          align="right"
                          label={`Manage ${j.title}`}
                          items={adminMenu(j)}
                          trigger={({ toggle, props }) => (
                            <button className="icon-button sm" onClick={toggle} {...props}>
                              <Icon name="more" size={16} />
                            </button>
                          )}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {creating && (
        <Drawer
          title="New job"
          subtitle="Add the description and requirements on the job's page next."
          onClose={() => setCreating(false)}
          footer={
            <>
              <button type="button" onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button className="primary" type="submit" form="new-job">
                Create job
              </button>
            </>
          }
        >
          <form id="new-job" className="form-grid" onSubmit={create}>
            <label className="wide">
              Title
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required autoFocus placeholder="e.g. Backend Engineer" />
            </label>
            <label>
              Department
              <input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} placeholder="Engineering" />
            </label>
            <label>
              Location
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Bengaluru" />
            </label>
            <label className="wide">
              Owner recruiter
              <select value={form.recruiter} onChange={(e) => setForm({ ...form, recruiter: e.target.value })}>
                <option value="">Unassigned</option>
                {recruiters.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.username}
                  </option>
                ))}
              </select>
              <span className="hint">The owner can edit this job's requirements and move its candidates.</span>
            </label>
            {formError && <p className="error wide small">{formError}</p>}
          </form>
        </Drawer>
      )}
    </>
  )
}
