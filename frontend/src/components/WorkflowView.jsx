import { useState } from 'react'
import Icon from './Icon'
import StageBadge from './StageBadge'
import { CompareTable } from './CompareView'
import { ScoreMeter } from './ui'
import { noticeText } from '../constants'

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

const STATUS = {
  running: { label: 'Working', tone: 'running', icon: 'clock' },
  awaiting_approval: { label: 'Waiting for your approval', tone: 'waiting', icon: 'shield' },
  completed: { label: 'Completed', tone: 'done', icon: 'check' },
  failed: { label: 'Failed', tone: 'failed', icon: 'alert' },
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
      {workflow.status === 'running' ? <span className="spinner" aria-hidden /> : <Icon name={s.icon} size={13} />}
      {s.label}
    </span>
  )
}

function seconds(workflow) {
  if (!workflow.finished_at) return null
  const ms = new Date(workflow.finished_at) - new Date(workflow.started_at)
  return `${(ms / 1000).toFixed(1)} s`
}

function PlanStep({ step, active }) {
  const icon = { done: 'check', failed: 'x', skipped: 'minus' }[step.status]
  return (
    <li className={`plan-step ${step.status}${active ? ' active' : ''}`}>
      <span className="plan-mark">{active ? <span className="spinner" aria-hidden /> : icon && <Icon name={icon} size={12} />}</span>
      <span>{step.title}</span>
      {step.status === 'skipped' && <span className="muted small"> · not needed</span>}
      {step.status === 'failed' && <span className="small error"> · failed</span>}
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
  return (
    <div className={`workflow ${live ? 'live' : ''}`}>
      <div className="wf-head">
        <WorkflowStatus workflow={workflow} />
        <span className="small muted">
          {steps.length} tool call{steps.length === 1 ? '' : 's'}
          {time && ` · ${time}`}
          {workflow.approval_status && APPROVAL[workflow.approval_status] && ` · ${APPROVAL[workflow.approval_status]}`}
        </span>
      </div>
      {plan.length > 0 && (
        <ol className="plan">
          {plan.map((step, i) => (
            <PlanStep key={i} step={step} active={i === firstPending} />
          ))}
        </ol>
      )}
      {live && plan.length === 0 && steps.length === 0 && <p className="small muted">Reading your request…</p>}
      {steps.length > 0 && (
        <div className="timeline-wrap">
          <button type="button" className="link small" onClick={() => setOpen((o) => !o)} aria-expanded={open || live}>
            {open || live ? 'Hide' : 'Show'} what I did, step by step
          </button>
          {(open || live) && (
            <ol className="timeline">
              {steps.map((s) => (
                <li key={s.index} className={s.ok ? 'ok' : 'err'}>
                  <span className="tl-mark">
                    <Icon name={s.ok ? 'check' : 'alert'} size={12} />
                  </span>
                  <div>
                    <div className="tl-title">
                      {TOOL_LABEL[s.tool] ?? s.tool}
                      <span className="muted small"> · {s.duration_ms} ms</span>
                    </div>
                    <div className="small tl-summary">{s.summary}</div>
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
      {workflow.error && workflow.status !== 'running' && <p className="small error">{workflow.error}</p>}
    </div>
  )
}

function CandidateCards({ ranking, onOpenCandidate }) {
  return (
    <div className="result-block">
      <div className="result-head">
        <strong>Ranked for {ranking.job.title}</strong>
        <span className="small muted">
          {ranking.candidates.length} of {ranking.ranked} {ranking.pool === 'all' ? 'in the pipeline' : 'applicants'} ·
          scores computed by the app from each record
        </span>
      </div>
      <div className="result-cards">
        {ranking.candidates.map((c, i) => (
          <div key={c.candidate_id} className="result-card">
            <div className="rc-top">
              <span className="rc-rank">{i + 1}</span>
              <button className="link rc-name" title={c.name} onClick={() => onOpenCandidate(c.candidate_id)}>
                {c.name}
              </button>
              <StageBadge stage={c.stage} />
            </div>
            <ScoreMeter score={c.score} coverage={c.coverage} size="sm" />
            <div className="rc-skills">
              {(c.matched_skills ?? []).slice(0, 4).map((s) => (
                <span key={s} className="chip good">
                  <Icon name="check" size={11} /> {s}
                </span>
              ))}
              {(c.missing_skills ?? []).slice(0, 3).map((s) => (
                <span key={s} className="chip missing" title="Not found in the profile">
                  <Icon name="minus" size={11} /> {s}
                </span>
              ))}
            </div>
            <div className="small muted">
              {c.experience_years === null || c.experience_years === undefined
                ? 'Experience not recorded'
                : `${c.experience_years} yrs experience`}{' '}
              · {noticeText(c.notice_period_days)}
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
            <strong>Side-by-side comparison</strong>
            <button className="link small" onClick={() => setShowCompare((v) => !v)}>
              {showCompare ? 'Hide' : 'Show'}
            </button>
          </div>
          {showCompare && <CompareTable data={comparison} />}
        </div>
      )}
    </div>
  )
}
