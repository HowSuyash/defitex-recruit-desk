import { useState } from 'react'

const FIELDS = ['full_name', 'email', 'phone', 'job', 'experience_years', 'notice_period_days',
  'location', 'skills', 'education', 'source', 'applied_on', 'notes', 'resume_text']

// Empty inputs become null so optional numbers and dates clear properly.
function toPayload(values) {
  const out = {}
  for (const f of FIELDS) {
    const v = values[f]
    out[f] = v === '' || v === undefined ? null : v
  }
  out.full_name = values.full_name?.trim() ?? ''
  out.notes = values.notes ?? ''
  for (const f of ['location', 'skills', 'source', 'phone', 'education', 'resume_text']) out[f] = values[f] ?? ''
  return out
}

export default function CandidateForm({ initial = {}, jobs, onSubmit, onCancel, submitLabel = 'Save changes' }) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(FIELDS.map((f) => [f, initial[f] ?? ''])),
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (field) => (e) => setValues((v) => ({ ...v, [field]: e.target.value }))

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onSubmit(toPayload(values))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="form-grid" onSubmit={submit}>
      <div className="form-section">Contact</div>
      <label className="wide">
        Full name
        <input value={values.full_name} onChange={set('full_name')} required autoFocus />
      </label>
      <label>
        Email
        <input type="email" value={values.email ?? ''} onChange={set('email')} placeholder="name@example.com" />
      </label>
      <label>
        Phone
        <input value={values.phone} onChange={set('phone')} placeholder="+919876543210" />
      </label>

      <div className="form-section">Application</div>
      <label className="wide">
        Job
        <select value={values.job ?? ''} onChange={set('job')}>
          <option value="">No job</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        Source
        <input value={values.source} onChange={set('source')} placeholder="LinkedIn, Referral…" />
      </label>
      <label>
        Applied on
        <input type="date" value={values.applied_on ?? ''} onChange={set('applied_on')} />
      </label>

      <div className="form-section">Background</div>
      <label>
        Experience (years)
        <input type="number" step="0.5" min="0" value={values.experience_years ?? ''} onChange={set('experience_years')} />
      </label>
      <label>
        Notice period (days)
        <input type="number" min="0" value={values.notice_period_days ?? ''} onChange={set('notice_period_days')} />
      </label>
      <label>
        Location
        <input value={values.location} onChange={set('location')} />
      </label>
      <label>
        Education
        <input value={values.education} onChange={set('education')} placeholder="B.Tech Computer Science" />
      </label>
      <label className="wide">
        Skills
        <input value={values.skills} onChange={set('skills')} placeholder="Python, Django, SQL" />
        <span className="hint">Comma-separated. Matching reads these and the resume text.</span>
      </label>

      <div className="form-section">Notes and resume</div>
      <label className="wide">
        Notes
        <textarea rows={3} value={values.notes} onChange={set('notes')} />
      </label>
      <label className="wide">
        Resume text
        <textarea rows={5} value={values.resume_text} onChange={set('resume_text')} />
        <span className="hint">Optional. Used as evidence when matching.</span>
      </label>
      {error && <p className="error wide small">{error}</p>}
      <div className="form-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}
