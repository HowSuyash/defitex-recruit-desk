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

export default function CandidateForm({ initial = {}, jobs, onSubmit, onCancel, submitLabel = 'Save' }) {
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
      <label className="wide">
        Full name
        <input value={values.full_name} onChange={set('full_name')} required />
      </label>
      <label>
        Email
        <input type="email" value={values.email ?? ''} onChange={set('email')} />
      </label>
      <label>
        Phone
        <input value={values.phone} onChange={set('phone')} placeholder="+919876543210" />
      </label>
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
        Source
        <input value={values.source} onChange={set('source')} placeholder="LinkedIn, Referral…" />
      </label>
      <label className="wide">
        Skills
        <input value={values.skills} onChange={set('skills')} placeholder="Comma-separated" />
      </label>
      <label className="wide">
        Education
        <input value={values.education} onChange={set('education')} placeholder="e.g. B.Tech Computer Science" />
      </label>
      <label>
        Applied on
        <input type="date" value={values.applied_on ?? ''} onChange={set('applied_on')} />
      </label>
      <label className="wide">
        Notes
        <textarea rows={4} value={values.notes} onChange={set('notes')} />
      </label>
      <label className="wide">
        Resume text <span className="muted small">(optional; used for matching)</span>
        <textarea rows={5} value={values.resume_text} onChange={set('resume_text')} />
      </label>
      {error && <p className="error wide">{error}</p>}
      <div className="row gap wide">
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
