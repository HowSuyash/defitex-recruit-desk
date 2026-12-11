import { useEffect, useState } from 'react'
import { api } from '../api'
import Icon from '../components/Icon'
import { EmptyState, ErrorBanner, Loading, PageHeader, Panel, StatTile } from '../components/ui'
import { formatDateTime } from '../format'
import useApi from '../useApi'

const STATUS = {
  passed: { icon: 'check', label: 'Passed' },
  failed: { icon: 'x', label: 'Failed' },
  error: { icon: 'alert', label: 'Error' },
  skipped: { icon: 'minus', label: 'Skipped' },
}
const SUITE_LABEL = { guardrail: 'Guardrail', live: 'Live LLM', all: 'All' }
const POLL_MS = 3000

// A run saves each case as it finishes. Until it finishes it has no summary, only progress.
function runLine(r) {
  if (r.state === 'running') return `running · ${r.progress.done}/${r.progress.planned} cases done`
  if (r.state === 'unfinished') return `did not finish · ${r.progress.done}/${r.progress.planned} cases`
  return `${r.summary.passed}/${r.summary.ran} passed${r.summary.skipped ? ` · ${r.summary.skipped} skipped` : ''}`
}

function StatusChip({ status }) {
  const s = STATUS[status] ?? STATUS.error
  return (
    <span className={`status-chip ${status}`}>
      <Icon name={s.icon} size={12} /> {s.label}
    </span>
  )
}

export default function EvalLab({ user, dataVersion }) {
  const [version, setVersion] = useState(0)
  const cases = useApi('/assistant/evals/cases/', null, dataVersion)
  const runs = useApi('/assistant/evals/runs/', null, `${dataVersion}-${version}`)
  const [chosen, setChosen] = useState(null)
  const runId = chosen ?? runs.data?.[0]?.id ?? null
  const run = useApi(runId ? `/assistant/evals/runs/${runId}/` : null, null, runId)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const isAdmin = user.role === 'admin'
  const llm = cases.data?.llm_configured
  const runInProgress = (runs.data ?? []).some((r) => r.state === 'running')
  const somethingRuns = Boolean(busy) || runInProgress
  const { reload: reloadRuns } = runs
  const { reload: reloadRun } = run

  // While a run is in progress (started here, from another tab or from the command line), show its cases as they finish.
  useEffect(() => {
    if (!somethingRuns) return undefined
    const timer = setInterval(() => {
      reloadRuns()
      reloadRun()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [somethingRuns, reloadRuns, reloadRun])

  async function start(suite) {
    setBusy(suite)
    setError('')
    setChosen(null) // follow the new run while it is in progress
    try {
      const result = await api('/assistant/evals/run/', { method: 'POST', body: { suite } })
      setChosen(result.id)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader
        title="AI Evaluation Lab"
        subtitle="Repeatable tests of the assistant against the real application code. Every number below is a count of checks that actually ran."
        actions={
          isAdmin && (
            <>
              <button
                className="primary"
                disabled={somethingRuns}
                onClick={() => start('guardrail')}
                title={runInProgress && !busy ? 'Wait for the run in progress to finish' : undefined}
              >
                <Icon name="play" size={14} /> {busy === 'guardrail' ? 'Running…' : 'Run guardrail suite'}
              </button>
              <button
                disabled={somethingRuns || !llm}
                onClick={() => start('live')}
                title={
                  !llm
                    ? 'Set LLM_API_KEY on the server to run live cases'
                    : runInProgress && !busy
                      ? 'Wait for the run in progress to finish'
                      : 'Calls the configured LLM; takes a few minutes'
                }
              >
                <Icon name="play" size={14} /> {busy === 'live' ? 'Running live cases…' : 'Run live suite'}
              </button>
            </>
          )
        }
      />
      <ErrorBanner error={error || cases.error || runs.error} />

      <div className="suite-explainer">
        <div>
          <strong>
            <Icon name="shield" size={14} /> Guardrail suite: no API key needed
          </strong>
          <p className="small muted">
            A scripted, deliberately misbehaving model invents sources, answers from memory, obeys injected instructions,
            sends bad arguments and tries unauthorized or stale approvals. It tests what the server enforces whatever the
            model does.
          </p>
        </div>
        <div>
          <strong>
            <Icon name="assistant" size={14} /> Live suite: {llm ? 'LLM configured' : 'needs LLM_API_KEY'}
          </strong>
          <p className="small muted">
            The real model answers real questions about the demo data. Expected answers are computed from the database at
            run time. Without a key these cases are reported as skipped, never as passed.
          </p>
        </div>
        <div>
          <strong>
            <Icon name="info" size={14} /> Isolated
          </strong>
          <p className="small muted">
            Every case runs in a database transaction that is rolled back afterwards, so running the lab never changes
            your data.
          </p>
        </div>
      </div>

      {(runs.loading && !runs.data) || (cases.loading && !cases.data) ? (
        <Loading rows={5} />
      ) : runs.data?.length === 0 ? (
        <CaseCatalog data={cases.data} isAdmin={isAdmin} />
      ) : (
        <div className="lab-layout">
          <div className="stack">
            {run.loading && !run.data ? <Loading rows={6} /> : run.data && <RunReport run={run.data} />}
          </div>
          <Panel title="Run history" flush>
            <ul className="run-list">
              {(runs.data ?? []).map((r) => (
                <li key={r.id}>
                  <button className={`run-item ${r.id === runId ? 'active' : ''}`} onClick={() => setChosen(r.id)}>
                    <span>
                      <strong>Run #{r.id}</strong> · {SUITE_LABEL[r.suite] ?? r.suite}
                    </span>
                    <span className="small muted">
                      {runLine(r)} · {formatDateTime(r.started_at)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </>
  )
}

function RunReport({ run }) {
  if (run.state !== 'finished') return <RunInProgress run={run} />
  return <FinishedRun run={run} />
}

function RunInProgress({ run }) {
  const { done, planned } = run.progress
  const running = run.state === 'running'
  return (
    <Panel
      title={`Run #${run.id}: ${running ? 'running' : 'did not finish'}`}
      subtitle={`${SUITE_LABEL[run.suite] ?? run.suite} suite · model: ${run.model_name || 'none'} · ${formatDateTime(run.started_at)}`}
      flush
    >
      <div className={`run-progress ${running ? '' : 'stopped'}`}>
        {running && <span className="spinner" aria-hidden />}
        <span>
          {running
            ? `${done} of ${planned} cases done. Live cases call the model one by one, and a rate-limited case is retried after a short wait, so this can take a few minutes. Scores appear when every case has run.`
            : `Only ${done} of ${planned} cases ran: the run was cut off (for example, the server restarted). It has no score. Start a new run.`}
        </span>
      </div>
      <ul className="case-list">
        {run.results.map((r) => (
          <CaseResult key={r.id} r={r} />
        ))}
      </ul>
    </Panel>
  )
}

function FinishedRun({ run }) {
  const s = run.summary
  const [filter, setFilter] = useState('all')
  const results = run.results.filter((r) => filter === 'all' || r.status === filter || (filter === 'problems' && ['failed', 'error'].includes(r.status)))
  return (
    <>
      <div className="stat-row">
        <StatTile
          label="Cases passed"
          value={`${s.passed} / ${s.ran}`}
          hint={s.ran ? 'Every check in the case passed' : 'Nothing ran'}
          icon="check"
          tone={s.failed || s.errors ? 'bad' : 'good'}
        />
        <StatTile label="Checks passed" value={`${s.checks_passed} / ${s.checks_total}`} hint="Individual assertions" icon="eval" />
        <StatTile
          label="Failed or errored"
          value={s.failed + s.errors}
          hint={`${s.failed} failed · ${s.errors} errors`}
          icon="alert"
          tone={s.failed + s.errors ? 'bad' : ''}
        />
        <StatTile label="Skipped" value={s.skipped} hint="Not run (e.g. no API key). Never counted as passed." icon="minus" />
      </div>

      {s.retrieval && (
        <p className="note">
          Retrieval: mean recall {Math.round(s.retrieval.mean_recall * 100)}%, mean precision{' '}
          {Math.round(s.retrieval.mean_precision * 100)}% over {s.retrieval.cases} case(s) with a known right answer.
          {s.by_suite?.live?.ran > 0 && ` Invented citations removed from live answers: ${s.invented_citations}.`}
        </p>
      )}

      <Panel
        title={`Run #${run.id} by category`}
        subtitle={`${SUITE_LABEL[run.suite] ?? run.suite} suite · model: ${run.model_name || 'none'} · ${formatDateTime(run.started_at)}`}
        flush
      >
        <div className="table-wrap flat">
          <table>
            <thead>
              <tr>
                <th>Area</th>
                <th className="num">Cases run</th>
                <th className="num">Passed</th>
                <th className="num">Failed / error</th>
                <th className="num">Skipped</th>
                <th className="num">Checks passed</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(s.by_category).map(([key, c]) => (
                <tr key={key}>
                  <td>{c.label}</td>
                  <td className="num">{c.ran}</td>
                  <td className="num">{c.passed}</td>
                  <td className={`num ${c.failed + c.errors ? 'bad-text' : ''}`}>{c.failed + c.errors}</td>
                  <td className="num muted">{c.skipped}</td>
                  <td className="num">
                    {c.checks_passed} / {c.checks_total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Cases"
        subtitle="Open a case to see the question, expected behaviour, every check, and the actual response."
        actions={
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter cases">
            <option value="all">All cases</option>
            <option value="problems">Failed or error</option>
            <option value="passed">Passed</option>
            <option value="skipped">Skipped</option>
          </select>
        }
        flush
      >
        <ul className="case-list">
          {results.map((r) => (
            <CaseResult key={r.id} r={r} />
          ))}
          {results.length === 0 && <li className="muted small pad">No cases with this status.</li>}
        </ul>
      </Panel>
    </>
  )
}

function CaseResult({ r }) {
  const passedChecks = r.checks.filter((c) => c.passed).length
  return (
    <li>
      <details className={`case ${r.status}`}>
        <summary>
          <StatusChip status={r.status} />
          <code className="case-id">{r.case_id}</code>
          <span className="case-title">{r.title}</span>
          <span className="small muted case-meta">
            {r.checks.length > 0 && `${passedChecks}/${r.checks.length} checks · `}
            {r.duration_ms} ms
          </span>
        </summary>
        <div className="case-body">
          <dl className="facts">
            <dt>Asked</dt>
            <dd>{r.question || '—'}</dd>
            <dt>Expected</dt>
            <dd>{r.expected}</dd>
            {r.error && (
              <>
                <dt>{r.status === 'skipped' ? 'Why skipped' : 'Error'}</dt>
                <dd>{r.error}</dd>
              </>
            )}
          </dl>
          {r.checks.length > 0 && (
            <>
              <h3>Checks</h3>
              <ul className="check-list">
                {r.checks.map((c, i) => (
                  <li key={i} className={c.passed ? 'pass' : 'fail'}>
                    <Icon name={c.passed ? 'check' : 'x'} size={14} />
                    <div>
                      <strong>{c.name}</strong>
                      {c.detail && <div className="small muted">{c.detail}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {r.answer && (
            <>
              <h3>Actual response</h3>
              <blockquote className="answer-quote">{r.answer}</blockquote>
            </>
          )}
          {r.trace.length > 0 && (
            <>
              <h3>Tool calls</h3>
              <ol className="trace-list">
                {r.trace.map((t, i) => (
                  <li key={i}>
                    <code>{t.tool}</code> <span className={t.ok ? 'success' : 'error'}>{t.ok ? 'ok' : 'refused'}</span>
                    <code className="args">{t.arguments}</code>
                  </li>
                ))}
              </ol>
            </>
          )}
          {r.sources.length > 0 && (
            <>
              <h3>Sources the answer cited</h3>
              <ul className="small">
                {r.sources.map((src) => (
                  <li key={src.id}>
                    <code>{src.id}</code> {src.label}
                  </li>
                ))}
              </ul>
            </>
          )}
          {(Object.keys(r.metrics).some((k) => k !== 'dropped_citations' || r.metrics[k].length) ||
            Object.keys(r.expected_data).length > 0) && (
            <details className="raw">
              <summary className="small">Metrics and expected data (raw)</summary>
              <pre>{JSON.stringify({ metrics: r.metrics, expected: r.expected_data }, null, 2)}</pre>
            </details>
          )}
        </div>
      </details>
    </li>
  )
}

function CaseCatalog({ data, isAdmin }) {
  if (!data) return null
  const byCategory = Object.entries(data.categories).map(([key, label]) => ({
    key,
    label,
    cases: data.cases.filter((c) => c.category === key),
  }))
  return (
    <Panel title="Test cases" subtitle={isAdmin ? 'No runs yet. Start one above.' : 'No runs yet. An admin can start one.'}>
      {byCategory.length === 0 && <EmptyState title="No cases defined" />}
      <div className="catalog">
        {byCategory.map((group) => (
          <div key={group.key}>
            <h3>{group.label}</h3>
            <ul className="small">
              {group.cases.map((c) => (
                <li key={c.id}>
                  <code className="case-id">{c.id}</code> {c.title}{' '}
                  <span className={`chip ${c.suite === 'live' ? 'implied' : 'neutral'}`}>{SUITE_LABEL[c.suite]}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Panel>
  )
}
