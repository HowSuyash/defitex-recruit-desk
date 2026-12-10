import { useState } from 'react'
import { EmptyState, ErrorBanner, Loading, PageHeader, Tabs } from '../components/ui'
import { stageLabel } from '../constants'
import { formatDateTime } from '../format'
import useApi from '../useApi'

const VIA = { ui: 'In the app', assistant: 'Assistant (approved)', import: 'CSV import' }
const PROPOSAL_STATUS = { pending: 'Waiting', applied: 'Applied', rejected: 'Rejected', failed: 'Not applied' }

// Activity.changes is {field: [old, new]} for edits; imports store {row, fixes}.
function describe(changes) {
  if (!changes) return ''
  if (Array.isArray(changes.fixes)) return changes.fixes.length ? `cleaned: ${changes.fixes.join('; ')}` : ''
  const show = (field, v) => (v === null || v === '' ? '—' : field === 'stage' ? stageLabel(v) : String(v))
  return Object.entries(changes)
    .filter(([, value]) => Array.isArray(value) && value.length === 2 && typeof value[0] !== 'object')
    .map(([field, [from, to]]) =>
      field === 'notes' ? 'notes updated' : `${field.replaceAll('_', ' ')}: ${show(field, from)} → ${show(field, to)}`,
    )
    .join(' · ')
}

export default function Activity({ dataVersion, route }) {
  const [tab, setTab] = useState('log')
  const [filters, setFilters] = useState({ via: '', actor: '', candidate: route.query.get('candidate') ?? '' })
  const log = useApi(tab === 'log' ? '/activity/' : null, filters, dataVersion)
  const [status, setStatus] = useState('')
  const proposals = useApi(tab === 'proposals' ? '/assistant/actions/' : null, { status }, dataVersion)
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }))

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
          { value: 'log', label: 'Audit log' },
          { value: 'proposals', label: 'My assistant proposals' },
        ]}
      />

      {tab === 'log' && (
        <>
          <div className="filters">
            <select value={filters.via} onChange={set('via')} aria-label="Source of change">
              <option value="">All sources</option>
              <option value="ui">In the app</option>
              <option value="assistant">Assistant (approved)</option>
              <option value="import">CSV import</option>
            </select>
            <input placeholder="Filter by username" value={filters.actor} onChange={set('actor')} aria-label="Username" />
            {filters.candidate && (
              <button className="link small" onClick={() => setFilters((f) => ({ ...f, candidate: '' }))}>
                Showing one candidate · show all
              </button>
            )}
          </div>
          <ErrorBanner error={log.error} onRetry={log.reload} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Candidate</th>
                  <th>What happened</th>
                  <th>Who</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {(log.data ?? []).map((a) => (
                  <tr key={a.id}>
                    <td className="nowrap small">{formatDateTime(a.created_at)}</td>
                    <td>
                      <a href={`#/candidates/${a.candidate}`}>{a.candidate_name}</a>
                    </td>
                    <td>
                      {a.summary}
                      {describe(a.changes) && <div className="small muted">{describe(a.changes)}</div>}
                    </td>
                    <td>{a.actor ?? 'system'}</td>
                    <td>
                      <span className={`via-tag via-${a.via}`}>{VIA[a.via] ?? a.via}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {log.loading && !log.data && <Loading rows={6} />}
            {log.data?.length === 0 && <EmptyState icon="activity" title="Nothing recorded for these filters" />}
          </div>
          {log.data?.length === 200 && <p className="small muted table-foot">Showing the latest 200 entries.</p>}
        </>
      )}

      {tab === 'proposals' && (
        <>
          <div className="filters">
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              <option value="">All statuses</option>
              {Object.entries(PROPOSAL_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <span className="small muted">Only you can see and decide your own proposals.</span>
          </div>
          <ErrorBanner error={proposals.error} onRetry={proposals.reload} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Proposed</th>
                  <th>Candidate</th>
                  <th>Change</th>
                  <th>Reason given</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {(proposals.data ?? []).map((p) => (
                  <tr key={p.id}>
                    <td className="nowrap small">{formatDateTime(p.created_at)}</td>
                    <td>
                      <a href={`#/candidates/${p.candidate}`}>{p.candidate_name}</a>
                    </td>
                    <td className="small">
                      {Object.entries(p.changes)
                        .map(([f, v]) =>
                          f === 'stage'
                            ? `Stage ${stageLabel(p.previous.stage)} → ${stageLabel(v)}`
                            : f === 'append_note'
                              ? `Add note “${v}”`
                              : `${f.replaceAll('_', ' ')} → ${v}`,
                        )
                        .join(' · ')}
                    </td>
                    <td className="small muted">{p.reason || '—'}</td>
                    <td>
                      <span className={`proposal-status ${p.status}`}>{PROPOSAL_STATUS[p.status] ?? p.status}</span>
                      {p.error && <div className="small error">{p.error}</div>}
                      {p.decided_at && <div className="small muted">{formatDateTime(p.decided_at)}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {proposals.loading && !proposals.data && <Loading rows={4} />}
            {proposals.data?.length === 0 && (
              <EmptyState icon="assistant" title="No proposals">Changes the assistant suggests for you appear here.</EmptyState>
            )}
          </div>
        </>
      )}
    </>
  )
}
