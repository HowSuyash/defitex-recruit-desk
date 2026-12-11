import { useState } from 'react'
import { api } from '../api'
import { noticeText } from '../constants'
import { formatDate } from '../format'
import { moveCandidate } from '../moves'
import useApi from '../useApi'
import CandidateForm from './CandidateForm'
import { useFeedback } from './feedbackContext'
import History from './History'
import Icon from './Icon'
import StageMenu from './StageMenu'
import StageStepper from './StageStepper'
import { Avatar, Banner, Drawer, ErrorBanner, Loading } from './ui'

const skillsOf = (text) =>
  (text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

/* Quick look at a candidate without leaving the page (pipeline, assistant, intelligence). */
export default function CandidateDrawer({ id, user, dataVersion, onClose, onChanged }) {
  const { data: c, error, reload } = useApi(`/candidates/${id}/`, null, dataVersion)
  const jobs = useApi('/jobs/', null, dataVersion)
  const { toast } = useFeedback()
  const [editing, setEditing] = useState(false)

  async function move(stage) {
    if (await moveCandidate({ id, name: c.full_name, stage }, toast)) {
      reload()
      onChanged()
    }
  }

  async function save(values) {
    await api(`/candidates/${id}/`, { method: 'PATCH', body: values })
    setEditing(false)
    toast(`${values.full_name}'s details were saved.`, { title: 'Saved' })
    reload()
    onChanged()
  }

  if (!c) {
    return (
      <Drawer title="Candidate" onClose={onClose}>
        <ErrorBanner error={error} />
        {!error && <Loading rows={6} />}
      </Drawer>
    )
  }

  if (editing) {
    return (
      <Drawer title={`Edit ${c.full_name}`} onClose={() => setEditing(false)}>
        <CandidateForm initial={c} jobs={jobs.data ?? []} onSubmit={save} onCancel={() => setEditing(false)} />
      </Drawer>
    )
  }

  const skills = skillsOf(c.skills)
  return (
    <Drawer
      title={
        <span className="row gap">
          <Avatar name={c.full_name} />
          <span className="stack tight" style={{ gap: 0 }}>
            <span>{c.full_name}</span>
            <span className="small muted" style={{ fontWeight: 400 }}>
              {c.job_title ?? 'No job'}
            </span>
          </span>
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <a className="button-link" href={`#/candidates/${c.id}`} onClick={onClose}>
            <Icon name="external" size={14} /> Full profile
          </a>
          {c.can_edit && (
            <>
              <button onClick={() => setEditing(true)}>
                <Icon name="edit" size={14} /> Edit
              </button>
              <StageMenu stage={c.stage} role={user.role} onMove={move} />
            </>
          )}
        </>
      }
    >
      <div className="stack loose">
        <StageStepper stage={c.stage} />
        {!c.can_edit && (
          <Banner tone="info" icon="lock">
            {user.role === 'viewer'
              ? 'Your role is read-only.'
              : 'Read-only for you: this candidate is on a job owned by another recruiter.'}
          </Banner>
        )}

        <dl className="kv">
          <dt>Email</dt>
          <dd>{c.email || '—'}</dd>
          <dt>Phone</dt>
          <dd>{c.phone || '—'}</dd>
          <dt>Experience</dt>
          <dd>{c.experience_years !== null ? `${Number(c.experience_years)} years` : '—'}</dd>
          <dt>Notice</dt>
          <dd>{noticeText(c.notice_period_days)}</dd>
          <dt>Location</dt>
          <dd>{c.location || '—'}</dd>
          <dt>Education</dt>
          <dd>{c.education || '—'}</dd>
          <dt>Source</dt>
          <dd>{c.source || '—'}</dd>
          <dt>Applied</dt>
          <dd>{formatDate(c.applied_on)}</dd>
        </dl>

        <div>
          <h3 className="sub-heading">Skills</h3>
          {skills.length ? (
            <div className="chips">
              {skills.map((s) => (
                <span key={s} className="skill">
                  {s}
                </span>
              ))}
            </div>
          ) : (
            <p className="muted small">None recorded.</p>
          )}
        </div>

        <div>
          <h3 className="sub-heading">Notes</h3>
          <p className="notes">{c.notes || <span className="muted">No notes yet.</span>}</p>
        </div>

        <div>
          <h3 className="sub-heading">History</h3>
          <History activities={c.activities} />
        </div>
      </div>
    </Drawer>
  )
}
