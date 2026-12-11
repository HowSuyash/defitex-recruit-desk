import { useState } from 'react'
import Icon from '../components/Icon'
import StageBadge from '../components/StageBadge'
import { Avatar, Chip, EmptyState, ErrorBanner, Loading, PageHeader, Segmented, Tabs } from '../components/ui'
import { formatDateTime } from '../format'
import useApi from '../useApi'

const VIA = {
  ui: { label: 'In the app', icon: 'edit' },
  assistant: { label: 'Assistant, approved', icon: 'bot' },
  import: { label: 'CSV import', icon: 'upload' },
}
const PROPOSAL_STATUS = {
  pending: { label: 'Waiting', tone: 'warn' },
  applied: { label: 'Applied', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'neutral' },
  failed: { label: 'Not applied', tone: 'danger' },
}
const LIMIT = 200

// Activity.changes is {field: [old, new]} for edits; imports store {row, fixes}.
function Changes({ changes }) {
  if (!changes) return null
  if (Array.isArray(changes.fixes)) {
    return changes.fixes.length ? (
      <details className="hist-details">
        <summary>
          Row {changes.row} · {changes.fixes.length} value{changes.fixes.length === 1 ? '' : 's'} cleaned
        </summary>
        <ul>
          {changes.fixes.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
      </details>
    ) : null
  }
  const show = (v) => (v === null || v === '' ? '—' : String(v))
  const entries = Object.entries(changes).filter(([, v]) => Array.isArray(v) && v.length === 2 && typeof v[0] !== 'object')
  if (!entries.length) return null
  return (
    <div className="log-changes">
      {entries.map(([field, [from, to]]) =>
        field === 'stage' ? (
          <span key={field} className="row gap-xs">
            <StageBadge stage={from} /> <Icon name="arrow" size={12} /> <StageBadge stage={to} />
          </span>
        ) : field === 'notes' ? (
          <span key={field} className="log-field">
            Notes updated
          </span>
        ) : (
          <span key={field} className="log-field">
            {field.replaceAll('_', ' ')}: <s>{show(from)}</s> → <strong>{show(to)}</strong>
          </span>
        ),
      )}
    </div>
  )
}

function dayLabel(iso) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

function groupByDay(list) {
  const groups = []
  for (const a of list) {
    const key = new Date(a.created_at).toDateString()
    const last = groups.at(-1)
    if (last?.key === key) last.items.push(a)
    else groups.push({ key, label: dayLabel(a.created_at), items: [a] })
  }
  return groups
}

function AuditLog({ dataVersion, initialCandidate }) {
  const [filters, setFilters] = useState({ via: '', actor: '', candidate: initialCandidate })
  const log = useApi('/activity/', filters, dataVersion)
  const set = (key) => (value) => setFilters((f) => ({ ...f, [key]: value }))
  const list = log.data ?? []
  const groups = groupByDay(list)
  const filtered = filters.via || filters.actor || filters.candidate

  return (
    <>
      <div className="toolbar">
        <Segmented
          label="Source of change"
          value={filters.via}
          onChange={set('via')}
          options={[
            { value: '', label: 'All sources' },
            { value: 'ui', label: 'In app', icon: 'edit' },
            { value: 'assistant', label: 'Assistant', icon: 'bot' },
            { value: 'import', label: 'Import', icon: 'upload' },
          ]}
        />
        <div className="search toolbar-search narrow-search">
          <Icon name="user" size={15} />
          <input placeholder="Filter by username" value={filters.actor} onChange={(e) => set('actor')(e.target.value)} aria-label="Username" />
        </div>
        {filters.candidate && (
          <button className="subtle sm" onClick={() => set('candidate')('')}>
            One candidate only <Icon name="x" size={13} />
          </button>
        )}
        <span className="push muted small result-count">
          {log.data && `${list.length}${list.length === LIMIT ? '+' : ''} entries`}
          {log.loading && log.data && <Icon name="loader" size={13} className="spin" />}
        </span>
      </div>

      <ErrorBanner error={log.error} onRetry={log.reload} />

      <div className="panel flush log-panel">
        {log.loading && !log.data && (
          <div className="pad">
            <Loading rows={6} />
          </div>
        )}
        {log.data && list.length === 0 && (
          <EmptyState icon="activity" title={filtered ? 'Nothing recorded for these filters' : 'Nothing recorded yet'}>
            {filtered ? 'Try another source or username.' : 'Changes to candidates will appear here.'}
          </EmptyState>
        )}
        {groups.map((g) => (
          <section key={g.key} className="log-day">
            <h3 className="log-day-label">
              {g.label}
              <span>{g.items.length}</span>
            </h3>
            <ol>
              {g.items.map((a) => {
                const via = VIA[a.via] ?? { label: a.via, icon: 'info' }
                return (
                  <li key={a.id} className="log-entry">
                    <span className="log-time">{new Date(a.created_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                    <span className={`hist-icon via-${a.via}`}>
                      <Icon name={via.icon} size={12} />
                    </span>
                    <div className="log-main">
                      <div className="log-line">
                        <a href={`#/candidates/${a.candidate}`} className="strong text-link">
                          {a.candidate_name}
                        </a>
                        <span className="text-2">{a.summary}</span>
                      </div>
                      <Changes changes={a.changes} />
                    </div>
                    <span className="log-who">
                      <Avatar name={a.actor ?? 'system'} size="xs" />
                      <span className="cap">{a.actor ?? 'system'}</span>
                    </span>
                    <span className={`via-chip via-${a.via}`}>{via.label}</span>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
      {list.length === LIMIT && <p className="xsmall muted foot-note">Showing the latest {LIMIT} entries. Narrow the filters to see older ones.</p>}
    </>
  )
}

function Proposals({ dataVersion }) {
  const [status, setStatus] = useState('')
  const proposals = useApi('/assistant/actions/', { status }, dataVersion)
  return (
    <>
      <div className="toolbar">
        <Segmented
          label="Status"
          value={status}
          onChange={setStatus}
          options={[{ value: '', label: 'All' }, ...Object.entries(PROPOSAL_STATUS).map(([value, s]) => ({ value, label: s.label }))]}
        />
        <span className="push muted small">
          <Icon name="lock" size={12} className="inline-icon" /> Only you can see and decide your own proposals.
        </span>
      </div>
      <ErrorBanner error={proposals.error} onRetry={proposals.reload} />
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Change</th>
              <th className="hide-md">Reason given</th>
              <th>Outcome</th>
              <th className="hide-md">Proposed</th>
            </tr>
          </thead>
          <tbody>
            {(proposals.data ?? []).map((p) => {
              const s = PROPOSAL_STATUS[p.status] ?? { label: p.status, tone: '' }
              return (
                <tr key={p.id}>
                  <td>
                    <div className="cell-person">
                      <Avatar name={p.candidate_name} size="sm" />
                      <div>
                        <a href={`#/candidates/${p.candidate}`} className="strong text-link">
                          {p.candidate_name}
                        </a>
                        <span className="sub">#{p.id} · {p.job_title ?? 'No job'}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="log-changes">
                      {Object.entries(p.changes).map(([f, v]) =>
                        f === 'stage' ? (
                          <span key={f} className="row gap-xs">
                            <StageBadge stage={p.previous.stage} /> <Icon name="arrow" size={12} /> <StageBadge stage={v} />
                          </span>
                        ) : (
                          <span key={f} className="log-field">
                            {f === 'append_note' ? `Add note “${v}”` : `${f.replaceAll('_', ' ')} → ${v}`}
                          </span>
                        ),
                      )}
                    </div>
                  </td>
                  <td className="hide-md small text-2 reason-cell">{p.reason || '—'}</td>
                  <td>
                    <Chip tone={s.tone}>{s.label}</Chip>
                    {p.error && <div className="xsmall error">{p.error}</div>}
                    {p.decided_at && <div className="xsmall muted">{formatDateTime(p.decided_at)}</div>}
                  </td>
                  <td className="hide-md nowrap small muted">{formatDateTime(p.created_at)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {proposals.loading && !proposals.data && (
          <div className="pad">
            <Loading rows={4} />
          </div>
        )}
        {proposals.data?.length === 0 && (
          <EmptyState icon="assistant" title="No proposals" action={<a className="button-link" href="#/assistant">Open the assistant</a>}>
            Changes the assistant prepares for you appear here with their outcome.
          </EmptyState>
        )}
      </div>
    </>
  )
}

export default function Activity({ dataVersion, route }) {
  const [tab, setTab] = useState('log')
  return (
    <>
      <PageHeader
        title="Activity & audit log"
        subtitle="Every change to a candidate is recorded with who made it, when, and whether it came from the app, an import, or an approved assistant proposal."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'log', label: 'Audit log', icon: 'activity' },
          { value: 'proposals', label: 'My assistant proposals', icon: 'shield-check' },
        ]}
      />
      {tab === 'log' ? (
        <AuditLog dataVersion={dataVersion} initialCandidate={route.query.get('candidate') ?? ''} />
      ) : (
        <Proposals dataVersion={dataVersion} />
      )}
    </>
  )
}
