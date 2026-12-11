import Icon from './Icon'
import { Avatar, ErrorBanner, Loading, ScoreMeter } from './ui'
import { noticeText } from '../constants'
import useApi from '../useApi'

const CELL = {
  direct: { icon: 'check', label: 'Found', tone: 'good' },
  implied: { icon: 'check', label: 'Implied', tone: 'implied' },
  not_found: { icon: 'minus', label: 'Not found in profile', tone: 'missing' },
}

/* Side by side: one column per candidate, one row per requirement (GET /intelligence/compare/). */
export default function CompareView({ jobId, ids, dataVersion }) {
  const { data, error, loading } = useApi('/intelligence/compare/', { job: jobId, candidates: ids.join(',') }, dataVersion)
  if (error) return <ErrorBanner error={error} />
  if (loading && !data) return <Loading rows={6} />
  return <CompareTable data={data} />
}

/* The matrix itself, also used by the assistant to show a comparison it ran. */
export function CompareTable({ data }) {
  const cands = data.candidates
  return (
    <div className="table-wrap bare compare-wrap">
      <table className="compare">
        <thead>
          <tr>
            <th>Requirement</th>
            {cands.map((c) => (
              <th key={c.candidate_id} className="cand-col">
                <a href={`#/candidates/${c.candidate_id}`} className="compare-person">
                  <Avatar name={c.name} size="sm" />
                  <span>{c.name}</span>
                </a>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="emph">
            <td>Match score</td>
            {cands.map((c) => (
              <td key={c.candidate_id}>
                <ScoreMeter score={c.score} coverage={c.coverage} size="sm" />
              </td>
            ))}
          </tr>
          {data.rows.map((row) => (
            <tr key={row.requirement}>
              <td>
                <span className="req-name">{row.requirement}</span> <span className={`req-kind ${row.required ? 'req' : 'pref'}`}>{row.required ? 'Required' : 'Preferred'}</span>
              </td>
              {cands.map((c) => {
                const cell = row.cells[c.candidate_id]
                const look = CELL[cell.status] ?? CELL.not_found
                return (
                  <td key={c.candidate_id}>
                    <span
                      className={`cell-mark ${look.tone}`}
                      title={cell.via ? `Implied by ${cell.via}` : cell.source ? `From ${cell.source}` : look.label}
                    >
                      <Icon name={look.icon} size={12} /> {look.label}
                      {cell.via && <span className="muted small"> via {cell.via}</span>}
                    </span>
                  </td>
                )
              })}
            </tr>
          ))}
          <tr>
            <td>Experience</td>
            {cands.map((c) => {
              const e = data.experience[c.candidate_id]
              return (
                <td key={c.candidate_id}>
                  {e?.years === null || e?.years === undefined ? <span className="muted">Unknown</span> : `${e.years} years`}
                  {e?.required ? <span className="muted small"> (needs {e.required}+)</span> : null}
                </td>
              )
            })}
          </tr>
          <tr>
            <td>Education</td>
            {cands.map((c) => (
              <td key={c.candidate_id} className="small">
                {data.education[c.candidate_id]?.candidate || <span className="muted">Not recorded</span>}
              </td>
            ))}
          </tr>
          <tr className="not-scored">
            <td>
              Notice period <span className="muted small">not part of the score</span>
            </td>
            {cands.map((c) => (
              <td key={c.candidate_id}>{noticeText(c.notice_period_days)}</td>
            ))}
          </tr>
          <tr>
            <td>Why</td>
            {cands.map((c) => (
              <td key={c.candidate_id} className="small">
                {c.explanation}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  )
}
