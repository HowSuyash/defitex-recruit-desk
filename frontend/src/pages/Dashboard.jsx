import BarList from '../components/BarList'
import Icon from '../components/Icon'
import StageBadge from '../components/StageBadge'
import { EmptyState, ErrorBanner, Loading, PageHeader, Panel, StatTile } from '../components/ui'
import { formatDateTime } from '../format'
import { STAGES } from '../constants'
import { link } from '../router'
import useApi from '../useApi'

const VIA = { ui: 'In app', assistant: 'Assistant (approved)', import: 'CSV import' }

export default function Dashboard({ user, dataVersion }) {
  const { data, error, loading, reload } = useApi('/dashboard/', null, dataVersion)

  if (error) return <ErrorBanner error={error} onRetry={reload} />
  if (loading && !data) {
    return (
      <>
        <PageHeader title="Dashboard" />
        <div className="stat-row">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="stat-tile">
              <Loading rows={2} />
            </div>
          ))}
        </div>
      </>
    )
  }

  const open = ['applied', 'screening', 'interview', 'offer'].reduce((n, s) => n + data.by_stage[s], 0)
  const stageRows = STAGES.map((s) => ({
    key: s.value,
    label: s.label,
    value: data.by_stage[s.value],
    href: link('candidates', { stage: s.value }),
    tooltip: `${data.by_stage[s.value]} of ${data.total} candidates (${Math.round(
      (100 * data.by_stage[s.value]) / Math.max(1, data.total),
    )}%)`,
  }))
  const jobRows = data.jobs.map((j) => ({
    key: j.job_id,
    label: j.title,
    value: j.active,
    href: `#/jobs/${j.job_id}`,
    tooltip: `${j.active} active · ${j.interviewing} at interview or offer · owner ${j.recruiter ?? 'unassigned'}`,
  }))

  return (
    <>
      <PageHeader
        title={`Welcome back, ${user.first_name || user.username}`}
        subtitle="Live numbers from the hiring pipeline. Click anything to drill in."
      />

      <div className="stat-row">
        <StatTile label="Candidates in process" value={open} hint={`${data.total} in total`} icon="candidates" href="#/candidates" />
        <StatTile label="Open jobs" value={data.open_jobs} hint={`${data.jobs_needing_candidates.length} need more candidates`} icon="jobs" href="#/jobs" />
        <StatTile
          label="Waiting for your approval"
          value={data.pending_approvals}
          hint="Assistant proposals"
          icon="assistant"
          tone={data.pending_approvals ? 'warn' : ''}
          href="#/assistant"
        />
        <StatTile
          label="Stuck 14+ days"
          value={data.stuck.length}
          hint="No stage change in two weeks"
          icon="clock"
          tone={data.stuck.length ? 'warn' : ''}
          href="#/pipeline"
        />
      </div>

      <div className="grid-2">
        <Panel title="Candidates by stage" subtitle="All candidates, including closed ones">
          <BarList rows={stageRows} ariaLabel="Candidates by stage" />
        </Panel>
        <Panel title="Active candidates per open job" subtitle={`Applied to offer. The line marks ${data.min_active}, our minimum.`}>
          <BarList
            rows={jobRows}
            threshold={data.min_active}
            thresholdLabel={`Minimum of ${data.min_active} active candidates`}
            ariaLabel="Active candidates per open job"
          />
        </Panel>
      </div>

      <div className="grid-2">
        <Panel title="Needs attention" subtitle="Jobs short of candidates, and people waiting too long" flush>
          {data.jobs_needing_candidates.length === 0 && data.stuck.length === 0 ? (
            <EmptyState icon="check" title="All clear">Every job has enough candidates and nobody is stuck.</EmptyState>
          ) : (
            <ul className="attention-list">
              {data.jobs_needing_candidates.map((j) => (
                <li key={`job-${j.job_id}`}>
                  <span className="status-icon warn">
                    <Icon name="alert" size={14} />
                  </span>
                  <div>
                    <a href={`#/jobs/${j.job_id}`}>
                      <strong>{j.title}</strong>
                    </a>
                    <div className="small muted">{j.flags.join(' · ')}</div>
                  </div>
                </li>
              ))}
              {data.stuck.slice(0, 6).map((s) => (
                <li key={`c-${s.candidate_id}`}>
                  <span className="status-icon">
                    <Icon name="clock" size={14} />
                  </span>
                  <div>
                    <a href={`#/candidates/${s.candidate_id}`}>
                      <strong>{s.name}</strong>
                    </a>{' '}
                    <StageBadge stage={s.stage} />
                    <div className="small muted">
                      {s.days_in_stage} days in this stage · {s.job ?? 'No job'}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Recent activity" actions={<a className="small" href="#/activity">Full audit log</a>} flush>
          {data.recent_activity.length === 0 ? (
            <EmptyState title="No activity yet" />
          ) : (
            <ul className="timeline">
              {data.recent_activity.map((a) => (
                <li key={a.id}>
                  <span className={`dot via-${a.via}`} />
                  <div>
                    <a href={`#/candidates/${a.candidate}`}>{a.candidate_name}</a>: {a.summary}
                    <div className="small muted">
                      {a.actor ?? 'system'} · {VIA[a.via] ?? a.via} · {formatDateTime(a.created_at)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  )
}
