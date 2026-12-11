import { useEffect, useState } from 'react'
import { api } from '../api'
import { useFeedback } from '../components/feedbackContext'
import Icon from '../components/Icon'
import { EmptyState, ErrorBanner, Loading, PageHeader, Panel, Segmented, Skeleton } from '../components/ui'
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
  if (r.state === 'running') return `${r.progress.done}/${r.progress.planned} done`
  if (r.state === 'unfinished') return `cut off at ${r.progress.done}/${r.progress.planned}`
  return `${r.summary.passed}/${r.summary.ran} passed${r.summary.skipped ? ` · ${r.summary.skipped} skipped` : ''}`
}

function runTone(r) {
  if (r.state === 'running') return 'live'
  if (r.state === 'unfinished') return 'warn'
  return r.summary.failed + r.summary.errors > 0 ? 'danger' : r.summary.ran ? 'ok' : ''
}

function StatusChip({ status }) {
  const s = STATUS[status] ?? STATUS.error
  return (
    <span className={`status-chip ${status}`}>
      <Icon name={s.icon} size={11} strokeWidth={2.5} /> {s.label}
    </span>
  )
}

/* One cell per case, in run order: the whole run at a glance. Hover shows the case. */
function CaseStrip({ results, planned }) {
  const empty = Math.max(0, (planned ?? results.length) - results.length)
  return (
    <div className="case-strip" role="img" aria-label={`${results.filter((r) => r.status === 'passed').length} of ${results.length} cases passed`}>
      {results.map((r) => (
        <span key={r.id} className={`cs-cell ${r.status}`} data-tip={`${r.case_id} · ${STATUS[r.status]?.label ?? r.status}`} />
      ))}
      {Array.from({ length: empty }, (_, i) => (
        <span key={`p-${i}`} className="cs-cell pending" />
      ))}
    </div>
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
  const { toast } = useFeedback()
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
      if (result.summary) {
        toast(`${result.summary.passed} of ${result.summary.ran} cases passed.`, {
          title: `Run #${result.id} finished`,
          tone: result.summary.failed + result.summary.errors ? 'error' : 'success',
        })
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(null)
    }
  }

  const counts = (cases.data?.cases ?? []).reduce((acc, c) => ({ ...acc, [c.suite]: (acc[c.suite] ?? 0) + 1 }), {})

  return (
    <>
      <PageHeader
        title="AI Evaluation Lab"
        subtitle="Repeatable tests of the assistant against the real application code. Every number here is a count of checks that actually ran."
        actions={
          isAdmin ? (
            <>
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
                {busy === 'live' ? <Icon name="loader" size={14} className="spin" /> : <Icon name="play" size={14} />}
                {busy === 'live' ? 'Running live cases…' : 'Run live suite'}
              </button>
              <button
                className="primary"
                disabled={somethingRuns}
                onClick={() => start('guardrail')}
                title={runInProgress && !busy ? 'Wait for the run in progress to finish' : undefined}
              >
                {busy === 'guardrail' ? <Icon name="loader" size={14} className="spin" /> : <Icon name="play" size={14} />}
                {busy === 'guardrail' ? 'Running…' : 'Run guardrail suite'}
              </button>
            </>
          ) : (
            <span className="chip outline lg">
              <Icon name="lock" size={12} /> Only an admin can start runs
            </span>
          )
        }
      />
      <ErrorBanner error={error || cases.error || runs.error} />

      <div className="suites">
        <div className="suite">
          <div className="suite-top">
            <span className="suite-icon">
              <Icon name="shield" size={16} />
            </span>
            <div className="grow">
              <strong>Guardrail suite</strong>
              <span className="suite-sub">No API key needed{counts.guardrail ? ` · ${counts.guardrail} cases` : ''}</span>
            </div>
            <span className="status ok">Ready</span>
          </div>
          <p>
            A scripted, deliberately misbehaving model invents sources, answers from memory, obeys injected instructions, sends bad arguments
            and tries unauthorized or stale approvals. It tests what the server enforces whatever the model does.
          </p>
        </div>
        <div className="suite">
          <div className="suite-top">
            <span className="suite-icon">
              <Icon name="bot" size={16} />
            </span>
            <div className="grow">
              <strong>Live suite</strong>
              <span className="suite-sub">Real model{counts.live ? ` · ${counts.live} cases` : ''}</span>
            </div>
            {cases.data && <span className={`status ${llm ? 'ok' : 'warn'}`}>{llm ? 'LLM configured' : 'Needs LLM_API_KEY'}</span>}
          </div>
          <p>
            The real model answers real questions about the demo data. Expected answers are computed from the database at run time. Without a
            key these cases are reported as skipped, never as passed.
          </p>
        </div>
        <div className="suite">
          <div className="suite-top">
            <span className="suite-icon">
              <Icon name="database" size={16} />
            </span>
            <div className="grow">
              <strong>Isolated</strong>
              <span className="suite-sub">Rolled back after every case</span>
            </div>
          </div>
          <p>Every case runs in a database transaction that is rolled back afterwards, so running the lab never changes your data.</p>
        </div>
      </div>

      {(runs.loading && !runs.data) || (cases.loading && !cases.data) ? (
        <div className="lab-layout">
          <div className="panel">
            <Loading rows={6} />
          </div>
          <div className="panel">
            <Loading rows={4} />
          </div>
        </div>
      ) : runs.data?.length === 0 ? (
        <CaseCatalog data={cases.data} isAdmin={isAdmin} />
      ) : (
        <div className="lab-layout">
          <div className="stack">
            {run.loading && !run.data ? (
              <div className="run-console">
                <Skeleton width="40%" height={16} />
              </div>
            ) : (
              run.data && <RunReport run={run.data} />
            )}
          </div>
          <aside className="run-history">
            <div className="rh-head">
              <Icon name="history" size={14} /> Run history
              <span className="muted xsmall push">{runs.data?.length ?? 0} runs</span>
            </div>
            <ul>
              {(runs.data ?? []).map((r) => (
                <li key={r.id}>
                  <button className={`run-item ${r.id === runId ? 'active' : ''}`} onClick={() => setChosen(r.id)}>
                    <span className={`status ${runTone(r)}`} />
                    <span className="grow">
                      <span className="ri-top">
                        <span className="mono strong">#{r.id}</span>
                        <span className="ri-suite">{SUITE_LABEL[r.suite] ?? r.suite}</span>
                      </span>
                      <span className="ri-line">
                        {runLine(r)} · {formatDateTime(r.started_at)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      )}
    </>
  )
}

function RunConsole({ run, children }) {
  return (
    <section className="run-console">
      <div className="rc-line">
        <span className="rc-prompt">$</span>
        <span className="mono">
          run <strong>#{run.id}</strong> --suite {run.suite}
        </span>
        <span className="rc-model mono">model: {run.model_name || 'none'}</span>
      </div>
      <div className="rc-sub mono">started {formatDateTime(run.started_at)}</div>
      {children}
    </section>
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
    <>
      <RunConsole run={run}>
        <div className="rc-progress">
          <div className="rc-progress-top">
            <span className={`status ${running ? 'live' : 'warn'}`}>{running ? 'Running' : 'Did not finish'}</span>
            <span className="mono">
              {done}/{planned} cases
            </span>
          </div>
          <div className="progress dark">
            <span style={{ width: `${(done / Math.max(1, planned)) * 100}%` }} />
          </div>
          <CaseStrip results={run.results} planned={planned} />
          <p className="rc-note">
            {running
              ? 'Live cases call the model one by one, and a rate-limited case is retried after a short wait, so this can take a few minutes. Scores appear when every case has run.'
              : `Only ${done} of ${planned} cases ran: the run was cut off (for example, the server restarted). It has no score. Start a new run.`}
          </p>
        </div>
      </RunConsole>
      <Panel title="Cases so far" icon="list" flush>
        <ul className="case-list">
          {run.results.map((r) => (
            <CaseResult key={r.id} r={r} />
          ))}
          {run.results.length === 0 && <li className="muted small pad">The first case is still running.</li>}
        </ul>
      </Panel>
    </>
  )
}

function FinishedRun({ run }) {
  const s = run.summary
  const [filter, setFilter] = useState('all')
  const problems = s.failed + s.errors
  const results = run.results.filter(
    (r) => filter === 'all' || r.status === filter || (filter === 'problems' && ['failed', 'error'].includes(r.status)),
  )
  return (
    <>
      <RunConsole run={run}>
        <div className="rc-metrics">
          <div>
            <span className="rc-label">Cases passed</span>
            <strong className={problems ? 'bad' : s.ran ? 'good' : ''}>
              {s.passed}
              <span>/{s.ran}</span>
            </strong>
          </div>
          <div>
            <span className="rc-label">Checks passed</span>
            <strong>
              {s.checks_passed}
              <span>/{s.checks_total}</span>
            </strong>
          </div>
          <div>
            <span className="rc-label">Failed · error</span>
            <strong className={problems ? 'bad' : ''}>
              {s.failed}
              <span> · </span>
              {s.errors}
            </strong>
          </div>
          <div>
            <span className="rc-label">Skipped</span>
            <strong>{s.skipped}</strong>
          </div>
        </div>
        <CaseStrip results={run.results} />
        {s.skipped > 0 && <p className="rc-note">Skipped cases did not run (for example, no API key) and are never counted as passed.</p>}
        {s.retrieval && (
          <p className="rc-note">
            Retrieval: mean recall {Math.round(s.retrieval.mean_recall * 100)}%, mean precision {Math.round(s.retrieval.mean_precision * 100)}%
            over {s.retrieval.cases} case(s) with a known right answer.
            {s.by_suite?.live?.ran > 0 && ` Invented citations removed from live answers: ${s.invented_citations}.`}
          </p>
        )}
      </RunConsole>

      <Panel title="By area" icon="layers" subtitle={`${SUITE_LABEL[run.suite] ?? run.suite} suite`} flush>
        <div className="table-wrap bare">
          <table className="area-table">
            <thead>
              <tr>
                <th>Area</th>
                <th>Pass rate</th>
                <th className="num">Run</th>
                <th className="num">Failed / error</th>
                <th className="num">Skipped</th>
                <th className="num">Checks</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(s.by_category).map(([key, c]) => (
                <tr key={key}>
                  <td className="strong">{c.label}</td>
                  <td>
                    {c.ran ? (
                      <span className="area-bar" title={`${c.passed} of ${c.ran} passed`}>
                        <span className="ab-track">
                          <span className={`ab-fill ${c.failed + c.errors ? 'bad' : ''}`} style={{ width: `${(c.passed / c.ran) * 100}%` }} />
                        </span>
                        <span className="mono xsmall">
                          {c.passed}/{c.ran}
                        </span>
                      </span>
                    ) : (
                      <span className="muted xsmall">not run</span>
                    )}
                  </td>
                  <td className="num">{c.ran}</td>
                  <td className={`num ${c.failed + c.errors ? 'error strong' : 'muted'}`}>{c.failed + c.errors}</td>
                  <td className="num muted">{c.skipped}</td>
                  <td className="num mono xsmall">
                    {c.checks_passed}/{c.checks_total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Cases"
        icon="list"
        subtitle="Open a case for the question, the expected behaviour, every check, and the actual response."
        actions={
          <Segmented
            label="Filter cases"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: `All ${run.results.length}` },
              { value: 'problems', label: `Problems ${problems}` },
              { value: 'passed', label: 'Passed' },
              { value: 'skipped', label: 'Skipped' },
            ]}
          />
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
          <Icon name="chevron-right" size={14} className="case-caret" />
          <StatusChip status={r.status} />
          <code className="case-id">{r.case_id}</code>
          <span className="case-title">{r.title}</span>
          <span className="case-meta">
            {r.checks.length > 0 && (
              <span className={passedChecks === r.checks.length ? '' : 'error'}>
                {passedChecks}/{r.checks.length} checks
              </span>
            )}
            <span>{r.duration_ms} ms</span>
          </span>
        </summary>
        <div className="case-body">
          <dl className="case-facts">
            <dt>Asked</dt>
            <dd>{r.question || '—'}</dd>
            <dt>Expected</dt>
            <dd>{r.expected}</dd>
            {r.error && (
              <>
                <dt>{r.status === 'skipped' ? 'Why skipped' : 'Error'}</dt>
                <dd className={r.status === 'skipped' ? '' : 'error'}>{r.error}</dd>
              </>
            )}
          </dl>
          {r.checks.length > 0 && (
            <>
              <h3 className="sub-heading">Checks</h3>
              <ul className="check-list">
                {r.checks.map((c, i) => (
                  <li key={i} className={c.passed ? 'pass' : 'fail'}>
                    <span className="cl-mark">
                      <Icon name={c.passed ? 'check' : 'x'} size={11} strokeWidth={2.5} />
                    </span>
                    <div>
                      <strong>{c.name}</strong>
                      {c.detail && <div className="xsmall muted">{c.detail}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {r.answer && (
            <>
              <h3 className="sub-heading">Actual response</h3>
              <blockquote className="answer-quote">{r.answer}</blockquote>
            </>
          )}
          {r.trace.length > 0 && (
            <>
              <h3 className="sub-heading">Tool calls</h3>
              <ol className="trace">
                {r.trace.map((t, i) => (
                  <li key={i}>
                    <span className="trace-n">{i + 1}</span>
                    <span className="trace-tool">{t.tool}</span>
                    <span className={t.ok ? 'trace-ok' : 'trace-bad'}>{t.ok ? 'ok' : 'refused'}</span>
                    <span className="trace-args">{t.arguments}</span>
                  </li>
                ))}
              </ol>
            </>
          )}
          {r.sources.length > 0 && (
            <>
              <h3 className="sub-heading">Sources the answer cited</h3>
              <ul className="cited">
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
              <summary>Metrics and expected data (raw JSON)</summary>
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
    <Panel title="Test cases" icon="list" subtitle={isAdmin ? 'No runs yet. Start one above.' : 'No runs yet. An admin can start one.'}>
      {byCategory.length === 0 && <EmptyState title="No cases defined" />}
      <div className="catalog">
        {byCategory.map((group) => (
          <div key={group.key}>
            <h3 className="sub-heading">{group.label}</h3>
            <ul>
              {group.cases.map((c) => (
                <li key={c.id}>
                  <code className="case-id">{c.id}</code>
                  <span className="grow">{c.title}</span>
                  <span className={`chip ${c.suite === 'live' ? 'accent' : 'neutral'}`}>{SUITE_LABEL[c.suite]}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Panel>
  )
}
