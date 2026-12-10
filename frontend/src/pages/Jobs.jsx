import { useState } from 'react'
import { api } from '../api'
import { Drawer, EmptyState, ErrorBanner, Loading, PageHeader } from '../components/ui'
import { navigate } from '../router'
import useApi from '../useApi'

const EMPTY = { title: '', department: '', location: '', recruiter: '' }

export default function Jobs({ user, dataVersion, onChanged }) {
  const { data, error, loading, reload } = useApi('/jobs/', null, dataVersion)
  const users = useApi(user.role === 'admin' ? '/users/' : null, null, dataVersion)
  const [form, setForm] = useState(EMPTY)
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState('')
  const isAdmin = user.role === 'admin'
  const recruiters = (users.data ?? []).filter((u) => u.role === 'recruiter')

  async function create(e) {
    e.preventDefault()
    setFormError('')
    try {
      const job = await api('/jobs/', { method: 'POST', body: { ...form, recruiter: form.recruiter || null } })
      setForm(EMPTY)
      setCreating(false)
      onChanged()
      navigate(`jobs/${job.id}`)
    } catch (err) {
      setFormError(err.message)
    }
  }

  async function update(job, changes) {
    setFormError('')
    try {
      await api(`/jobs/${job.id}/`, { method: 'PATCH', body: changes })
      onChanged()
    } catch (err) {
      setFormError(err.message)
    }
  }

  const stop = (e) => e.stopPropagation()

  return (
    <>
      <PageHeader
        title="Jobs"
        subtitle="Each job has an owner recruiter. Only the owner (or an admin) can change that job's candidates, in the app and through the assistant."
        actions={
          isAdmin && (
            <button className="primary" onClick={() => setCreating(true)}>
              New job
            </button>
          )
        }
      />

      <ErrorBanner error={error || (!creating && formError)} onRetry={error ? reload : undefined} />

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Title</th>
              <th>Requirements</th>
              <th>Owner</th>
              <th className="num">Candidates</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((j) => (
              <tr
                key={j.id}
                className="clickable"
                tabIndex={0}
                onClick={() => navigate(`jobs/${j.id}`)}
                onKeyDown={(e) => e.key === 'Enter' && navigate(`jobs/${j.id}`)}
              >
                <td>
                  <strong>{j.title}</strong>
                  {j.recruiter === user.id && <span className="tag">yours</span>}
                  <div className="muted small">{[j.department, j.location].filter(Boolean).join(' · ') || '—'}</div>
                </td>
                <td className="skills">
                  {j.required_skills || <span className="muted">Not set: candidates can't be matched yet</span>}
                  {j.min_experience_years && <div className="muted small">{Number(j.min_experience_years)}+ years</div>}
                </td>
                <td onClick={stop}>
                  {isAdmin ? (
                    <select
                      value={j.recruiter ?? ''}
                      aria-label={`Owner of ${j.title}`}
                      onChange={(e) => update(j, { recruiter: e.target.value || null })}
                    >
                      <option value="">Unassigned</option>
                      {recruiters.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.username}
                        </option>
                      ))}
                    </select>
                  ) : (
                    j.recruiter_name ?? 'Unassigned'
                  )}
                </td>
                <td className="num">{j.candidate_count}</td>
                <td onClick={stop}>
                  {isAdmin ? (
                    <select value={j.status} aria-label={`Status of ${j.title}`} onChange={(e) => update(j, { status: e.target.value })}>
                      <option value="open">Open</option>
                      <option value="closed">Closed</option>
                    </select>
                  ) : (
                    <span className={`tag ${j.status}`}>{j.status}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && !data && <Loading rows={4} />}
        {data?.length === 0 && <EmptyState icon="jobs" title="No jobs yet">{isAdmin ? 'Create the first one.' : 'An admin creates jobs.'}</EmptyState>}
      </div>

      {creating && (
        <Drawer title="New job" onClose={() => setCreating(false)}>
          <form className="form-grid" onSubmit={create}>
            <label className="wide">
              Title
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required autoFocus />
            </label>
            <label>
              Department
              <input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
            </label>
            <label>
              Location
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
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
            </label>
            {formError && <p className="error wide">{formError}</p>}
            <p className="muted small wide">Add the description and requirements on the job's page next.</p>
            <div className="row gap wide">
              <button className="primary">Create job</button>
              <button type="button" onClick={() => setCreating(false)}>
                Cancel
              </button>
            </div>
          </form>
        </Drawer>
      )}
    </>
  )
}
