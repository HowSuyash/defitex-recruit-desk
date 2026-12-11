import { useState } from 'react'
import CompareView from '../components/CompareView'
import Icon from '../components/Icon'
import MatchView from '../components/MatchView'
import StageBadge from '../components/StageBadge'
import { Avatar, Drawer, EmptyState, ErrorBanner, Loading, PageHeader, Panel, ScoreRing, Segmented, Skeleton } from '../components/ui'
import { MAX_COMPARE, noticeText } from '../constants'
import useApi from '../useApi'

const skillsOf = (text) =>
  (text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

function ExperienceBar({ years, required }) {
  if (years === null || years === undefined) return <span className="xsmall muted">Experience not recorded</span>
  const max = Math.max(years, required || 0, 1) * 1.15
  const meets = !required || years >= required
  return (
    <span className="exp-bar" title={required ? `${years} years; the job asks for ${required}+` : `${years} years`}>
      <span className="exp-track">
        <span className="exp-fill" style={{ width: `${(years / max) * 100}%` }} />
        {required ? <span className="exp-req" style={{ left: `${(required / max) * 100}%` }} /> : null}
      </span>
      <span className={`exp-text ${meets ? '' : 'warn-text'}`}>
        {years}y{required ? <span className="muted"> / {required}+</span> : null}
      </span>
    </span>
  )
}

function CandidateCard({ row, job, active, selected, selectable, onOpen, onToggle, otherJob }) {
  const required = skillsOf(job.required_skills).length
  return (
    <article
      className={`icard ${active ? 'active' : ''} ${selected ? 'selected' : ''}`}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onOpen()}
      tabIndex={0}
      aria-label={`${row.name}, rank ${row.rank}, ${row.score === null ? 'not scored' : `${row.score}% match`}`}
    >
      <div className="ic-rank">
        <span className={`rank-num ${row.rank <= 3 ? 'top' : ''}`}>{row.rank}</span>
      </div>
      <div className="ic-main">
        <div className="ic-head">
          <Avatar name={row.name} size="sm" />
          <div className="ic-name">
            <strong>{row.name}</strong>
            <span className="row gap-xs">
              <StageBadge stage={row.stage} />
              {otherJob && <span className="xsmall muted truncate">applied to {row.job ?? 'no job'}</span>}
            </span>
          </div>
        </div>
        <div className="ic-skills">
          {row.matched_skills.slice(0, 5).map((s) => (
            <span key={s} className="skill have">
              <Icon name="check" size={11} /> {s}
            </span>
          ))}
          {row.missing_skills.slice(0, 3).map((s) => (
            <span key={s} className="skill miss" title="Not found in the profile">
              {s}
            </span>
          ))}
          {row.matched_skills.length + row.missing_skills.length > 8 && (
            <span className="skill more">+{row.matched_skills.length + row.missing_skills.length - 8}</span>
          )}
        </div>
        <div className="ic-facts">
          <ExperienceBar years={row.experience_years} required={job.min_experience_years ? Number(job.min_experience_years) : null} />
          {required > 0 && (
            <span className="xsmall muted">
              {row.required_matched ?? 0}/{required} required skills
            </span>
          )}
          <span className="xsmall muted">{noticeText(row.notice_period_days)}</span>
        </div>
      </div>
      <div className="ic-score">
        <ScoreRing score={row.score} coverage={row.coverage} />
        {row.score !== null && row.coverage < 100 && <span className="xsmall muted">{row.coverage}% measured</span>}
        <label className="ic-check" onClick={(e) => e.stopPropagation()} title={selectable ? 'Add to comparison' : `Compare up to ${MAX_COMPARE}`}>
          <input type="checkbox" checked={selected} disabled={!selectable} onChange={onToggle} aria-label={`Compare ${row.name}`} />
          <span>Compare</span>
        </label>
      </div>
    </article>
  )
}

function Ranking({ job, pool, dataVersion, active, selected, onOpen, onToggle }) {
  const { data, error, loading, reload } = useApi(`/intelligence/jobs/${job.id}/ranking/`, { pool }, dataVersion)
  if (error) return <ErrorBanner error={error} onRetry={reload} />
  if (loading && !data) {
    return (
      <div className="icard-list">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="icard">
            <div className="ic-main stack tight">
              <Skeleton width="45%" />
              <Skeleton width="80%" />
            </div>
          </div>
        ))}
      </div>
    )
  }
  if (data.ranking.length === 0) {
    return (
      <div className="panel">
        <EmptyState icon="candidates" title="No open candidates to rank">
          {pool === 'applicants' ? 'Nobody has applied to this job yet. Switch to “All candidates”.' : 'There are no open candidates.'}
        </EmptyState>
      </div>
    )
  }
  return (
    <div className="icard-list">
      {data.ranking.map((r) => (
        <CandidateCard
          key={r.candidate_id}
          row={r}
          job={job}
          otherJob={pool === 'all' && r.job_id !== job.id}
          active={active === r.candidate_id}
          selected={selected.includes(r.candidate_id)}
          selectable={selected.includes(r.candidate_id) || selected.length < MAX_COMPARE}
          onOpen={() => onOpen(r.candidate_id)}
          onToggle={() => onToggle(r.candidate_id)}
        />
      ))}
    </div>
  )
}

export default function Intelligence({ dataVersion, route }) {
  const jobs = useApi('/jobs/', null, dataVersion)
  const [jobChoice, setJobChoice] = useState(route.query.get('job') ?? '')
  const [pool, setPool] = useState('applicants')
  const [active, setActive] = useState(() => Number(route.query.get('candidate')) || null)
  const [selected, setSelected] = useState([])
  const [comparing, setComparing] = useState(false)
  const [showMethod, setShowMethod] = useState(false)

  const scorable = (jobs.data ?? []).filter((j) => j.status === 'open' && (j.required_skills || j.preferred_skills))
  const jobId = Number(jobChoice) || scorable[0]?.id || null
  const job = (jobs.data ?? []).find((j) => j.id === jobId)
  const match = useApi(active && jobId ? '/intelligence/match/' : null, { job: jobId, candidate: active }, dataVersion)
  const toggle = (cid) => setSelected((s) => (s.includes(cid) ? s.filter((x) => x !== cid) : [...s, cid]))

  return (
    <>
      <PageHeader
        title="Candidate Intelligence"
        subtitle="Explainable matching. Every score shows the evidence behind it, what was missing, and what was never used."
        actions={
          <button className={showMethod ? 'subtle' : ''} onClick={() => setShowMethod((v) => !v)} aria-expanded={showMethod}>
            <Icon name="scale" size={15} /> How scoring works
          </button>
        }
      />

      {showMethod && (
        <div className="method">
          <div>
            <span className="eyebrow">Weights</span>
            <div className="weights">
              {[
                ['Required skills', 55],
                ['Experience', 20],
                ['Preferred skills', 15],
                ['Qualifications', 10],
              ].map(([label, w]) => (
                <div key={label} className="weight">
                  <span className="weight-bar" style={{ width: `${w}%` }} />
                  <span>{label}</span>
                  <strong>{w}</strong>
                </div>
              ))}
            </div>
          </div>
          <div>
            <span className="eyebrow">Rules</span>
            <p className="small text-2">
              Skills implied by another (PostgreSQL → SQL) earn half credit. Criteria with no data are left out rather than counted
              against anyone, and the coverage says how much was measured.
            </p>
          </div>
          <div>
            <span className="eyebrow">
              <Icon name="shield" size={12} /> Never used
            </span>
            <p className="small text-2">
              Name, contact details, location, source, notice period and stage. The score assists recruiters; it never rejects anyone.
            </p>
          </div>
        </div>
      )}

      <ErrorBanner error={jobs.error} onRetry={jobs.reload} />

      <div className="job-bar">
        <label className="job-pick">
          <span className="sr-only">Job</span>
          <Icon name="jobs" size={16} />
          <select
            value={jobId ?? ''}
            onChange={(e) => {
              setJobChoice(e.target.value)
              setActive(null)
              setSelected([])
            }}
            aria-label="Job"
            disabled={!jobs.data}
          >
            {(jobs.data ?? []).map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
                {j.status === 'closed' ? ' (closed)' : ''}
              </option>
            ))}
          </select>
        </label>
        {job && (
          <div className="job-bar-req">
            {skillsOf(job.required_skills)
              .slice(0, 6)
              .map((s) => (
                <span key={s} className="skill">
                  {s}
                </span>
              ))}
            {job.min_experience_years && <span className="chip outline">{Number(job.min_experience_years)}+ yrs</span>}
            {!job.required_skills && !job.preferred_skills && <span className="chip warn">No requirements set</span>}
          </div>
        )}
        <div className="push row gap-sm">
          <Segmented
            label="Candidate pool"
            value={pool}
            onChange={setPool}
            options={[
              { value: 'applicants', label: 'Applicants' },
              { value: 'all', label: 'All candidates' },
            ]}
          />
          {job && (
            <a className="button-link sm" href={`#/jobs/${job.id}`}>
              Job page
            </a>
          )}
        </div>
      </div>

      {jobs.loading && !jobs.data && <Loading rows={4} />}
      {jobs.data && !jobId && (
        <div className="panel">
          <EmptyState icon="intelligence" title="No job can be scored yet">
            Add required or preferred skills to a job to start matching.
          </EmptyState>
        </div>
      )}

      {job && (
        <div className="intel-split">
          <div className="intel-list">
            <div className="list-head">
              <h2>Ranked candidates</h2>
              <span className="muted small">Click to explain · tick to compare</span>
            </div>
            <Ranking
              job={job}
              pool={pool}
              dataVersion={dataVersion}
              active={active}
              selected={selected}
              onOpen={setActive}
              onToggle={toggle}
            />
          </div>

          <div className="intel-detail">
            {active ? (
              <Panel
                title="Why this score"
                icon="target"
                actions={
                  <a className="button-link sm" href={`#/candidates/${active}`}>
                    <Icon name="external" size={13} /> Profile
                  </a>
                }
              >
                <ErrorBanner error={match.error} />
                {match.loading && !match.data ? <Loading rows={7} /> : match.data && <MatchView analysis={match.data} />}
              </Panel>
            ) : (
              <div className="panel intel-placeholder">
                <EmptyState icon="intelligence" title="Pick a candidate">
                  See matched skills, what was not found in the profile, strengths, gaps and the arithmetic behind the score. Tick two to{' '}
                  {MAX_COMPARE} candidates to compare them side by side.
                </EmptyState>
              </div>
            )}
          </div>
        </div>
      )}

      {selected.length > 0 && (
        <div className="selection-tray" role="region" aria-label="Selected for comparison">
          <span className="tray-count">{selected.length}</span>
          <span className="tray-text">
            {selected.length === 1 ? 'Select one more to compare' : `${selected.length} candidates selected`}
            <span className="muted"> · up to {MAX_COMPARE}</span>
          </span>
          <button className="ghost sm" onClick={() => setSelected([])}>
            Clear
          </button>
          <button className="primary sm" disabled={selected.length < 2} onClick={() => setComparing(true)}>
            <Icon name="compare" size={14} /> Compare
          </button>
        </div>
      )}

      {comparing && selected.length >= 2 && job && (
        <Drawer
          title={`Comparing ${selected.length} candidates`}
          subtitle={`For ${job.title}. One column per candidate, one row per requirement.`}
          size="xwide"
          onClose={() => setComparing(false)}
        >
          <CompareView jobId={job.id} ids={selected} dataVersion={dataVersion} />
        </Drawer>
      )}
    </>
  )
}
