import { STAGES } from '../constants'
import Icon from './Icon'

const FLOW = STAGES.filter((s) => s.value !== 'rejected')

/* Where a candidate is in the hiring flow. Rejected is shown as its own end state, not as a step. */
export default function StageStepper({ stage }) {
  const rejected = stage === 'rejected'
  const at = FLOW.findIndex((s) => s.value === stage)
  return (
    <ol className={`stepper ${rejected ? 'is-rejected' : ''}`} aria-label={`Stage: ${stage}`}>
      {FLOW.map((s, i) => {
        const state = rejected ? 'off' : i < at ? 'done' : i === at ? 'current' : 'todo'
        return (
          <li key={s.value} className={`step ${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="step-mark">{state === 'done' ? <Icon name="check" size={11} strokeWidth={2.5} /> : null}</span>
            <span className="step-label">{s.label}</span>
          </li>
        )
      })}
      {rejected && (
        <li className="step rejected current" aria-current="step">
          <span className="step-mark">
            <Icon name="x" size={11} strokeWidth={2.5} />
          </span>
          <span className="step-label">Rejected</span>
        </li>
      )}
    </ol>
  )
}
