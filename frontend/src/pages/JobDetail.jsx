import { useState } from 'react'
import { api } from '../api'
import CompareView from '../components/CompareView'
import { useFeedback } from '../components/feedbackContext'
import Icon from '../components/Icon'
import MatchView from '../components/MatchView'
import RankingTable from '../components/RankingTable'
import { Avatar, Banner, Chip, Drawer, ErrorBanner, Loading, Panel, Segmented, Skeleton, Tabs } from '../components/ui'
import { link } from '../router'
import useApi from '../useApi'

const REQ_FIELDS = ['description', 'required_skills', 'preferred_skills', 'min_experience_years', 'qualifications']

const skillsOf = (text) =>
  (text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export default function JobDetail({ id, user, dataVersion, onChanged, route }) {
  const jobId = Number(id)
  const { data: job, error, loading, reload } = useApi(`/jobs/${id}/`, null, dataVersion)
  const [tab, setTab] = useState(route.query.get('tab') ?? 'ranking')
  const [pool, setPool] = useState('applicants')
  const [selected, setSelected] = useState([])
  const [comparing, setComparing] = useState(false)
  const [explain, setExplain] = useState(null)
  const back = (
    <a className="back-link" href="#/jobs">
      <Icon name="back" size={14} /> Jobs
    </a>
  )

  if (error) {
    return (
      <>
        {back}
        <ErrorBanner error={error} onRetry={reload} />
      </>
    )
  }
  if (loading && !job) {
    return (
      <>
        {back}
        <div className="panel job-hero">
          <Skeleton width="35%" height={22} />
          <Skeleton width="55%" className="mt" />
        </div>
        <div className="panel">
          <Loading rows={5} />
        </div>
      </>
    )
  }

  const canEdit = user.role === 'admin' || (user.role === 'recruiter' && job.recruiter === user.id)
  const toggle = (cid) => setSelected((s) => (s.includes(cid) ? s.filter((x) => x !== cid) : [...s, cid]))
  const required = skillsOf(job.required_skills)
  const preferred = skillsOf(job.preferred_skills)
  const hasRequirements = Boolean(required.length || preferred.length)

  return (
    <>
      {back}
      <section className="panel job-hero">
        <div className="jh-top">
          <span className="jh-icon">
            <Icon name="jobs" size={20} />
          </span>
          <div className="grow">
            <div className="row gap-sm wrap">
              <h1>{job.title}</h1>
              <span className={`status ${job.status}`}>{job.status === 'open' ? 'Hiring' : 'Closed'}</span>
            </div>
            <div className="jh-meta">
              {job.department && (
                <span>
                  <Icon name="department" size={14} /> {job.department}
                </span>
              )}
              {job.location && (
                <span>
                  <Icon name="location" size={14} /> {job.location}
                </span>
              )}
              <span>
                {job.recruiter_name ? (
                  <>
                    <Avatar name={job.recruiter_name} size="xs" /> Owned by <span className="cap strong">{job.recruiter_name}</span>
                  </>
                ) : (
                  'No owner yet'
                )}
              </span>
            </div>
          </div>
          <div className="row gap-sm wrap">
            <a className="button-link" href={link('candidates', { job: job.id })}>
              <Icon name="candidates" size={15} /> {job.candidate_count} applicant{job.candidate_count === 1 ? '' : 's'}
            </a>
            <a className="button-link" href={link('intelligence', { job: job.id })}>
              <Icon name="intelligence" size={15} /> Intelligence
            </a>
          </div>
        </div>

        <div className="req-band">
          <div>
            <span className="eyebrow">Required skills</span>
            <div className="chips">
              {required.length ? required.map((s) => <span key={s} className="skill">{s}</span>) : <span className="muted small">Not set</span>}
            </div>
          </div>
          <div>
            <span className="eyebrow">Preferred</span>
            <div className="chips">
              {preferred.length ? (
                preferred.map((s) => (
                  <span key={s} className="skill pref">
                    {s}
                  </span>
                ))
              ) : (
                <span className="muted small">Not set</span>
              )}
            </div>
          </div>
          <div>
            <span className="eyebrow">Experience</span>
            <div className="req-value">{job.min_experience_years ? `${Number(job.min_experience_years)}+ years` : <span className="muted small">Not set</span>}</div>
          </div>
          <div>
            <span className="eyebrow">Qualifications</span>
            <div className="small req-value">{job.qualifications || <span className="muted">Not set</span>}</div>
          </div>
        </div>
      </section>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'ranking', label: 'Ranked candidates', icon: 'target' },
          { value: 'requirements', label: canEdit ? 'Description & requirements' : 'Description', icon: 'file' },
        ]}
      />

      {tab === 'ranking' && (
        <>
          {!hasRequirements && (
            <Banner tone="warn">
              This job has no skill requirements, so nobody can be scored yet.
              {canEdit && ' Add them under “Description & requirements”; the analyser can suggest them from the description.'}
            </Banner>
          )}
          <Panel
            title="Who fits best"
            subtitle="Scored only from evidence in each record. Tick up to 5 to compare; click a row for the full explanation."
            actions={
              <Segmented
                label="Candidate pool"
                value={pool}
                onChange={setPool}
                options={[
                  { value: 'applicants', label: 'Applicants' },
                  { value: 'all', label: 'All candidates' },
                ]}
              />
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
        </>
      )}

      {tab === 'requirements' &&
        (canEdit ? (
          <RequirementsEditor
            job={job}
            onSaved={() => {
              reload()
              onChanged()
            }}
          />
        ) : (
          <Panel title="Description" icon="file">
            <pre className="description">{job.description || 'No description yet.'}</pre>
          </Panel>
        ))}

      {selected.length > 0 && tab === 'ranking' && (
        <div className="selection-tray" role="region" aria-label="Selected for comparison">
          <span className="tray-count">{selected.length}</span>
          <span className="tray-text">
            {selected.length === 1 ? 'Select one more to compare' : `${selected.length} candidates selected`}
            <span className="muted"> · up to 5</span>
          </span>
          <button className="ghost sm tray-clear" onClick={() => setSelected([])}>
            Clear
          </button>
          <button className="primary sm" disabled={selected.length < 2} onClick={() => setComparing(true)}>
            <Icon name="compare" size={14} /> Compare
          </button>
        </div>
      )}

      {comparing && selected.length >= 2 && (
        <Drawer
          title={`Comparing ${selected.length} candidates`}
          subtitle={`For ${job.title}. One column per candidate, one row per requirement.`}
          size="xwide"
          onClose={() => setComparing(false)}
        >
          <CompareView jobId={jobId} ids={selected} dataVersion={dataVersion} />
        </Drawer>
      )}

      {explain && <ExplainDrawer jobId={jobId} row={explain} dataVersion={dataVersion} onClose={() => setExplain(null)} />}
    </>
  )
}

function ExplainDrawer({ jobId, row, dataVersion, onClose }) {
  const { data, error, loading } = useApi('/intelligence/match/', { job: jobId, candidate: row.candidate_id }, dataVersion)
  return (
    <Drawer
      title={row.name}
      subtitle={`Ranked #${row.rank} for this job`}
      onClose={onClose}
      wide
      footer={
        <a className="button-link" href={`#/candidates/${row.candidate_id}`}>
          <Icon name="external" size={14} /> Open profile
        </a>
      }
    >
      <ErrorBanner error={error} />
      {loading && !data ? <Loading rows={6} /> : data && <MatchView analysis={data} />}
    </Drawer>
  )
}

function RequirementsEditor({ job, onSaved }) {
  const { toast } = useFeedback()
  const [values, setValues] = useState(() =>
    Object.fromEntries(REQ_FIELDS.map((f) => [f, job[f] === null ? '' : String(job[f] ?? '')])),
  )
  const [busy, setBusy] = useState(false)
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
    try {
      await api(`/jobs/${job.id}/`, {
        method: 'PATCH',
        body: { ...values, min_experience_years: values.min_experience_years === '' ? null : values.min_experience_years },
      })
      toast('Rankings now use these requirements.', { title: 'Requirements saved' })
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
      setAnalysis(await api('/intelligence/analyze-job/', { method: 'POST', body: { description: values.description, use_llm: useLlm } }))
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
    toast('Suggestions copied into the form. Review them, then save.', { tone: 'info' })
  }

  return (
    <div className="req-editor">
      <Panel title="Requirements" icon="edit" subtitle="Used for matching. Nothing changes until you save.">
        <form className="form-grid" onSubmit={save}>
          <label className="wide">
            Description
            <textarea rows={10} value={values.description} onChange={set('description')} />
          </label>
          <label className="wide">
            Required skills
            <input value={values.required_skills} onChange={set('required_skills')} placeholder="Python, Django, PostgreSQL" />
            <span className="hint">Comma-separated</span>
          </label>
          <label className="wide">
            Preferred skills
            <input value={values.preferred_skills} onChange={set('preferred_skills')} />
            <span className="hint">Comma-separated</span>
          </label>
          <label>
            Minimum experience (years)
            <input type="number" min="0" step="0.5" value={values.min_experience_years} onChange={set('min_experience_years')} />
          </label>
          <label>
            Qualifications
            <input value={values.qualifications} onChange={set('qualifications')} />
          </label>
          {error && <p className="error wide small">{error}</p>}
          <div className="form-actions">
            {dirty && <span className="muted small push-left">Unsaved changes</span>}
            <button className="primary" disabled={busy || !dirty}>
              {busy ? 'Saving…' : 'Save requirements'}
            </button>
          </div>
        </form>
      </Panel>

      <Panel
        title="Description analyser"
        icon="intelligence"
        subtitle="Suggests requirements from the description, each with the sentence it came from."
        className="analyser"
      >
        <div className="row gap wrap analyser-controls">
          <label className="check">
            <input type="checkbox" checked={useLlm} onChange={(e) => setUseLlm(e.target.checked)} /> Also ask the language model
          </label>
          <button className="subtle push" onClick={analyse} disabled={analysing || !values.description.trim()}>
            {analysing ? <Icon name="loader" size={14} className="spin" /> : <Icon name="zap" size={14} />}
            {analysing ? 'Analysing…' : 'Analyse description'}
          </button>
        </div>
        <p className="hint">Model suggestions are kept only if they are found in the text.</p>
        {!analysis && !analysing && (
          <div className="analyser-empty">
            <Icon name="quote" size={18} />
            <span>Edit the description, then analyse it to get evidence-backed suggestions.</span>
          </div>
        )}
        {analysing && !analysis && <Loading rows={5} />}
        {analysis && (
          <div className="analysis">
            {analysis.warning && <Banner tone="warn">{analysis.warning}</Banner>}
            {useLlm && !analysis.llm_available && (
              <Banner tone="info">No API key is configured, so these are rule-based suggestions only.</Banner>
            )}
            <SuggestionList title="Required" items={analysis.required_skills} />
            <SuggestionList title="Preferred" items={analysis.preferred_skills} />
            <h3 className="sub-heading">Experience</h3>
            <p className="small">
              {analysis.min_experience_years !== null ? `${analysis.min_experience_years}+ years` : 'Not stated'}
              {analysis.experience_evidence && <span className="quote"> “{analysis.experience_evidence}”</span>}
            </p>
            {analysis.qualifications.length > 0 && (
              <>
                <h3 className="sub-heading">Qualifications</h3>
                <ul className="quote-list">
                  {analysis.qualifications.map((q) => (
                    <li key={q}>“{q}”</li>
                  ))}
                </ul>
              </>
            )}
            {analysis.other_requirements.length > 0 && (
              <>
                <h3 className="sub-heading">Other requirements</h3>
                <ul className="quote-list">
                  {analysis.other_requirements.map((q) => (
                    <li key={q}>“{q}”</li>
                  ))}
                </ul>
              </>
            )}
            {analysis.dropped?.length > 0 && (
              <details className="hist-details">
                <summary>{analysis.dropped.length} model suggestion(s) dropped: not found in the text</summary>
                <ul>
                  {analysis.dropped.map((d, i) => (
                    <li key={i}>
                      {d.value}: {d.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <button className="primary" onClick={apply}>
              <Icon name="copy" size={14} /> Copy suggestions into the form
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
      <h3 className="sub-heading">{title}</h3>
      {items.length === 0 ? (
        <p className="muted small">None found.</p>
      ) : (
        <ul className="suggestions-ev">
          {items.map((s) => (
            <li key={s.skill}>
              <Chip tone={s.found_by === 'llm' ? 'implied' : 'accent'}>{s.skill}</Chip>
              <span className="quote small">“{s.evidence}”</span>
              {s.found_by === 'llm' && <span className="xsmall muted"> model, verified in text</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
