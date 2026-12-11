import { useState } from 'react'
import { formatDateTime } from '../format'
import Icon from './Icon'
import StageBadge from './StageBadge'
import { Avatar } from './ui'

const FIELD_LABEL = { stage: 'Stage', notice_period_days: 'Notice period', append_note: 'Note' }
const STATUS = {
  pending: { label: 'Needs your approval', tone: 'warn', icon: 'shield' },
  applied: { label: 'Applied', tone: 'success', icon: 'check-circle' },
  rejected: { label: 'Rejected', tone: 'neutral', icon: 'x-circle' },
  failed: { label: 'Not applied', tone: 'danger', icon: 'alert-circle' },
}

function valueText(field, value) {
  if (value === null || value === undefined || value === '') return '—'
  if (field === 'notice_period_days') return `${value} days`
  return String(value)
}

function FieldValue({ field, value, side }) {
  if (field === 'stage') return value ? <StageBadge stage={value} /> : <span className="muted">—</span>
  if (field === 'append_note') {
    return side === 'before' ? <span className="muted">No new note</span> : <span className="ac-note">“{value}”</span>
  }
  return <span className={side === 'after' ? 'strong' : ''}>{valueText(field, value)}</span>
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
  const [busy, setBusy] = useState(null)
  const [inspect, setInspect] = useState(false)
  const pending = action.status === 'pending'
  const status = STATUS[action.status] ?? STATUS.pending
  const fields = Object.entries(action.changes)
  const movedMeanwhile = pending && action.previous.stage && action.candidate_stage && action.candidate_stage !== action.previous.stage

  const decide = async (verb) => {
    setBusy(verb)
    await onDecide(action, verb)
    setBusy(null)
  }

  return (
    <div className={`approval-card ${action.status}${highlight ? ' highlight' : ''}`} id={`proposal-${action.id}`}>
      <div className="ac-head">
        <Avatar name={action.candidate_name} size="sm" />
        <div className="ac-who">
          <button className="link ac-name" onClick={() => onOpenCandidate?.(action.candidate)}>
            {action.candidate_name}
          </button>
          <span className="xsmall muted">
            {action.job_title ?? 'No job'} · proposal #{action.id}
          </span>
        </div>
        <span className={`chip ${status.tone}`}>
          <Icon name={status.icon} size={12} /> {status.label}
        </span>
      </div>

      <div className="ac-diff">
        <div className="ac-side before">
          <span className="ac-side-label">{pending ? 'Current' : 'Before'}</span>
          {fields.map(([field]) => (
            <div key={field} className="ac-field">
              <span className="ac-field-name">{FIELD_LABEL[field] ?? field}</span>
              <FieldValue field={field} value={action.previous[field]} side="before" />
            </div>
          ))}
        </div>
        <span className="ac-arrow" aria-hidden="true">
          <Icon name="arrow" size={15} />
        </span>
        <div className="ac-side after">
          <span className="ac-side-label">{action.status === 'applied' ? 'Now' : 'Proposed'}</span>
          {fields.map(([field, value]) => (
            <div key={field} className="ac-field">
              <span className="ac-field-name">{FIELD_LABEL[field] ?? field}</span>
              <FieldValue field={field} value={value} side="after" />
            </div>
          ))}
        </div>
      </div>

      <div className="ac-reason">
        <span className="ac-side-label">Reason</span>
        <p>{action.reason || <span className="muted">None given</span>}</p>
      </div>

      <div className="ac-meta">
        <span>
          Requested by <span className="cap strong">{action.requested_by}</span> · {formatDateTime(action.created_at)}
        </span>
        <button type="button" className="link xsmall" onClick={() => setInspect((v) => !v)} aria-expanded={inspect}>
          {inspect ? 'Hide checks' : 'What gets checked?'}
        </button>
      </div>

      {inspect && (
        <div className="ac-inspect">
          {pending && <p>On approval, {afterApproval(action)}, through the same checks as a manual edit, and it is recorded in the audit log.</p>}
          <p className="muted">The server checks again when you approve:</p>
          <ul className="check-items">
            <li>you are the person who asked for it ({action.requested_by})</li>
            <li>your role may still edit this candidate</li>
            <li>the stage rules allow this move</li>
            <li>none of these fields changed since the proposal (otherwise nothing is applied)</li>
            <li>it has not already been decided, so it can run only once</li>
          </ul>
        </div>
      )}

      {movedMeanwhile && (
        <div className="ac-warning">
          <Icon name="alert" size={14} />
          <span>
            {action.candidate_name} is now at a different stage than when this was proposed, so approving will be refused. Ask the
            assistant again.
          </span>
        </div>
      )}

      {pending && (
        <div className="ac-buttons">
          <button disabled={Boolean(busy)} onClick={() => decide('reject')}>
            {busy === 'reject' ? <Icon name="loader" size={14} className="spin" /> : <Icon name="x" size={14} />} Reject
          </button>
          <button className="primary" disabled={Boolean(busy)} onClick={() => decide('approve')}>
            {busy === 'approve' ? <Icon name="loader" size={14} className="spin" /> : <Icon name="check" size={14} />} Approve and apply
          </button>
        </div>
      )}
      {action.status === 'applied' && (
        <div className="ac-outcome success">
          <Icon name="check-circle" size={14} /> Applied {action.decided_at && formatDateTime(action.decided_at)}. It's in the
          candidate's history and the audit log.
        </div>
      )}
      {action.status === 'rejected' && (
        <div className="ac-outcome neutral">
          <Icon name="x-circle" size={14} /> Rejected. Nothing was changed.
        </div>
      )}
      {action.status === 'failed' && (
        <div className="ac-outcome danger">
          <Icon name="alert-circle" size={14} /> Not applied: {action.error}
        </div>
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
          <span className="row gap-sm">
            <Icon name="shield" size={15} />
            <span>
              <strong>{pending.length} changes</strong> wait for your approval. Each is checked on its own.
            </span>
          </span>
          <div className="row gap-sm">
            <button className="sm" disabled={busy} onClick={() => decideAll('reject')}>
              Reject all
            </button>
            <button className="primary sm" disabled={busy} onClick={() => decideAll('approve')}>
              {busy && <Icon name="loader" size={13} className="spin" />} Approve all {pending.length}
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
