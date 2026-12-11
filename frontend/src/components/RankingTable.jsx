import { MAX_COMPARE, noticeText } from '../constants'
import useApi from '../useApi'
import Icon from './Icon'
import StageBadge from './StageBadge'
import { Avatar, EmptyState, ErrorBanner, Loading, ScoreMeter } from './ui'

/* Candidates ranked for one job by the explainable score. Selection feeds the comparison view. */
export default function RankingTable({ jobId, pool, dataVersion, selected = [], onToggle, onOpen, activeId, compact }) {
  const { data, error, loading, reload } = useApi(`/intelligence/jobs/${jobId}/ranking/`, { pool }, dataVersion)
  if (error) return <ErrorBanner error={error} onRetry={reload} />
  if (loading && !data) {
    return (
      <div className="pad">
        <Loading rows={5} />
      </div>
    )
  }
  const rows = data.ranking
  if (rows.length === 0) {
    return (
      <EmptyState icon="candidates" title="No open candidates to rank">
        {pool === 'applicants' ? 'Nobody has applied to this job yet. Try “All candidates”.' : 'There are no open candidates.'}
      </EmptyState>
    )
  }
  return (
    <div className="table-wrap bare">
      <table className="ranking">
        <thead>
          <tr>
            {onToggle && (
              <th className="check-col">
                <span className="sr-only">Compare</span>
              </th>
            )}
            <th className="num rank-col">#</th>
            <th>Candidate</th>
            <th>Match</th>
            {!compact && <th className="hide-md">Found in profile</th>}
            {!compact && <th className="hide-md">Not found</th>}
            {!compact && <th>Notice</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isSelected = selected.includes(r.candidate_id)
            return (
              <tr
                key={r.candidate_id}
                className={`clickable ${activeId === r.candidate_id ? 'active' : ''} ${isSelected ? 'selected' : ''}`}
                onClick={() => onOpen?.(r)}
                onKeyDown={(e) => e.key === 'Enter' && onOpen?.(r)}
                tabIndex={0}
              >
                {onToggle && (
                  <td className="check-col" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={!isSelected && selected.length >= MAX_COMPARE}
                      onChange={() => onToggle(r.candidate_id)}
                      aria-label={`Compare ${r.name}`}
                    />
                  </td>
                )}
                <td className="num rank-col">
                  <span className={`rank-num ${r.rank <= 3 ? 'top' : ''}`}>{r.rank}</span>
                </td>
                <td>
                  <div className="cell-person">
                    <Avatar name={r.name} size="sm" />
                    <div className="truncate">
                      <strong className="truncate">{r.name}</strong>
                      <span className="sub row gap-xs">
                        <StageBadge stage={r.stage} />
                        {pool === 'all' && r.job_id !== jobId && <span className="truncate">{r.job ?? 'No job'}</span>}
                      </span>
                    </div>
                  </div>
                </td>
                <td>
                  <ScoreMeter score={r.score} coverage={r.coverage} />
                  {r.score !== null && r.coverage < 100 && <div className="xsmall muted">on {r.coverage}% of criteria</div>}
                </td>
                {!compact && (
                  <td className="hide-md">
                    <div className="chips">
                      {r.matched_skills.slice(0, 4).map((s) => (
                        <span key={s} className="skill have">
                          <Icon name="check" size={11} /> {s}
                        </span>
                      ))}
                      {r.matched_skills.length > 4 && <span className="skill more">+{r.matched_skills.length - 4}</span>}
                      {r.matched_skills.length === 0 && <span className="muted">—</span>}
                    </div>
                  </td>
                )}
                {!compact && (
                  <td className="hide-md">
                    <div className="chips">
                      {r.missing_skills.slice(0, 3).map((s) => (
                        <span key={s} className="skill miss">
                          {s}
                        </span>
                      ))}
                      {r.missing_skills.length > 3 && <span className="skill more">+{r.missing_skills.length - 3}</span>}
                      {r.missing_skills.length === 0 && <span className="muted">—</span>}
                    </div>
                  </td>
                )}
                {!compact && <td className="nowrap">{noticeText(r.notice_period_days)}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
