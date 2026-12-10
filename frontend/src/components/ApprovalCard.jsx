import { useState } from 'react'
import Icon from './Icon'
import StageBadge from './StageBadge'
import { formatDateTime, initials } from '../format'

const FIELD_LABEL = { stage: 'Stage', notice_period_days: 'Notice period', append_note: 'Note' }

function valueText(field, value) {
  if (value === null || value === undefined || value === '') return '—'
  if (field === 'notice_period_days') return `${value} days`
  return String(value)
}

function ChangeLine({ field, value, previous }) {
  if (field === 'stage') {
    return (
      <div className="change-line">
        <StageBadge stage={previous.stage} />
        <Icon name="arrow" size={14} />
        <StageBadge stage={value} />
      </div>
    )
  }
  if (field === 'append_note') return <div className="change-line small">Add note: “{value}”</div>
  return (
    <div className="change-line small">
      {FIELD_LABEL[field] ?? field}: {valueText(field, previous[field])} <Icon name="arrow" size={13} />{' '}
      <strong>{valueText(field, value)}</strong>
    </div>
  )
}

function afterApproval(action) {
  const parts = []
  if (action.changes.stage) parts.push(`${action.candidate_name} moves to the new stage`)
  if (action.changes.notice_period_days !== undefined) parts.push('the notice period is updated')
  if (action.changes.append_note) parts.push('the note is added to their record')
  return parts.join(', ')
}

/*
 * One proposed change. Approving is always this explicit click: the server then
 * checks again that you asked for it, may still edit this candidate, the stage
 * rule allows it, and nothing changed since it was proposed.
 */
export function ApprovalCard({ action, onDecide, onOpenCandidate, highlight = false }) {
  const [busy, setBusy] = useState(false)
  const [inspect, setInspect] = useState(false)
  const pending = action.status === 'pending'
  const movedMeanwhile = pending && action.previous.stage && action.candidate_stage && action.candidate_stage !== action.previous.stage

  const decide = async (verb) => {
    setBusy(true)
    await onDecide(action, verb)
    setBusy(false)
  }

  return (
    <div className={`approval-card ${action.status}${highlight ? ' highlight' : ''}`}>
      <div className="ac-head">
        <span className="avatar sm">{initials(action.candidate_name)}</span>
        <div className="ac-who">
          <button className="link ac-name" onClick={() => onOpenCandidate?.(action.candidate)}>
            {action.candidate_name}
          </button>
          <span className="small muted">
            {action.job_title ?? 'No job'} · proposal #{action.id}
          </span>
        </div>
        <span className={`proposal-status ${action.status}`}>
          {pending ? 'Needs your approval' : { applied: 'Applied', rejected: 'Rejected', failed: 'Not applied' }[action.status]}
        </span>
      </div>

      <div className="ac-changes">
        {Object.entries(action.changes).map(([field, value]) => (
          <ChangeLine key={field} field={field} value={value} previous={action.previous} />
        ))}
      </div>

      <dl className="ac-facts">
        <dt>Reason</dt>
        <dd>{action.reason || <span className="muted">None given</span>}</dd>
        <dt>Requested by</dt>
        <dd>
          {action.requested_by} · {formatDateTime(action.created_at)}
        </dd>
        {pending && (
          <>
            <dt>On approval</dt>
            <dd>
              {afterApproval(action)}, through the same checks as a manual edit, and it is recorded in the audit log.
            </dd>
          </>
        )}
      </dl>

      {movedMeanwhile && (
        <p className="small warn-text">
          <Icon name="alert" size={13} /> {action.candidate_name} is now at a different stage than when this was proposed,
          so approving will be refused. Ask the assistant again.
        </p>
      )}

      <button type="button" className="link small" onClick={() => setInspect((v) => !v)} aria-expanded={inspect}>
        {inspect ? 'Hide details' : 'Inspect this change'}
      </button>
      {inspect && (
        <div className="ac-inspect">
          <table className="mini">
            <thead>
              <tr>
                <th>Field</th>
                <th>When proposed</th>
                <th>After approval</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(action.changes).map(([field, value]) => (
                <tr key={field}>
                  <td>{FIELD_LABEL[field] ?? field}</td>
                  <td>{field === 'append_note' ? '—' : valueText(field, action.previous[field])}</td>
                  <td>{valueText(field, value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">Checked again by the server when you approve:</p>
          <ul className="small check-items">
            <li>you are the person who asked for it ({action.requested_by})</li>
            <li>your role may still edit this candidate</li>
            <li>the stage rules allow this move</li>
            <li>none of these fields changed since the proposal (otherwise nothing is applied)</li>
            <li>it has not already been decided, so it can run only once</li>
          </ul>
        </div>
      )}

      {pending && (
        <div className="row gap ac-buttons">
          <button className="primary" disabled={busy} onClick={() => decide('approve')}>
            <Icon name="check" size={14} /> Approve and apply
          </button>
          <button disabled={busy} onClick={() => decide('reject')}>
            Reject
          </button>
        </div>
      )}
      {action.status === 'applied' && (
        <p className="small success">
          <Icon name="check" size={13} /> Applied {action.decided_at && formatDateTime(action.decided_at)}. It's in the
          candidate's history and the audit log.
        </p>
      )}
      {action.status === 'rejected' && <p className="small muted">Rejected. Nothing was changed.</p>}
      {action.status === 'failed' && (
        <p className="small error">
          <Icon name="alert" size={13} /> Not applied: {action.error}
        </p>
      )}
    </div>
  )
}

// Several proposals from one request (e.g. a shortlist). "Approve all" is a shortcut
// for clicking each card: every proposal is still approved, and re-checked, on its own.
export function ApprovalList({ actions, onDecide, onOpenCandidate, highlight = false }) {
  const [busy, setBusy] = useState(false)
  const pending = actions.filter((a) => a.status === 'pending')
  const decideAll = async (verb) => {
    setBusy(true)
    for (const a of pending) await onDecide(a, verb)
    setBusy(false)
  }
  if (!actions.length) return null
  return (
    <div className="approval-list">
      {pending.length > 1 && (
        <div className="batch-bar">
          <span>
            <Icon name="shield" size={14} /> {pending.length} changes wait for your approval
          </span>
          <div className="row gap-sm">
            <button className="primary" disabled={busy} onClick={() => decideAll('approve')}>
              Approve all {pending.length}
            </button>
            <button disabled={busy} onClick={() => decideAll('reject')}>
              Reject all
            </button>
          </div>
        </div>
      )}
      {actions.map((a) => (
        <ApprovalCard key={a.id} action={a} onDecide={onDecide} onOpenCandidate={onOpenCandidate} highlight={highlight} />
      ))}
    </div>
  )
}
