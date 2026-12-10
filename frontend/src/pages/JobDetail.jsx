import { useState } from 'react'
import { api } from '../api'
import CompareView from '../components/CompareView'
import Icon from '../components/Icon'
import MatchView from '../components/MatchView'
import RankingTable from '../components/RankingTable'
import { Chip, Drawer, ErrorBanner, Loading, PageHeader, Panel, Tabs } from '../components/ui'
import { link } from '../router'
import useApi from '../useApi'

const REQ_FIELDS = ['description', 'required_skills', 'preferred_skills', 'min_experience_years', 'qualifications']

export default function JobDetail({ id, user, dataVersion, onChanged, route }) {
  const jobId = Number(id)
  const { data: job, error, loading, reload } = useApi(`/jobs/${id}/`, null, dataVersion)
  const [tab, setTab] = useState(route.query.get('tab') ?? 'ranking')
  const [pool, setPool] = useState('applicants')
  const [selected, setSelected] = useState([])
  const [explain, setExplain] = useState(null)
  const back = { href: '#/jobs', label: 'Jobs' }

  if (error) {
    return (
      <>
        <PageHeader title="Job" back={back} />
        <ErrorBanner error={error} onRetry={reload} />
      </>
    )
  }
  if (loading && !job) {
    return (
      <>
        <PageHeader title="Loading job…" back={back} />
        <Panel>
          <Loading rows={5} />
        </Panel>
      </>
    )
  }

  const canEdit = user.role === 'admin' || (user.role === 'recruiter' && job.recruiter === user.id)
  const toggle = (cid) => setSelected((s) => (s.includes(cid) ? s.filter((x) => x !== cid) : [...s, cid]))
  const hasRequirements = Boolean(job.required_skills || job.preferred_skills)

  return (
    <>
      <PageHeader
        back={back}
        title={job.title}
        subtitle={
          <>
            {[job.department, job.location].filter(Boolean).join(' · ')}
            {(job.department || job.location) && ' · '}
            Owner: {job.recruiter_name ?? 'unassigned'} · <span className={`tag ${job.status}`}>{job.status}</span>
          </>
        }
        actions={
          <a className="button" href={link('candidates', { job: job.id })}>
            {job.candidate_count} candidate(s)
          </a>
        }
      />

      <div className="req-summary">
        <div>
          <span className="eyebrow">Required</span>
          <div className="chips">
            {job.required_skills ? job.required_skills.split(',').map((s) => <Chip key={s}>{s.trim()}</Chip>) : <span className="muted small">Not set</span>}
          </div>
        </div>
        <div>
          <span className="eyebrow">Preferred</span>
          <div className="chips">
            {job.preferred_skills ? job.preferred_skills.split(',').map((s) => <Chip key={s} tone="neutral">{s.trim()}</Chip>) : <span className="muted small">Not set</span>}
          </div>
        </div>
        <div>
          <span className="eyebrow">Experience</span>
          <div>{job.min_experience_years ? `${Number(job.min_experience_years)}+ years` : <span className="muted small">Not set</span>}</div>
        </div>
        <div>
          <span className="eyebrow">Qualifications</span>
          <div className="small">{job.qualifications || <span className="muted">Not set</span>}</div>
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'ranking', label: 'Ranked candidates' },
          { value: 'requirements', label: canEdit ? 'Edit requirements' : 'Description' },
        ]}
      />

      {tab === 'ranking' && (
        <>
          {!hasRequirements && (
            <p className="note">
              <Icon name="info" size={14} /> This job has no skill requirements, so nobody can be scored yet.
              {canEdit && ' Add them under “Edit requirements”; the description analyser can suggest them.'}
            </p>
          )}
          <Panel
            title="Who fits best"
            subtitle="Scored only from evidence in each record. Tick up to 5 to compare. Click a row for the full explanation."
            actions={
              <>
                <div className="segmented" role="group" aria-label="Candidate pool">
                  <button className={pool === 'applicants' ? 'active' : ''} onClick={() => setPool('applicants')}>
                    Applicants
                  </button>
                  <button className={pool === 'all' ? 'active' : ''} onClick={() => setPool('all')}>
                    All candidates
                  </button>
                </div>
              </>
            }
            flush
          >
            <RankingTable
              jobId={jobId}
              pool={pool}
              dataVersion={dataVersion}
              selected={selected}
              onToggle={toggle}
              onOpen={(r) => setExplain(r)}
            />
          </Panel>
          {selected.length >= 2 ? (
            <Panel
              title={`Comparing ${selected.length} candidates`}
              actions={
                <button className="link small" onClick={() => setSelected([])}>
                  Clear
                </button>
              }
              flush
            >
              <CompareView jobId={jobId} ids={selected} dataVersion={dataVersion} />
            </Panel>
          ) : (
            selected.length === 1 && <p className="muted small">Tick one more to compare side by side.</p>
          )}
        </>
      )}

      {tab === 'requirements' &&
        (canEdit ? (
          <RequirementsEditor job={job} onSaved={() => { reload(); onChanged() }} />
        ) : (
          <Panel title="Description">
            <pre className="description">{job.description || 'No description yet.'}</pre>
          </Panel>
        ))}

      {explain && (
        <ExplainDrawer jobId={jobId} row={explain} dataVersion={dataVersion} onClose={() => setExplain(null)} />
      )}
    </>
  )
}

function ExplainDrawer({ jobId, row, dataVersion, onClose }) {
  const { data, error, loading } = useApi('/intelligence/match/', { job: jobId, candidate: row.candidate_id }, dataVersion)
  return (
    <Drawer title={row.name} onClose={onClose} wide>
      <p className="muted small">
        <a href={`#/candidates/${row.candidate_id}`}>Open profile</a> · Rank {row.rank}
      </p>
      <ErrorBanner error={error} />
      {loading && !data ? <Loading rows={6} /> : data && <MatchView analysis={data} />}
    </Drawer>
  )
}

function RequirementsEditor({ job, onSaved }) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(REQ_FIELDS.map((f) => [f, job[f] === null ? '' : String(job[f] ?? '')])),
  )
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [analysis, setAnalysis] = useState(null)
  const [analysing, setAnalysing] = useState(false)
  const [useLlm, setUseLlm] = useState(false)
  const set = (f) => (e) => setValues((v) => ({ ...v, [f]: e.target.value }))
  const dirty = REQ_FIELDS.some((f) => values[f] !== (job[f] === null ? '' : String(job[f] ?? '')))

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api(`/jobs/${job.id}/`, {
        method: 'PATCH',
        body: { ...values, min_experience_years: values.min_experience_years === '' ? null : values.min_experience_years },
      })
      setMessage('Saved. Rankings now use these requirements.')
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function analyse() {
    setAnalysing(true)
    setError('')
    try {
      setAnalysis(
        await api('/intelligence/analyze-job/', { method: 'POST', body: { description: values.description, use_llm: useLlm } }),
      )
    } catch (err) {
      setError(err.message)
    } finally {
      setAnalysing(false)
    }
  }

  function apply() {
    setValues((v) => ({
      ...v,
      required_skills: analysis.required_skills.map((s) => s.skill).join(', ') || v.required_skills,
      preferred_skills: analysis.preferred_skills.map((s) => s.skill).join(', ') || v.preferred_skills,
      min_experience_years: analysis.min_experience_years !== null ? String(analysis.min_experience_years) : v.min_experience_years,
      qualifications: analysis.qualifications.join('; ').slice(0, 300) || v.qualifications,
    }))
    setMessage('Suggestions copied into the form. Review them, then save.')
  }

  return (
    <div className="grid-2 align-start">
      <Panel title="Requirements" subtitle="Used for matching. Nothing changes until you save.">
        <form className="form-grid" onSubmit={save}>
          <label className="wide">
            Description
            <textarea rows={10} value={values.description} onChange={set('description')} />
          </label>
          <label className="wide">
            Required skills <span className="muted small">comma-separated</span>
            <input value={values.required_skills} onChange={set('required_skills')} />
          </label>
          <label className="wide">
            Preferred skills <span className="muted small">comma-separated</span>
            <input value={values.preferred_skills} onChange={set('preferred_skills')} />
          </label>
          <label>
            Minimum experience (years)
            <input type="number" min="0" step="0.5" value={values.min_experience_years} onChange={set('min_experience_years')} />
          </label>
          <label>
            Qualifications
            <input value={values.qualifications} onChange={set('qualifications')} />
          </label>
          {error && <p className="error wide">{error}</p>}
          {message && <p className="success wide">{message}</p>}
          <div className="row gap wide">
            <button className="primary" disabled={busy || !dirty}>
              {busy ? 'Saving…' : 'Save requirements'}
            </button>
          </div>
        </form>
      </Panel>

      <Panel
        title="Description analyser"
        subtitle="Suggests requirements from the description, each with the sentence it came from."
        actions={
          <button onClick={analyse} disabled={analysing || !values.description.trim()}>
            {analysing ? 'Analysing…' : 'Analyse description'}
          </button>
        }
      >
        <label className="check-label">
          <input type="checkbox" checked={useLlm} onChange={(e) => setUseLlm(e.target.checked)} /> Also ask the language
          model <span className="muted small">(its suggestions are kept only if found in the text)</span>
        </label>
        {!analysis && <p className="muted small">Paste or edit the description, then analyse it.</p>}
        {analysis && (
          <div className="analysis">
            {analysis.warning && <p className="note">{analysis.warning}</p>}
            {useLlm && !analysis.llm_available && (
              <p className="note">No API key is configured, so these are rule-based suggestions only.</p>
            )}
            <SuggestionList title="Required" items={analysis.required_skills} />
            <SuggestionList title="Preferred" items={analysis.preferred_skills} />
            <h3>Experience</h3>
            <p className="small">
              {analysis.min_experience_years !== null ? `${analysis.min_experience_years}+ years` : 'Not stated'}
              {analysis.experience_evidence && <span className="quote"> “{analysis.experience_evidence}”</span>}
            </p>
            {analysis.qualifications.length > 0 && (
              <>
                <h3>Qualifications</h3>
                <ul className="quote-list">
                  {analysis.qualifications.map((q) => (
                    <li key={q}>“{q}”</li>
                  ))}
                </ul>
              </>
            )}
            {analysis.other_requirements.length > 0 && (
              <>
                <h3>Other requirements</h3>
                <ul className="quote-list">
                  {analysis.other_requirements.map((q) => (
                    <li key={q}>“{q}”</li>
                  ))}
                </ul>
              </>
            )}
            {analysis.dropped?.length > 0 && (
              <details>
                <summary className="small">{analysis.dropped.length} model suggestion(s) dropped: not found in the text</summary>
                <ul className="small">
                  {analysis.dropped.map((d, i) => (
                    <li key={i}>
                      {d.value}: {d.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <button className="primary" onClick={apply}>
              Copy suggestions into the form
            </button>
          </div>
        )}
      </Panel>
    </div>
  )
}

function SuggestionList({ title, items }) {
  return (
    <>
      <h3>{title}</h3>
      {items.length === 0 ? (
        <p className="muted small">None found.</p>
      ) : (
        <ul className="suggestions-ev">
          {items.map((s) => (
            <li key={s.skill}>
              <Chip tone={s.found_by === 'llm' ? 'implied' : ''}>{s.skill}</Chip>
              <span className="quote small">“{s.evidence}”</span>
              {s.found_by === 'llm' && <span className="muted small"> (model, verified in text)</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
