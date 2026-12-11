import { useState } from 'react'
import { noticeText } from '../constants'
import { CompareTable } from './CompareView'
import Icon from './Icon'
import StageBadge from './StageBadge'
import { Avatar, ScoreRing } from './ui'

// What each tool does, in the user's words. The step summaries themselves come from the server.
const TOOL_LABEL = {
  plan_workflow: 'Plan',
  search_jobs: 'Search jobs',
  get_job: 'Read job requirements',
  search_candidates: 'Search candidates',
  get_candidate: 'Read candidate record',
  search_documents: 'Search policy documents',
  rank_candidates_for_job: 'Rank candidates',
  analyze_candidate_match: 'Analyse a match',
  compare_candidates: 'Compare candidates',
  pipeline_summary: 'Pipeline summary',
  find_stuck_candidates: 'Find stuck candidates',
  recruitment_summary: 'Recruitment summary',
  propose_update: 'Prepare an update',
}

const TOOL_ICON = {
  plan_workflow: 'list',
  search_jobs: 'jobs',
  get_job: 'jobs',
  search_candidates: 'search',
  get_candidate: 'user',
  search_documents: 'docs',
  rank_candidates_for_job: 'target',
  analyze_candidate_match: 'intelligence',
  compare_candidates: 'compare',
  pipeline_summary: 'pipeline',
  find_stuck_candidates: 'hourglass',
  recruitment_summary: 'chart',
  propose_update: 'shield',
}

const STATUS = {
  running: { label: 'Working', tone: 'running', icon: 'loader' },
  awaiting_approval: { label: 'Waiting for your approval', tone: 'waiting', icon: 'shield' },
  completed: { label: 'Completed', tone: 'done', icon: 'check-circle' },
  failed: { label: 'Failed', tone: 'failed', icon: 'alert-circle' },
  stopped: { label: 'Stopped at a limit', tone: 'failed', icon: 'alert' },
}

const APPROVAL = {
  waiting: 'changes wait for approval',
  approved: 'all changes approved and applied',
  rejected: 'all changes rejected',
  partial: 'some changes applied',
  failed: 'changes could not be applied',
}

export function WorkflowStatus({ workflow }) {
  const s = STATUS[workflow.status] ?? STATUS.running
  return (
    <span className={`wf-status ${s.tone}`}>
      <Icon name={s.icon} size={13} className={workflow.status === 'running' ? 'spin' : ''} />
      {s.label}
    </span>
  )
}

function seconds(workflow) {
  if (!workflow.finished_at) return null
  const ms = new Date(workflow.finished_at) - new Date(workflow.started_at)
  return `${(ms / 1000).toFixed(1)} s`
}

function PlanStep({ step, index, active }) {
  const icon = { done: 'check', failed: 'x', skipped: 'minus' }[step.status]
  return (
    <li className={`plan-step ${step.status}${active ? ' active' : ''}`}>
      <span className="plan-mark">
        {active ? <Icon name="loader" size={12} className="spin" /> : icon ? <Icon name={icon} size={11} strokeWidth={2.5} /> : index + 1}
      </span>
      <span className="plan-title">{step.title}</span>
      {step.status === 'skipped' && <span className="plan-note">not needed</span>}
      {step.status === 'failed' && <span className="plan-note error">failed</span>}
    </li>
  )
}

/* The plan, ticked off as tools run, and the timeline of every tool call with what it found. */
export function WorkflowProgress({ workflow, live = false }) {
  const [open, setOpen] = useState(live)
  const plan = workflow.plan ?? []
  const steps = workflow.steps ?? []
  const firstPending = live ? plan.findIndex((s) => s.status === 'pending') : -1
  const time = seconds(workflow)
  const done = plan.filter((s) => s.status === 'done' || s.status === 'skipped').length
  return (
    <div className={`workflow ${live ? 'live' : ''} wf-${workflow.status}`}>
      <div className="wf-head">
        <WorkflowStatus workflow={workflow} />
        <span className="wf-meta">
          {plan.length > 0 && `${done}/${plan.length} steps · `}
          {steps.length} tool call{steps.length === 1 ? '' : 's'}
          {time && ` · ${time}`}
          {workflow.approval_status && APPROVAL[workflow.approval_status] && ` · ${APPROVAL[workflow.approval_status]}`}
        </span>
      </div>
      {plan.length > 0 && (
        <>
          <div className="wf-progress" aria-hidden="true">
            <span style={{ width: `${(done / plan.length) * 100}%` }} />
          </div>
          <ol className="plan">
            {plan.map((step, i) => (
              <PlanStep key={i} step={step} index={i} active={i === firstPending} />
            ))}
          </ol>
        </>
      )}
      {live && plan.length === 0 && steps.length === 0 && (
        <p className="wf-reading">
          <Icon name="loader" size={13} className="spin" /> Reading your request…
        </p>
      )}
      {steps.length > 0 && (
        <div className="timeline-wrap">
          <button type="button" className="wf-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open || live}>
            <Icon name={open || live ? 'chevron-down' : 'chevron-right'} size={14} />
            {open || live ? 'Hide' : 'Show'} what I did, step by step
          </button>
          {(open || live) && (
            <ol className="tool-timeline">
              {steps.map((s) => (
                <li key={s.index} className={s.ok ? 'ok' : 'err'}>
                  <span className="tl-mark">
                    <Icon name={s.ok ? TOOL_ICON[s.tool] ?? 'zap' : 'alert'} size={12} />
                  </span>
                  <div className="grow">
                    <div className="tl-title">
                      {TOOL_LABEL[s.tool] ?? s.tool}
                      <span className="tl-ms">{s.duration_ms} ms</span>
                    </div>
                    <div className="tl-summary">{s.summary}</div>
                    {Object.keys(s.arguments ?? {}).length > 0 && s.tool !== 'plan_workflow' && (
                      <code className="tl-args">{JSON.stringify(s.arguments)}</code>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
      {workflow.error && workflow.status !== 'running' && <p className="wf-error">{workflow.error}</p>}
    </div>
  )
}

function CandidateCards({ ranking, onOpenCandidate }) {
  return (
    <div className="result-block">
      <div className="result-head">
        <span className="row gap-sm">
          <Icon name="target" size={15} />
          <strong>Ranked for {ranking.job.title}</strong>
        </span>
        <span className="xsmall muted">
          {ranking.candidates.length} of {ranking.ranked} {ranking.pool === 'all' ? 'in the pipeline' : 'applicants'} · scores computed by
          the app from each record
        </span>
      </div>
      <div className="result-cards">
        {ranking.candidates.map((c, i) => (
          <div key={c.candidate_id} className="result-card">
            <div className="rc-top">
              <span className={`rank-num ${i < 3 ? 'top' : ''}`}>{i + 1}</span>
              <Avatar name={c.name} size="xs" />
              <button className="link rc-name" title={c.name} onClick={() => onOpenCandidate(c.candidate_id)}>
                {c.name}
              </button>
            </div>
            <div className="rc-score">
              <ScoreRing score={c.score} coverage={c.coverage} />
              <div className="stack tight" style={{ gap: 4 }}>
                <StageBadge stage={c.stage} />
                <span className="xsmall muted">
                  {c.experience_years === null || c.experience_years === undefined ? 'Exp. unknown' : `${c.experience_years} yrs`} ·{' '}
                  {noticeText(c.notice_period_days)}
                </span>
              </div>
            </div>
            <div className="rc-skills">
              {(c.matched_skills ?? []).slice(0, 4).map((s) => (
                <span key={s} className="skill have">
                  <Icon name="check" size={10} /> {s}
                </span>
              ))}
              {(c.missing_skills ?? []).slice(0, 3).map((s) => (
                <span key={s} className="skill miss" title="Not found in the profile">
                  {s}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* Structured results from the tools that ran: the latest ranking as cards, the latest comparison as a matrix. */
export function WorkflowResults({ workflow, onOpenCandidate }) {
  const [showCompare, setShowCompare] = useState(true)
  const okSteps = (workflow.steps ?? []).filter((s) => s.ok)
  const ranking = okSteps.findLast((s) => s.tool === 'rank_candidates_for_job')?.output
  const comparison = okSteps.findLast((s) => s.tool === 'compare_candidates')?.output
  if (!ranking?.candidates?.length && !comparison?.candidates?.length) return null
  return (
    <div className="wf-results">
      {ranking?.candidates?.length > 0 && <CandidateCards ranking={ranking} onOpenCandidate={onOpenCandidate} />}
      {comparison?.candidates?.length > 0 && (
        <div className="result-block">
          <div className="result-head">
            <span className="row gap-sm">
              <Icon name="compare" size={15} />
              <strong>Side-by-side comparison</strong>
            </span>
            <button className="link xsmall" onClick={() => setShowCompare((v) => !v)}>
              {showCompare ? 'Hide' : 'Show'}
            </button>
          </div>
          {showCompare && <CompareTable data={comparison} />}
        </div>
      )}
    </div>
  )
}
