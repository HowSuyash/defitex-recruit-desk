import { useState } from 'react'
import { api } from '../api'
import Icon from '../components/Icon'
import StageBadge from '../components/StageBadge'
import { Chip, EmptyState, ErrorBanner, Loading, PageHeader, Panel, ScoreMeter } from '../components/ui'
import { navigate } from '../router'
import useApi from '../useApi'

const FIELDS = [
  { key: 'full_name', label: 'Full name', wide: true },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'location', label: 'Location' },
  { key: 'experience_years', label: 'Experience (years)', type: 'number' },
  { key: 'notice_period_days', label: 'Notice period (days)', type: 'number' },
  { key: 'education', label: 'Education', wide: true },
  { key: 'skills', label: 'Skills', wide: true },
]

export default function Resumes({ user, dataVersion, onChanged }) {
  const jobs = useApi('/jobs/', null, dataVersion)
  const [file, setFile] = useState(null)
  const [pasted, setPasted] = useState('')
  const [useLlm, setUseLlm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  async function parse(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setResult(null)
    const form = new FormData()
    if (file) form.append('file', file)
    else form.append('text', pasted)
    form.append('use_llm', useLlm ? 'true' : 'false')
    try {
      setResult(await api('/intelligence/resume/parse/', { method: 'POST', form }))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (user.role === 'viewer') {
    return (
      <>
        <PageHeader title="Resume processing" />
        <EmptyState icon="shield" title="Read-only role">Only admins and recruiters can add candidates.</EmptyState>
      </>
    )
  }

  const addableJobs = (jobs.data ?? []).filter((j) => user.role === 'admin' || j.recruiter === user.id)

  return (
    <>
      <PageHeader
        title="Resume processing"
        subtitle="Upload a resume to draft a candidate. You review every extracted value, with the line it came from, before anything is saved."
      />

      <Panel>
        <form className="resume-upload" onSubmit={parse}>
          <label className="dropzone">
            <Icon name="upload" size={22} />
            <span>
              <strong>{file ? file.name : 'Choose a PDF, DOCX or TXT resume'}</strong>
              <span className="small muted block">Up to 5 MB. Try the files in sample_data/resumes.</span>
            </span>
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md"
              onChange={(e) => {
                setFile(e.target.files[0] ?? null)
                setResult(null)
              }}
            />
          </label>
          {!file && (
            <textarea rows={3} placeholder="…or paste resume text here" value={pasted} onChange={(e) => setPasted(e.target.value)} />
          )}
          <div className="row gap">
            <button className="primary" disabled={busy || (!file && !pasted.trim())}>
              {busy ? 'Reading…' : 'Extract details'}
            </button>
            <label className="check-label">
              <input type="checkbox" checked={useLlm} onChange={(e) => setUseLlm(e.target.checked)} /> Also ask the language
              model to fill gaps <span className="muted small">(values kept only if found in the resume)</span>
            </label>
            {file && (
              <button type="button" className="link small" onClick={() => { setFile(null); setResult(null) }}>
                Remove file
              </button>
            )}
          </div>
        </form>
      </Panel>

      <ErrorBanner error={error} />
      {busy && <Loading rows={5} label="Reading resume" />}
      {result && (
        <Review
          key={result.text.length + (result.filename ?? '')}
          result={result}
          jobs={addableJobs}
          useLlm={useLlm}
          onSaved={(id) => {
            onChanged()
            navigate(`candidates/${id}`)
          }}
        />
      )}
    </>
  )
}

function Review({ result, jobs, useLlm, onSaved }) {
  const f = result.fields
  const [values, setValues] = useState(() => ({
    ...Object.fromEntries(FIELDS.map(({ key }) => [key, f[key].value ?? ''])),
    job: '',
    source: 'Resume upload',
    notes: '',
  }))
  const strong = result.duplicates.find((d) => d.strength === 'strong')
  const [mode, setMode] = useState(strong ? `update:${strong.candidate_id}` : 'create')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: e.target.value }))
  const updateId = mode.startsWith('update:') ? Number(mode.split(':')[1]) : null

  async function create() {
    setSaving(true)
    setError('')
    const body = { ...values, resume_text: result.text }
    for (const k of ['experience_years', 'notice_period_days', 'job', 'email']) if (body[k] === '') body[k] = null
    try {
      const created = await api('/candidates/', { method: 'POST', body })
      onSaved(created.id)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {result.warnings.map((w) => (
        <p key={w} className="note warn">
          <Icon name="alert" size={14} /> {w}
        </p>
      ))}
      {useLlm && !result.llm_available && (
        <p className="note">No API key is configured on the server, so only rule-based extraction ran.</p>
      )}

      <div className="grid-2 align-start">
        <Panel title="Extracted details" subtitle="Edit anything that's wrong. The line each value came from is shown under it.">
          <div className="form-grid">
            {FIELDS.map(({ key, label, type, wide }) => (
              <label key={key} className={wide ? 'wide' : ''}>
                <span className="label-row">
                  {label}
                  {f[key].value === null || f[key].value === '' ? (
                    <Chip tone="missing">not found</Chip>
                  ) : (
                    <Chip tone={f[key].source === 'llm' ? 'implied' : 'neutral'}>
                      {f[key].source === 'llm' ? 'model, verified' : f[key].method === 'from dates' ? 'estimated' : 'found'}
                    </Chip>
                  )}
                </span>
                <input type={type ?? 'text'} step={type === 'number' ? '0.1' : undefined} min="0" value={values[key]} onChange={set(key)} />
                {f[key].evidence && <span className="evidence" title={f[key].evidence}>“{f[key].evidence}”</span>}
                {f[key].note && <span className="evidence warn-text">{f[key].note}</span>}
              </label>
            ))}
            {f.skills.items?.length > 0 && (
              <div className="wide chips">
                {f.skills.items.map((s) => (
                  <Chip key={s.skill} tone={s.source === 'llm' ? 'implied' : ''} title={`“${s.quote}”`}>
                    {s.skill}
                  </Chip>
                ))}
              </div>
            )}
            <label className="wide">
              Job
              <select value={values.job} onChange={set('job')}>
                <option value="">No job yet</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="wide">
              Notes
              <textarea rows={2} value={values.notes} onChange={set('notes')} />
            </label>
          </div>
          {result.dropped?.length > 0 && (
            <details>
              <summary className="small">{result.dropped.length} model suggestion(s) dropped: not found in the resume</summary>
              <ul className="small">
                {result.dropped.map((d, i) => (
                  <li key={i}>
                    {d.field}: {d.value}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Panel>

        <div className="stack">
          <Panel title="Possible duplicates" subtitle="Checked by email, phone and name">
            {result.duplicates.length === 0 ? (
              <p className="small muted">
                <Icon name="check" size={14} /> No existing candidate matches.
              </p>
            ) : (
              <ul className="dup-list">
                {result.duplicates.map((d) => (
                  <li key={d.candidate_id} className={d.strength}>
                    <Icon name="alert" size={14} />
                    <div>
                      <a href={`#/candidates/${d.candidate_id}`}>
                        <strong>{d.name}</strong>
                      </a>{' '}
                      <StageBadge stage={d.stage} />
                      <div className="small muted">
                        {d.strength === 'strong' ? 'Very likely the same person' : 'Possibly the same person'}: {d.reasons.join(', ')} ·{' '}
                        {d.job ?? 'no job'}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Suggested jobs" subtitle="Open jobs ranked by the same explainable score">
            {result.suggested_jobs.length === 0 && <p className="small muted">No open job has enough overlap to score.</p>}
            <ul className="suggest-list">
              {result.suggested_jobs.map((s) => {
                const allowed = jobs.some((j) => j.id === s.job_id)
                return (
                  <li key={s.job_id}>
                    <div>
                      <strong>{s.title}</strong>
                      <div className="small muted">{s.explanation}</div>
                      {allowed ? (
                        <button className="link small" onClick={() => setValues((v) => ({ ...v, job: String(s.job_id) }))}>
                          Use this job
                        </button>
                      ) : (
                        <span className="small muted">Owned by another recruiter</span>
                      )}
                    </div>
                    <ScoreMeter score={s.score} coverage={s.coverage} size="sm" />
                  </li>
                )
              })}
            </ul>
          </Panel>

          {(result.projects.length > 0 || result.experience_lines.length > 0) && (
            <Panel title="Also found">
              {result.experience_lines.length > 0 && (
                <>
                  <h3>Experience</h3>
                  <ul className="quote-list">
                    {result.experience_lines.slice(0, 6).map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </>
              )}
              {result.projects.length > 0 && (
                <>
                  <h3>Projects</h3>
                  <ul className="quote-list">
                    {result.projects.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </>
              )}
            </Panel>
          )}
        </div>
      </div>

      <Panel title="Save" subtitle="Nothing has been saved yet. Choose what to do with this resume.">
        <div className="save-options">
          <label className="radio-card">
            <input type="radio" name="mode" checked={mode === 'create'} onChange={() => setMode('create')} />
            <span>
              <strong>Create a new candidate</strong>
              <span className="small muted block">With the details above and the full resume text.</span>
            </span>
          </label>
          {result.duplicates.map((d) => (
            <label key={d.candidate_id} className="radio-card">
              <input
                type="radio"
                name="mode"
                checked={mode === `update:${d.candidate_id}`}
                onChange={() => setMode(`update:${d.candidate_id}`)}
              />
              <span>
                <strong>Update {d.name} instead</strong>
                <span className="small muted block">You pick which fields change.</span>
              </span>
            </label>
          ))}
        </div>
        {error && <p className="error">{error}</p>}
        {mode === 'create' ? (
          <button className="primary" disabled={saving || !values.full_name.trim()} onClick={create}>
            {saving ? 'Saving…' : 'Create candidate'}
          </button>
        ) : (
          <UpdateExisting id={updateId} values={values} resumeText={result.text} onSaved={onSaved} />
        )}
      </Panel>
    </>
  )
}

const UPDATABLE = ['email', 'phone', 'location', 'experience_years', 'notice_period_days', 'education', 'skills']

/* Show current vs extracted for an existing record; only ticked fields (and the resume text) are sent. */
function UpdateExisting({ id, values, resumeText, onSaved }) {
  const { data: current, error, loading } = useApi(`/candidates/${id}/`, null, id)
  const [picked, setPicked] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  if (error) return <ErrorBanner error={error} />
  if (loading || !current) return <Loading rows={3} />

  const norm = (v) => (v === null || v === undefined ? '' : String(v).trim())
  const same = (k) => (k === 'experience_years' ? Number(current[k]) === Number(values[k]) : norm(current[k]) === norm(values[k]))
  const rows = UPDATABLE.filter((k) => norm(values[k]) !== '' && !same(k))
  // Default: fill empty fields; never overwrite an existing value unless the recruiter ticks it.
  const chosen = picked ?? Object.fromEntries(rows.map((k) => [k, norm(current[k]) === '']))

  async function save() {
    setSaving(true)
    setSaveError('')
    const body = { resume_text: resumeText }
    for (const k of rows) if (chosen[k]) body[k] = values[k]
    try {
      await api(`/candidates/${id}/`, { method: 'PATCH', body })
      onSaved(id)
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }

  if (!current.can_edit) {
    return <p className="note">You can't edit {current.full_name}: they are on a job owned by another recruiter.</p>
  }
  return (
    <>
      <div className="table-wrap flat">
        <table>
          <thead>
            <tr>
              <th>Update?</th>
              <th>Field</th>
              <th>Current</th>
              <th>From resume</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((k) => (
              <tr key={k}>
                <td>
                  <input
                    type="checkbox"
                    checked={Boolean(chosen[k])}
                    onChange={(e) => setPicked({ ...chosen, [k]: e.target.checked })}
                    aria-label={`Update ${k}`}
                  />
                </td>
                <td>{k.replaceAll('_', ' ')}</td>
                <td className="muted">{norm(current[k]) || 'empty'}</td>
                <td>{norm(values[k])}</td>
              </tr>
            ))}
            <tr>
              <td>
                <input type="checkbox" checked disabled aria-label="Resume text" />
              </td>
              <td>resume text</td>
              <td className="muted">{current.resume_text ? 'replaced' : 'empty'}</td>
              <td>{resumeText.length.toLocaleString()} characters</td>
            </tr>
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="small muted">Every other field already matches.</p>}
      {saveError && <p className="error">{saveError}</p>}
      <button className="primary" disabled={saving} onClick={save}>
        {saving ? 'Saving…' : `Update ${current.full_name}`}
      </button>
    </>
  )
}
