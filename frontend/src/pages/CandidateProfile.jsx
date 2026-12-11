import { useState } from 'react'
import { api } from '../api'
import CandidateForm from '../components/CandidateForm'
import { useFeedback } from '../components/feedbackContext'
import History from '../components/History'
import Icon from '../components/Icon'
import MatchView from '../components/MatchView'
import StageBadge from '../components/StageBadge'
import StageMenu from '../components/StageMenu'
import StageStepper from '../components/StageStepper'
import { Avatar, Banner, Drawer, EmptyState, ErrorBanner, Loading, PageHeader, Panel, ScoreMeter, Skeleton } from '../components/ui'
import { noticeText } from '../constants'
import { daysSince, formatDate } from '../format'
import { moveCandidate } from '../moves'
import { link } from '../router'
import useApi from '../useApi'

const skillsOf = (text) =>
  (text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export default function CandidateProfile({ id, user, dataVersion, onChanged }) {
  const { data: c, error, loading, reload } = useApi(`/candidates/${id}/`, null, dataVersion)
  const jobs = useApi('/jobs/', null, dataVersion)
  const match = useApi(c?.job ? '/intelligence/match/' : null, { job: c?.job, candidate: id }, dataVersion)
  const suggested = useApi(`/intelligence/candidates/${id}/suggested-jobs/`, null, dataVersion)
  const { toast } = useFeedback()
  const [editing, setEditing] = useState(false)
  const [showResume, setShowResume] = useState(false)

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
        <a className="back-link" href={back.href}>
          <Icon name="back" size={14} /> {back.label}
        </a>
        <div className="panel profile-hero">
          <div className="row gap-lg">
            <Skeleton width={56} height={56} className="round" />
            <div className="grow stack tight">
              <Skeleton width="30%" height={18} />
              <Skeleton width="45%" />
            </div>
          </div>
        </div>
        <div className="panel">
          <Loading rows={5} />
        </div>
      </>
    )
  }

  const days = daysSince(c.stage_changed_at)
  const skills = skillsOf(c.skills)
  const otherSuggestions = (suggested.data?.suggestions ?? []).filter((s) => s.job_id !== c.job)
  const open = ['applied', 'screening', 'interview', 'offer'].includes(c.stage)

  return (
    <>
      <a className="back-link" href={back.href}>
        <Icon name="back" size={14} /> {back.label}
      </a>

      <section className="panel profile-hero">
        <div className="ph-top">
          <Avatar name={c.full_name} size="xl" />
          <div className="ph-main">
            <h1>{c.full_name}</h1>
            <div className="ph-line">
              {c.job ? (
                <a href={`#/jobs/${c.job}`} className="ph-job">
                  <Icon name="jobs" size={14} /> {c.job_title}
                </a>
              ) : (
                <span className="muted">No job</span>
              )}
              <StageBadge stage={c.stage} />
              {days !== null && open && (
                <span className={days >= 14 ? 'warn-text small' : 'muted small'}>
                  <Icon name="clock" size={13} className="inline-icon" /> {days} day{days === 1 ? '' : 's'} in this stage
                </span>
              )}
            </div>
            <div className="ph-contact">
              {c.email && (
                <a href={`mailto:${c.email}`}>
                  <Icon name="mail" size={14} /> {c.email}
                </a>
              )}
              {c.phone && (
                <span>
                  <Icon name="phone" size={14} /> {c.phone}
                </span>
              )}
              {c.location && (
                <span>
                  <Icon name="location" size={14} /> {c.location}
                </span>
              )}
              {!c.email && !c.phone && !c.location && <span className="muted">No contact details recorded</span>}
            </div>
          </div>
          {c.can_edit && (
            <div className="ph-actions">
              <button onClick={() => setEditing(true)}>
                <Icon name="edit" size={14} /> Edit
              </button>
              <StageMenu stage={c.stage} role={user.role} onMove={move} />
            </div>
          )}
        </div>
        <StageStepper stage={c.stage} />
      </section>

      {!c.can_edit && (
        <Banner tone="info" icon="lock">
          {user.role === 'viewer'
            ? 'Your role is read-only. You can see everything but not change it.'
            : 'Read-only for you: this candidate is on a job owned by another recruiter.'}
        </Banner>
      )}

      <div className="profile-grid">
        <div className="stack">
          <Panel
            title={c.job ? `Match for ${c.job_title}` : 'Job match'}
            icon="target"
            subtitle="Explainable score, built only from evidence in the record"
            actions={
              c.job && (
                <a className="button-link sm" href={link('intelligence', { job: c.job, candidate: c.id })}>
                  <Icon name="intelligence" size={14} /> Open in Intelligence
                </a>
              )
            }
          >
            {!c.job && (
              <EmptyState icon="jobs" title="Not attached to a job" compact>
                See the jobs that fit below, then attach one from Edit.
              </EmptyState>
            )}
            {c.job && match.loading && !match.data && <Loading rows={4} />}
            <ErrorBanner error={match.error} />
            {c.job && match.data && <MatchView analysis={match.data} compact />}
          </Panel>

          <Panel
            title="Resume"
            icon="file"
            actions={
              c.resume_text && (
                <button className="ghost sm" onClick={() => setShowResume((v) => !v)}>
                  {showResume ? 'Collapse' : 'Show full text'}
                  <Icon name={showResume ? 'chevron-up' : 'chevron-down'} size={14} />
                </button>
              )
            }
          >
            {c.resume_text ? (
              <pre className={`resume-text ${showResume ? '' : 'clamped'}`}>{c.resume_text}</pre>
            ) : (
              <p className="muted small">
                No resume on record. {c.can_edit && <a href="#/resumes">Upload one</a>} to give matching more evidence.
              </p>
            )}
          </Panel>

          <Panel title="Activity history" icon="history" subtitle="Every change, who made it and how">
            <History activities={c.activities} />
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Details" icon="user">
            <dl className="kv">
              <dt>Experience</dt>
              <dd>{c.experience_years !== null ? `${Number(c.experience_years)} years` : '—'}</dd>
              <dt>Notice</dt>
              <dd>{noticeText(c.notice_period_days)}</dd>
              <dt>Education</dt>
              <dd>{c.education || '—'}</dd>
              <dt>Source</dt>
              <dd>{c.source || '—'}</dd>
              <dt>Applied</dt>
              <dd>{formatDate(c.applied_on)}</dd>
              <dt>Added</dt>
              <dd>{formatDate(c.created_at)}</dd>
            </dl>
          </Panel>

          <Panel title="Skills" icon="award" actions={skills.length > 0 && <span className="chip outline">{skills.length}</span>}>
            {skills.length ? (
              <div className="chips">
                {skills.map((s) => (
                  <span key={s} className="skill">
                    {s}
                  </span>
                ))}
              </div>
            ) : (
              <p className="muted small">No skills recorded.</p>
            )}
          </Panel>

          <Panel title="Notes" icon="edit">
            <p className="notes">{c.notes || <span className="muted">No notes yet.</span>}</p>
          </Panel>

          <Panel title="Other jobs that fit" icon="compare" subtitle="Open jobs ranked by the same explainable score" flush>
            {suggested.loading && !suggested.data && (
              <div className="pad">
                <Loading rows={2} />
              </div>
            )}
            {suggested.data && otherSuggestions.length === 0 && (
              <p className="muted small pad">No other open job has enough overlap to score.</p>
            )}
            <ul className="suggest-list">
              {otherSuggestions.map((s) => (
                <li key={s.job_id}>
                  <a href={link('intelligence', { job: s.job_id, candidate: c.id })} className="grow">
                    <strong>{s.title}</strong>
                    <span className="xsmall muted">{s.explanation}</span>
                  </a>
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
