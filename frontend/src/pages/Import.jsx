import { useState } from 'react'
import { api } from '../api'
import { useFeedback } from '../components/feedbackContext'
import Icon from '../components/Icon'
import StageBadge from '../components/StageBadge'
import { Banner, ErrorBanner, PageHeader, Panel, Segmented } from '../components/ui'
import { noticeText } from '../constants'

const STATUS_HELP = {
  ok: { label: 'Clean already', tone: 'neutral' },
  fixed: { label: 'Cleaned', tone: 'accent' },
  merged: { label: 'Duplicate, merged', tone: 'warn' },
  skipped: { label: 'Not imported', tone: 'danger' },
}

function Dropzone({ file, onFile }) {
  const [over, setOver] = useState(false)
  return (
    <label
      className={`dropzone ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0])
      }}
    >
      <span className="dz-icon">
        <Icon name={file ? 'file' : 'upload'} size={18} />
      </span>
      {file ? (
        <>
          <strong>{file.name}</strong>
          <span className="small">{(file.size / 1024).toFixed(1)} KB · click or drop to choose another</span>
        </>
      ) : (
        <>
          <strong>Drop a CSV here, or click to choose</strong>
          <span className="small">Nothing is saved until you confirm the import.</span>
        </>
      )}
      <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files[0] ?? null)} />
    </label>
  )
}

export default function Import({ onChanged }) {
  const [file, setFile] = useState(null)
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const { toast } = useFeedback()

  async function send(commit) {
    setBusy(commit ? 'import' : 'preview')
    setError('')
    const form = new FormData()
    form.append('file', file)
    form.append('commit', commit ? 'true' : 'false')
    try {
      const result = await api('/import/candidates/', { method: 'POST', form })
      setReport(result)
      if (commit) {
        onChanged()
        toast(`${result.will_import} candidates were added.`, { title: 'Import complete' })
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(null)
    }
  }

  const step = !file ? 1 : !report ? 2 : report.committed ? 4 : 3
  const rows = (report?.rows ?? []).filter((r) => filter === 'all' || r.status === filter)

  return (
    <>
      <PageHeader
        title="Import a spreadsheet"
        subtitle={
          <>
            Upload a messy CSV. You see exactly what gets cleaned, merged or skipped before anything is saved. Try{' '}
            <code>sample_data/candidates_messy.csv</code> from the repo.
          </>
        }
      />

      <ol className="flow-steps">
        {['Choose a file', 'Preview the cleaning', 'Confirm the import'].map((label, i) => (
          <li key={label} className={step > i + 1 ? 'done' : step === i + 1 ? 'current' : ''}>
            <span className="fs-num">{step > i + 1 ? <Icon name="check" size={12} strokeWidth={2.5} /> : i + 1}</span>
            {label}
          </li>
        ))}
      </ol>

      <div className="import-top">
        <Dropzone
          file={file}
          onFile={(f) => {
            setFile(f)
            setReport(null)
            setFilter('all')
          }}
        />
        <div className="import-actions">
          <button className="primary lg" disabled={!file || Boolean(busy)} onClick={() => send(false)}>
            {busy === 'preview' ? <Icon name="loader" size={15} className="spin" /> : <Icon name="eye" size={15} />}
            {busy === 'preview' ? 'Checking…' : report ? 'Preview again' : 'Preview cleaning'}
          </button>
          <p className="hint">Phones, dates, experience and notice periods are normalised; duplicates by email or phone are merged.</p>
        </div>
      </div>

      <ErrorBanner error={error} />

      {report && (
        <>
          <div className="stat-row">
            <div className="stat-tile">
              <span className="stat-label">{report.committed ? 'Imported' : 'Will be imported'}</span>
              <span className="stat-value">{report.will_import}</span>
            </div>
            <div className="stat-tile">
              <span className="stat-label">Needed cleaning</span>
              <span className="stat-value">{report.counts.fixed}</span>
            </div>
            <div className="stat-tile">
              <span className="stat-label">Duplicates merged</span>
              <span className="stat-value">{report.counts.merged}</span>
            </div>
            <div className="stat-tile">
              <span className="stat-label">Skipped</span>
              <span className="stat-value">{report.counts.skipped}</span>
            </div>
          </div>

          {report.file_notes.map((n) => (
            <Banner key={n} tone="info">
              {n}
            </Banner>
          ))}
          {report.new_jobs.length > 0 && (
            <Banner tone="accent" icon="jobs">
              New jobs {report.committed ? 'created' : 'to create'}: {report.new_jobs.join(', ')}
            </Banner>
          )}

          {!report.committed ? (
            <div className="confirm-bar">
              <div>
                <strong>Ready to import {report.will_import} candidates</strong>
                <span className="small muted">Existing candidates (same email or phone) are never overwritten.</span>
              </div>
              <button className="primary" disabled={Boolean(busy) || report.will_import === 0} onClick={() => send(true)}>
                {busy === 'import' ? <Icon name="loader" size={14} className="spin" /> : <Icon name="upload" size={14} />}
                Import {report.will_import} candidates
              </button>
            </div>
          ) : (
            <Banner tone="success" title="Done.">
              {report.will_import} candidates were added. <a href="#/candidates">View candidates</a>
            </Banner>
          )}

          <Panel
            title="Row by row"
            icon="list"
            flush
            actions={
              <Segmented
                label="Filter rows"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: `All ${report.rows.length}` },
                  ...Object.entries(STATUS_HELP).map(([value, s]) => ({
                    value,
                    label: `${s.label.split(',')[0]} ${report.rows.filter((r) => r.status === value).length}`,
                  })),
                ]}
              />
            }
          >
            <div className="table-wrap bare">
              <table className="report">
                <thead>
                  <tr>
                    <th className="num">Row</th>
                    <th>Result</th>
                    <th>Candidate after cleaning</th>
                    <th>Stage</th>
                    <th>Notice</th>
                    <th>What changed</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const s = STATUS_HELP[r.status] ?? { label: r.status, tone: '' }
                    return (
                      <tr key={r.row} className={`status-${r.status}`}>
                        <td className="num mono muted">{r.row}</td>
                        <td>
                          <span className={`chip ${s.tone}`}>{s.label}</span>
                          {r.reason && <div className="xsmall muted">{r.reason}</div>}
                        </td>
                        <td>
                          <strong>{r.data.full_name || <em className="muted">no name</em>}</strong>
                          <div className="xsmall muted">{[r.data.email, r.data.phone].filter(Boolean).join(' · ')}</div>
                          {r.data.job_title && <div className="xsmall text-2">{r.data.job_title}</div>}
                        </td>
                        <td>
                          <StageBadge stage={r.data.stage} />
                        </td>
                        <td className="nowrap">{noticeText(r.data.notice_period_days === null ? null : Number(r.data.notice_period_days))}</td>
                        <td>
                          <ul className="fixes">
                            {r.notes.map((n, i) => (
                              <li key={i}>{n}</li>
                            ))}
                            {r.notes.length === 0 && <li className="muted">Nothing</li>}
                          </ul>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </>
  )
}
