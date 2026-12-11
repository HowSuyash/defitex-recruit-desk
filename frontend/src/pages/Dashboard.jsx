import { useState } from 'react'
import BarList from '../components/BarList'
import ColumnChart from '../components/ColumnChart'
import Icon from '../components/Icon'
import StageBadge from '../components/StageBadge'
import { Avatar, EmptyState, ErrorBanner, PageHeader, Panel, Skeleton, StatTile } from '../components/ui'
import { STAGES } from '../constants'
import { daysSince, formatDateTime } from '../format'
import { link } from '../router'
import useApi from '../useApi'

const VIA = {
  ui: { label: 'In app', icon: 'edit' },
  assistant: { label: 'Assistant, approved', icon: 'bot' },
  import: { label: 'CSV import', icon: 'upload' },
}
const ACTIVE = ['applied', 'screening', 'interview', 'offer']
const DAY = 86400000
const WEEKS = 8
// Lists in the right column stop here so it lines up with the funnel and performance panels.
const STUCK_SHOWN = 4
const ACTIVITY_SHOWN = 5

function greeting(now) {
  const h = new Date(now).getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

// Monday 00:00 of the week containing `date`.
function weekStart(date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d
}

/* Everything on this page is computed here from live API data; nothing is hardcoded. */
function performance(candidates, activity, now) {
  const since = now - 30 * DAY
  const appliedTs = (c) => (c.applied_on ? new Date(`${c.applied_on}T00:00:00`).getTime() : new Date(c.created_at).getTime())

  const newApplications = candidates.filter((c) => appliedTs(c) >= since).length
  const hires = candidates.filter((c) => c.stage === 'hired' && new Date(c.stage_changed_at).getTime() >= since).length
  const active = candidates.filter((c) => ACTIVE.includes(c.stage))
  const avgDays = active.length
    ? Math.round(active.reduce((n, c) => n + (daysSince(c.stage_changed_at) ?? 0), 0) / active.length)
    : null

  const moves = activity.filter((a) => a.changes?.stage && new Date(a.created_at).getTime() >= since)
  // The feed returns the latest 200 events; if the oldest is inside the window, the window is not complete.
  const truncated = activity.length >= 200 && new Date(activity.at(-1).created_at).getTime() > since

  const thisWeek = weekStart(now)
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const start = new Date(thisWeek)
    start.setDate(start.getDate() - (WEEKS - 1 - i) * 7)
    const end = start.getTime() + 7 * DAY
    const value = candidates.filter((c) => appliedTs(c) >= start.getTime() && appliedTs(c) < end).length
    const label = start.toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
    })
    return {
      key: start.toISOString(),
      label: i === WEEKS - 1 ? 'This wk' : label,
      value,
      tooltip: `Week of ${label}: ${value} application${value === 1 ? '' : 's'}`,
    }
  })

  return {
    newApplications,
    hires,
    avgDays,
    moves: moves.length,
    truncated,
    weeks,
    activeCount: active.length,
  }
}

function OverviewSkeleton() {
  return (
    <>
      <div className="stat-row">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="stat-tile">
            <Skeleton width="50%" />
            <Skeleton height={26} width="30%" className="mt" />
            <Skeleton width="70%" />
          </div>
        ))}
      </div>
      <div className="overview-grid">
        <div className="panel span-7">
          <Skeleton height={180} className="block" />
        </div>
        <div className="panel span-5">
          <Skeleton height={180} className="block" />
        </div>
      </div>
    </>
  )
}

export default function Dashboard({ user, dataVersion }) {
  const { data, error, loading, reload } = useApi('/dashboard/', null, dataVersion)
  const candidates = useApi('/candidates/', null, dataVersion)
  const activity = useApi('/activity/', null, dataVersion)
  const [now] = useState(() => Date.now())
  const name = user.first_name || user.username
  const today = new Date(now).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  const header = (subtitle) => (
    <PageHeader
      eyebrow={today}
      title={`${greeting(now)}, ${name}`}
      subtitle={subtitle}
      actions={
        <>
          <a className="button-link" href="#/pipeline">
            <Icon name="pipeline" size={15} /> Open pipeline
          </a>
          <a className="button-link primary" href="#/assistant">
            <Icon name="assistant" size={15} /> Ask the assistant
          </a>
        </>
      }
    />
  )

  if (error) {
    return (
      <>
        {header()}
        <ErrorBanner error={error} onRetry={reload} />
      </>
    )
  }
  if (loading && !data) {
    return (
      <>
        {header('Loading live numbers from the pipeline…')}
        <OverviewSkeleton />
      </>
    )
  }

  const inProcess = ACTIVE.reduce((n, s) => n + data.by_stage[s], 0)
  const funnelRows = STAGES.map((s) => ({
    key: s.value,
    label: s.label,
    value: data.by_stage[s.value],
    share: Math.round((100 * data.by_stage[s.value]) / Math.max(1, data.total)),
    muted: s.value === 'rejected',
    href: link('candidates', { stage: s.value }),
    tooltip: `${data.by_stage[s.value]} of ${data.total} candidates are at ${s.label.toLowerCase()} now`,
  }))
  const perf = candidates.data && activity.data ? performance(candidates.data, activity.data, now) : null
  const attention = data.jobs_needing_candidates.length + data.stuck.length

  return (
    <>
      {header(
        `${inProcess} candidate${inProcess === 1 ? '' : 's'} in process across ${data.open_jobs} open job${
          data.open_jobs === 1 ? '' : 's'
        }${
          data.pending_approvals
            ? `, and ${data.pending_approvals} assistant proposal${data.pending_approvals === 1 ? '' : 's'} waiting for you.`
            : '.'
        }`,
      )}

      <div className="stat-row">
        <StatTile
          label="Candidates in process"
          value={inProcess}
          hint={`${data.total} in total, ${data.by_stage.hired} hired`}
          icon="candidates"
          tone="accent"
          href="#/candidates"
        />
        <StatTile
          label="Active jobs"
          value={data.open_jobs}
          hint={
            data.jobs_needing_candidates.length ? (
              <>
                <Icon name="alert" size={12} /> {data.jobs_needing_candidates.length} need more candidates
              </>
            ) : (
              'All have enough candidates'
            )
          }
          hintTone={data.jobs_needing_candidates.length ? 'warn' : ''}
          icon="jobs"
          href="#/jobs"
        />
        <StatTile
          label="Pending approvals"
          value={data.pending_approvals}
          hint={data.pending_approvals ? 'Assistant proposals for you' : 'Nothing waiting for you'}
          icon="shield-check"
          tone={data.pending_approvals ? 'warn' : ''}
          href="#/assistant"
        />
        <StatTile
          label="Stuck candidates"
          value={data.stuck.length}
          hint="No stage change in 14+ days"
          icon="hourglass"
          tone={data.stuck.length ? 'danger' : ''}
          href="#/pipeline"
        />
      </div>

      <div className="overview-grid">
        <div className="ov-col span-7">
          <Panel
            title="Hiring funnel"
            icon="pipeline"
            subtitle="Where every candidate is right now. Click a stage to see them."
            actions={<span className="chip outline">{data.total} candidates</span>}
          >
            <BarList rows={funnelRows} ariaLabel="Candidates at each stage now" />
          </Panel>

          <Panel title="Recruitment performance" icon="trend" subtitle="Last 30 days, from candidate records and the audit log">
            {!perf ? (
              candidates.error || activity.error ? (
                <ErrorBanner error={candidates.error || activity.error} />
              ) : (
                <Skeleton height={190} className="block" />
              )
            ) : (
              <>
                <div className="perf-stats">
                  <div>
                    <span className="perf-label">New applications</span>
                    <strong>{perf.newApplications}</strong>
                  </div>
                  <div>
                    <span className="perf-label">Stage moves</span>
                    <strong>{perf.moves}</strong>
                  </div>
                  <div>
                    <span className="perf-label">Hires</span>
                    <strong>{perf.hires}</strong>
                  </div>
                  <div>
                    <span className="perf-label">Avg. days in stage</span>
                    <strong>{perf.avgDays ?? '—'}</strong>
                  </div>
                </div>
                <div className="perf-chart">
                  <div className="perf-chart-head">
                    <span>Applications per week</span>
                    <span className="muted">by applied date, last {WEEKS} weeks</span>
                  </div>
                  <ColumnChart columns={perf.weeks} ariaLabel={perf.weeks.map((w) => w.tooltip).join('. ')} height={120} />
                </div>
                {perf.truncated && (
                  <p className="perf-note">
                    <Icon name="info" size={13} /> Stage moves count only the latest 200 audit events.
                  </p>
                )}
              </>
            )}
          </Panel>
        </div>
        <div className="ov-col span-5">
          <Panel
            title="Needs attention"
            icon="alert"
            flush
            actions={attention > 0 && <span className="chip warn">{attention}</span>}
          >
            {attention === 0 ? (
              <EmptyState icon="check-circle" title="All clear" compact>
                Every open job has enough candidates and nobody is stuck.
              </EmptyState>
            ) : (
              <div className="attention">
                {data.jobs_needing_candidates.length > 0 && (
                  <div className="att-group">
                    <span className="att-heading">Jobs short of candidates</span>
                    {data.jobs_needing_candidates.map((j) => (
                      <a key={`job-${j.job_id}`} className="att-item" href={`#/jobs/${j.job_id}`}>
                        <span className="att-icon warn">
                          <Icon name="jobs" size={14} />
                        </span>
                        <span className="grow">
                          <strong>{j.title}</strong>
                          <span className="att-sub">{j.flags[0]}</span>
                        </span>
                        <span className="att-meta">{j.active} active</span>
                      </a>
                    ))}
                  </div>
                )}
                {data.stuck.length > 0 && (
                  <div className="att-group">
                    <span className="att-heading">Stuck 14+ days</span>
                    {data.stuck.slice(0, STUCK_SHOWN).map((s) => (
                      <a key={`c-${s.candidate_id}`} className="att-item" href={`#/candidates/${s.candidate_id}`}>
                        <Avatar name={s.name} size="sm" />
                        <span className="grow">
                          <strong>{s.name}</strong>
                          <span className="att-sub">{s.job ?? 'No job'}</span>
                        </span>
                        <StageBadge stage={s.stage} />
                        <span className="att-meta danger">{s.days_in_stage}d</span>
                      </a>
                    ))}
                    {data.stuck.length > STUCK_SHOWN && (
                      <a className="att-more" href="#/pipeline">
                        {data.stuck.length - STUCK_SHOWN} more in the pipeline <Icon name="arrow" size={13} />
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel
            title="Recent activity"
            icon="activity"
            flush
            actions={
              <a className="small strong" href="#/activity">
                Audit log
              </a>
            }
          >
            {data.recent_activity.length === 0 ? (
              <EmptyState icon="activity" title="No activity yet" compact />
            ) : (
              <ul className="feed">
                {data.recent_activity.slice(0, ACTIVITY_SHOWN).map((a) => {
                  const via = VIA[a.via] ?? { label: a.via, icon: 'info' }
                  return (
                    <li key={a.id}>
                      <span className={`feed-icon via-${a.via}`}>
                        <Icon name={via.icon} size={13} />
                      </span>
                      <div className="grow">
                        <div className="feed-line">
                          <a href={`#/candidates/${a.candidate}`}>{a.candidate_name}</a>{' '}
                          <span className="text-2">{a.summary}</span>
                        </div>
                        <div className="feed-meta">
                          {a.actor ?? 'system'} · {via.label} · {formatDateTime(a.created_at)}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>
        </div>
        <Panel
          className="span-12"
          title="Open jobs"
          icon="jobs"
          subtitle={`Active means applied to offer. The marker shows our minimum of ${data.min_active} active candidates per job.`}
          flush
          actions={
            <a className="small strong" href="#/jobs">
              All jobs
            </a>
          }
        >
          <div className="table-wrap bare">
            <table className="jobs-health">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Owner</th>
                  <th>Active candidates</th>
                  <th className="num">Interview / offer</th>
                  <th className="num">Hired</th>
                  <th>Health</th>
                </tr>
              </thead>
              <tbody>
                {data.jobs.map((j) => {
                  const max = Math.max(data.min_active * 2, ...data.jobs.map((x) => x.active), 1)
                  const ok = j.flags.length === 0
                  return (
                    <tr key={j.job_id} className="clickable" onClick={() => (window.location.hash = `#/jobs/${j.job_id}`)}>
                      <td>
                        <a href={`#/jobs/${j.job_id}`} className="strong text-link">
                          {j.title}
                        </a>
                      </td>
                      <td>
                        {j.recruiter ? (
                          <span className="row gap-sm">
                            <Avatar name={j.recruiter} size="xs" />
                            <span className="cap">{j.recruiter}</span>
                          </span>
                        ) : (
                          <span className="muted">Unassigned</span>
                        )}
                      </td>
                      <td>
                        <span className="inline-bar" title={`${j.active} active, minimum ${data.min_active}`}>
                          <span className="ib-track">
                            <span className="ib-fill" style={{ width: `${(j.active / max) * 100}%` }} />
                            <span
                              className="ib-min"
                              style={{
                                left: `${(data.min_active / max) * 100}%`,
                              }}
                            />
                          </span>
                          <span className="ib-value">{j.active}</span>
                        </span>
                      </td>
                      <td className="num">{j.interviewing}</td>
                      <td className="num">{j.hired}</td>
                      <td>
                        {ok ? (
                          <span className="chip success">
                            <Icon name="check" size={12} /> On track
                          </span>
                        ) : (
                          <span className="chip warn" title={j.flags.join('; ')}>
                            <Icon name="alert" size={12} /> {j.flags.length} issue{j.flags.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {data.jobs.length === 0 && <EmptyState icon="jobs" title="No open jobs" compact />}
        </Panel>
      </div>
    </>
  )
}
