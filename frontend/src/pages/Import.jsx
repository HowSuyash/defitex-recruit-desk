import { useState } from 'react'
import { api } from '../api'
import StageBadge from '../components/StageBadge'
import { noticeText } from '../constants'

const STATUS_HELP = {
  ok: 'Clean already',
  fixed: 'Cleaned',
  merged: 'Duplicate, merged',
  skipped: 'Not imported',
}

export default function Import({ onChanged }) {
  const [file, setFile] = useState(null)
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function send(commit) {
    setBusy(true)
    setError('')
    const form = new FormData()
    form.append('file', file)
    form.append('commit', commit ? 'true' : 'false')
    try {
      const result = await api('/import/candidates/', { method: 'POST', form })
      setReport(result)
      if (commit) onChanged()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Import a spreadsheet</h1>
          <p className="muted">
            Upload a messy CSV. You'll see exactly what gets cleaned, merged or skipped before anything is saved. Try{' '}
            <code>sample_data/candidates_messy.csv</code> from the repo.
          </p>
        </div>
      </header>

      <div className="upload-row">
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            setFile(e.target.files[0] ?? null)
            setReport(null)
          }}
        />
        <button className="primary" disabled={!file || busy} onClick={() => send(false)}>
          {busy && !report ? 'Checking…' : 'Preview cleaning'}
        </button>
      </div>

      {error && <p className="error banner">{error}</p>}

      {report && (
        <>
          <div className="summary">
            <div>
              <strong>{report.will_import}</strong>
              <span>{report.committed ? 'imported' : 'will be imported'}</span>
            </div>
            <div>
              <strong>{report.counts.fixed}</strong>
              <span>needed cleaning</span>
            </div>
            <div>
              <strong>{report.counts.merged}</strong>
              <span>duplicates merged</span>
            </div>
            <div>
              <strong>{report.counts.skipped}</strong>
              <span>skipped</span>
            </div>
          </div>

          {report.file_notes.map((n) => (
            <p key={n} className="note">
              {n}
            </p>
          ))}
          {report.new_jobs.length > 0 && (
            <p className="note">
              New jobs {report.committed ? 'created' : 'to create'}: {report.new_jobs.join(', ')}
            </p>
          )}

          {!report.committed ? (
            <div className="row gap">
              <button className="primary" disabled={busy || report.will_import === 0} onClick={() => send(true)}>
                Import {report.will_import} candidates
              </button>
              <span className="muted small">Existing candidates (same email or phone) are never overwritten.</span>
            </div>
          ) : (
            <p className="success banner">Done. {report.will_import} candidates were added.</p>
          )}

          <div className="table-wrap">
            <table className="report">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Result</th>
                  <th>Candidate after cleaning</th>
                  <th>Stage</th>
                  <th>Notice</th>
                  <th>What changed</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.row} className={`status-${r.status}`}>
                    <td>{r.row}</td>
                    <td>
                      <span className={`tag status ${r.status}`}>{STATUS_HELP[r.status]}</span>
                      {r.reason && <div className="small muted">{r.reason}</div>}
                    </td>
                    <td>
                      <strong>{r.data.full_name || <em className="muted">no name</em>}</strong>
                      <div className="small muted">{[r.data.email, r.data.phone].filter(Boolean).join(' · ')}</div>
                      {r.data.job_title && <div className="small">{r.data.job_title}</div>}
                    </td>
                    <td>
                      <StageBadge stage={r.data.stage} />
                    </td>
                    <td>{noticeText(r.data.notice_period_days === null ? null : Number(r.data.notice_period_days))}</td>
                    <td>
                      <ul className="fixes">
                        {r.notes.map((n, i) => (
                          <li key={i}>{n}</li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}
