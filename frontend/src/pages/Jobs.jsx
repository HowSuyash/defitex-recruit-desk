import { useState } from 'react'
import { api } from '../api'
import useApi from '../useApi'

const EMPTY = { title: '', department: '', location: '', recruiter: '' }

export default function Jobs({ user, dataVersion, onChanged }) {
  const { data, error } = useApi('/jobs/', null, dataVersion)
  const users = useApi(user.role === 'admin' ? '/users/' : null, null, dataVersion)
  const [form, setForm] = useState(EMPTY)
  const [formError, setFormError] = useState('')
  const isAdmin = user.role === 'admin'
  const recruiters = (users.data ?? []).filter((u) => u.role === 'recruiter')

  async function create(e) {
    e.preventDefault()
    setFormError('')
    try {
      await api('/jobs/', { method: 'POST', body: { ...form, recruiter: form.recruiter || null } })
      setForm(EMPTY)
      onChanged()
    } catch (err) {
      setFormError(err.message)
    }
  }

  async function update(job, changes) {
    try {
      await api(`/jobs/${job.id}/`, { method: 'PATCH', body: changes })
      onChanged()
    } catch (err) {
      setFormError(err.message)
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Jobs</h1>
          <p className="muted">
            Each job has an owner recruiter. Only the owner (or an admin) can change that job's candidates, in the app
            and through the assistant.
          </p>
        </div>
      </header>

      {(error || formError) && <p className="error banner">{error || formError}</p>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Title</th>
              <th>Department</th>
              <th>Location</th>
              <th>Owner</th>
              <th>Candidates</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((j) => (
              <tr key={j.id}>
                <td>
                  <strong>{j.title}</strong>
                  {j.recruiter === user.id && <span className="tag">yours</span>}
                </td>
                <td>{j.department || '—'}</td>
                <td>{j.location || '—'}</td>
                <td>
                  {isAdmin ? (
                    <select value={j.recruiter ?? ''} onChange={(e) => update(j, { recruiter: e.target.value || null })}>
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
                <td>{j.candidate_count}</td>
                <td>
                  {isAdmin ? (
                    <select value={j.status} onChange={(e) => update(j, { status: e.target.value })}>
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
      </div>

      {isAdmin && (
        <form className="inline-form" onSubmit={create}>
          <h3>New job</h3>
          <input placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <input placeholder="Department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
          <input placeholder="Location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          <select value={form.recruiter} onChange={(e) => setForm({ ...form, recruiter: e.target.value })}>
            <option value="">Owner recruiter…</option>
            {recruiters.map((r) => (
              <option key={r.id} value={r.id}>
                {r.username}
              </option>
            ))}
          </select>
          <button className="primary">Create job</button>
        </form>
      )}
    </>
  )
}
