import { useEffect, useState } from 'react'
import { api } from '../api'
import { allowedMoves, noticeText, stageLabel } from '../constants'
import useApi from '../useApi'
import CandidateForm from './CandidateForm'
import StageBadge from './StageBadge'

const VIA_LABEL = { ui: 'in the app', assistant: 'via assistant, approved', import: 'CSV import' }

export default function CandidateDrawer({ id, user, dataVersion, onClose, onChanged }) {
  const { data: c, error, reload } = useApi(`/candidates/${id}/`, null, dataVersion)
  const jobs = useApi('/jobs/', null, dataVersion)
  const [editing, setEditing] = useState(false)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function move(stage) {
    setActionError('')
    try {
      await api(`/candidates/${id}/move/`, { method: 'POST', body: { stage } })
      reload()
      onChanged()
    } catch (err) {
      setActionError(err.message)
    }
  }

  async function save(values) {
    await api(`/candidates/${id}/`, { method: 'PATCH', body: values })
    setEditing(false)
    reload()
    onChanged()
  }

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        {error && <p className="error">{error}</p>}
        {!c ? (
          <p className="muted">Loading…</p>
        ) : editing ? (
          <>
            <h2>Edit {c.full_name}</h2>
            <CandidateForm initial={c} jobs={jobs.data ?? []} onSubmit={save} onCancel={() => setEditing(false)} />
          </>
        ) : (
          <>
            <h2>{c.full_name}</h2>
            <p className="muted">
              {c.job_title ?? 'No job'} · <StageBadge stage={c.stage} /> ·{' '}
              <a href={`#/candidates/${c.id}`} onClick={onClose}>
                Open full profile
              </a>
            </p>

            {c.can_edit ? (
              <div className="row gap">
                <select value="" onChange={(e) => e.target.value && move(e.target.value)}>
                  <option value="">Move to stage…</option>
                  {allowedMoves(c.stage, user.role).map((s) => (
                    <option key={s} value={s}>
                      {stageLabel(s)}
                    </option>
                  ))}
                </select>
                <button onClick={() => setEditing(true)}>Edit details</button>
              </div>
            ) : (
              <p className="note">
                {user.role === 'viewer'
                  ? 'Your role is read-only.'
                  : 'Read-only for you: this candidate is on a job owned by another recruiter.'}
              </p>
            )}
            {actionError && <p className="error">{actionError}</p>}

            <dl className="facts">
              <dt>Email</dt>
              <dd>{c.email || '—'}</dd>
              <dt>Phone</dt>
              <dd>{c.phone || '—'}</dd>
              <dt>Notice</dt>
              <dd>{noticeText(c.notice_period_days)}</dd>
              <dt>Experience</dt>
              <dd>{c.experience_years !== null ? `${Number(c.experience_years)} years` : '—'}</dd>
              <dt>Education</dt>
              <dd>{c.education || '—'}</dd>
              <dt>Location</dt>
              <dd>{c.location || '—'}</dd>
              <dt>Skills</dt>
              <dd>{c.skills || '—'}</dd>
              <dt>Source</dt>
              <dd>{c.source || '—'}</dd>
              <dt>Applied on</dt>
              <dd>{c.applied_on || '—'}</dd>
            </dl>

            <h3>Notes</h3>
            <p className="notes">{c.notes || <span className="muted">No notes yet.</span>}</p>

            <h3>Activity</h3>
            <ul className="activity">
              {c.activities.map((a) => (
                <li key={a.id}>
                  <span>{a.summary}</span>
                  <span className="muted small">
                    {a.actor ?? 'system'} · {VIA_LABEL[a.via] ?? a.via} · {new Date(a.created_at).toLocaleString()}
                  </span>
                  {a.via === 'import' && a.changes?.fixes?.length > 0 && (
                    <details>
                      <summary className="small">What the import cleaned ({a.changes.fixes.length})</summary>
                      <ul className="small">
                        {a.changes.fixes.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
              {c.activities.length === 0 && <li className="muted">No changes yet.</li>}
            </ul>
          </>
        )}
      </aside>
    </div>
  )
}
