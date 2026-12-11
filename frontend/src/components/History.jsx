import { formatDateTime } from '../format'
import Icon from './Icon'
import StageBadge from './StageBadge'

const VIA = {
  ui: { label: 'In the app', icon: 'edit' },
  assistant: { label: 'Assistant, approved', icon: 'bot' },
  import: { label: 'CSV import', icon: 'upload' },
}

const FIELD = { notice_period_days: 'Notice period', experience_years: 'Experience', job: 'Job', full_name: 'Name' }

function Changes({ changes }) {
  if (!changes || changes.fixes) return null
  const entries = Object.entries(changes).filter(([field]) => field !== 'stage')
  if (!changes.stage && !entries.length) return null
  return (
    <div className="hist-changes">
      {changes.stage && (
        <span className="row gap-xs">
          <StageBadge stage={changes.stage[0]} /> <Icon name="arrow" size={12} /> <StageBadge stage={changes.stage[1]} />
        </span>
      )}
      {entries.slice(0, 4).map(([field, pair]) =>
        Array.isArray(pair) ? (
          <span key={field} className="hist-field">
            {FIELD[field] ?? field.replaceAll('_', ' ')}: <s>{String(pair[0] ?? '—') || '—'}</s> → <strong>{String(pair[1] ?? '—') || '—'}</strong>
          </span>
        ) : null,
      )}
    </div>
  )
}

/* A candidate's audit trail: every change, who made it, and how. */
export default function History({ activities }) {
  if (!activities.length) return <p className="muted small hist-empty">No changes yet.</p>
  return (
    <ol className="history">
      {activities.map((a) => {
        const via = VIA[a.via] ?? { label: a.via, icon: 'info' }
        return (
          <li key={a.id}>
            <span className={`hist-icon via-${a.via}`}>
              <Icon name={via.icon} size={12} />
            </span>
            <div className="grow">
              <div className="hist-summary">{a.summary}</div>
              <Changes changes={a.changes} />
              <div className="hist-meta">
                <span className="cap">{a.actor ?? 'system'}</span> · {via.label} · {formatDateTime(a.created_at)}
              </div>
              {a.via === 'import' && a.changes?.fixes?.length > 0 && (
                <details className="hist-details">
                  <summary>What the import cleaned ({a.changes.fixes.length})</summary>
                  <ul>
                    {a.changes.fixes.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
