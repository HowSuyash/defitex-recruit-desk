import { useState } from 'react'
import { api } from '../api'
import CandidateForm from '../components/CandidateForm'
import Icon from '../components/Icon'
import MatchView from '../components/MatchView'
import StageBadge from '../components/StageBadge'
import { Drawer, EmptyState, ErrorBanner, Loading, PageHeader, Panel, ScoreMeter } from '../components/ui'
import { allowedMoves, noticeText, stageLabel } from '../constants'
import { daysSince, formatDate, formatDateTime, initials } from '../format'
import useApi from '../useApi'

const VIA_LABEL = { ui: 'in the app', assistant: 'via assistant, approved', import: 'CSV import' }

export default function CandidateProfile({ id, user, dataVersion, onChanged }) {
  const { data: c, error, loading, reload } = useApi(`/candidates/${id}/`, null, dataVersion)
  const jobs = useApi('/jobs/', null, dataVersion)
  const match = useApi(c?.job ? '/intelligence/match/' : null, { job: c?.job, candidate: id }, dataVersion)
  const suggested = useApi(`/intelligence/candidates/${id}/suggested-jobs/`, null, dataVersion)
  const [editing, setEditing] = useState(false)
  const [actionError, setActionError] = useState('')
  const [showResume, setShowResume] = useState(false)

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

  const back = { href: '#/candidates', label: 'Candidates' }
  if (error) {
    return (
      <>
        <PageHeader title="Candidate" back={back} />
        <ErrorBanner error={error} onRetry={reload} />
      </>
    )
  }
  if (loading && !c) {
    return (
      <>
        <PageHeader title="Loading candidate…" back={back} />
        <Panel>
          <Loading rows={5} />
        </Panel>
      </>
    )
  }

  const days = daysSince(c.stage_changed_at)
  const moves = c.can_edit ? allowedMoves(c.stage, user.role) : []
  const otherSuggestions = (suggested.data?.suggestions ?? []).filter((s) => s.job_id !== c.job)

  return (
    <>
      <PageHeader
        back={back}
        title={
          <span className="person big">
            <span className="avatar lg">{initials(c.full_name)}</span>
            <span>
              {c.full_name}
              <span className="subtitle-line">
                {c.job ? <a href={`#/jobs/${c.job}`}>{c.job_title}</a> : 'No job'} · <StageBadge stage={c.stage} />
                {days !== null && <span className="muted small"> · {days} days in this stage</span>}
              </span>
            </span>
          </span>
        }
        actions={
          c.can_edit && (
            <>
              {moves.length > 0 && (
                <select value="" onChange={(e) => e.target.value && move(e.target.value)} aria-label="Move to stage">
                  <option value="">Move to stage…</option>
                  {moves.map((s) => (
                    <option key={s} value={s}>
                      {stageLabel(s)}
                    </option>
                  ))}
                </select>
              )}
              <button onClick={() => setEditing(true)}>Edit details</button>
            </>
          )
        }
      />
      {!c.can_edit && (
        <p className="note">
          <Icon name="info" size={14} />{' '}
          {user.role === 'viewer'
            ? 'Your role is read-only.'
            : 'Read-only for you: this candidate is on a job owned by another recruiter.'}
        </p>
      )}
      <ErrorBanner error={actionError} />

      <div className="profile-grid">
        <div className="stack">
          <Panel title="Profile">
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
              <dt>Source</dt>
              <dd>{c.source || '—'}</dd>
              <dt>Applied on</dt>
              <dd>{formatDate(c.applied_on)}</dd>
              <dt>Skills</dt>
              <dd className="chips">
                {c.skills
                  ? c.skills.split(',').map((s) => (
                      <span key={s} className="chip">
                        {s.trim()}
                      </span>
                    ))
                  : '—'}
              </dd>
            </dl>
          </Panel>

          <Panel title="Notes">
            <p className="notes">{c.notes || <span className="muted">No notes yet.</span>}</p>
          </Panel>

          <Panel
            title="Resume"
            actions={
              c.resume_text && (
                <button className="link small" onClick={() => setShowResume((v) => !v)}>
                  {showResume ? 'Hide' : 'Show full text'}
                </button>
              )
            }
          >
            {c.resume_text ? (
              <pre className={`resume-text ${showResume ? '' : 'clamped'}`}>{c.resume_text}</pre>
            ) : (
              <p className="muted small">
                No resume on record. {c.can_edit && <a href="#/resumes">Upload one</a>} to improve matching.
              </p>
            )}
          </Panel>

          <Panel title="History" subtitle="Every change, who made it and how" flush>
            <ul className="timeline">
              {c.activities.map((a) => (
                <li key={a.id}>
                  <span className={`dot via-${a.via}`} />
                  <div>
                    {a.summary}
                    <div className="small muted">
                      {a.actor ?? 'system'} · {VIA_LABEL[a.via] ?? a.via} · {formatDateTime(a.created_at)}
                    </div>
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
                  </div>
                </li>
              ))}
              {c.activities.length === 0 && <li className="muted">No changes yet.</li>}
            </ul>
          </Panel>
        </div>

        <div className="stack">
          <Panel
            title={c.job ? `Match for ${c.job_title}` : 'Job match'}
            actions={
              c.job && (
                <a className="small" href={`#/intelligence?job=${c.job}&candidate=${c.id}`}>
                  Open in Intelligence
                </a>
              )
            }
          >
            {!c.job && <EmptyState title="Not attached to a job">Pick a job from the suggestions below.</EmptyState>}
            {c.job && match.loading && !match.data && <Loading rows={4} />}
            <ErrorBanner error={match.error} />
            {c.job && match.data && <MatchView analysis={match.data} compact />}
          </Panel>

          <Panel title="Other jobs that fit" subtitle="Open jobs ranked by the same explainable score">
            {suggested.loading && !suggested.data && <Loading rows={2} />}
            {suggested.data && otherSuggestions.length === 0 && (
              <p className="muted small">No other open job has enough overlap to score.</p>
            )}
            <ul className="suggest-list">
              {otherSuggestions.map((s) => (
                <li key={s.job_id}>
                  <div>
                    <a href={`#/intelligence?job=${s.job_id}&candidate=${c.id}`}>
                      <strong>{s.title}</strong>
                    </a>
                    <div className="small muted">{s.explanation}</div>
                  </div>
                  <ScoreMeter score={s.score} coverage={s.coverage} size="sm" />
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      {editing && (
        <Drawer title={`Edit ${c.full_name}`} onClose={() => setEditing(false)}>
          <CandidateForm initial={c} jobs={jobs.data ?? []} onSubmit={save} onCancel={() => setEditing(false)} />
        </Drawer>
      )}
    </>
  )
}
