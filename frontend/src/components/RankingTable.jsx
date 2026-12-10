import { MAX_COMPARE, noticeText } from '../constants'
import StageBadge from './StageBadge'
import { EmptyState, ErrorBanner, Loading, ScoreMeter } from './ui'
import useApi from '../useApi'

/* Candidates ranked for one job by the explainable score. Selection feeds the comparison view. */
export default function RankingTable({ jobId, pool, dataVersion, selected = [], onToggle, onOpen, activeId, compact }) {
  const { data, error, loading, reload } = useApi(`/intelligence/jobs/${jobId}/ranking/`, { pool }, dataVersion)
  if (error) return <ErrorBanner error={error} onRetry={reload} />
  if (loading && !data) return <Loading rows={5} />
  const rows = data.ranking
  if (rows.length === 0) {
    return (
      <EmptyState icon="candidates" title="No open candidates to rank">
        {pool === 'applicants' ? 'Nobody has applied to this job yet. Try “All candidates”.' : 'There are no open candidates.'}
      </EmptyState>
    )
  }
  return (
    <div className="table-wrap flat">
      <table className="ranking">
        <thead>
          <tr>
            {onToggle && <th className="check-col"><span className="sr-only">Compare</span></th>}
            <th className="num">#</th>
            <th>Candidate</th>
            <th>Match</th>
            {!compact && <th>Found</th>}
            {!compact && <th>Not found in profile</th>}
            {!compact && <th>Notice</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isSelected = selected.includes(r.candidate_id)
            return (
              <tr
                key={r.candidate_id}
                className={`clickable ${activeId === r.candidate_id ? 'active' : ''}`}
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
                <td className="num muted">{r.rank}</td>
                <td>
                  <strong>{r.name}</strong>
                  <div className="small muted">
                    {pool === 'all' && r.job_id !== jobId ? `Applied to ${r.job ?? 'no job'} · ` : ''}
                    <StageBadge stage={r.stage} />
                  </div>
                </td>
                <td>
                  <ScoreMeter score={r.score} coverage={r.coverage} />
                  {r.score !== null && r.coverage < 100 && <div className="small muted">on {r.coverage}% of criteria</div>}
                </td>
                {!compact && <td className="skills">{r.matched_skills.join(', ') || '—'}</td>}
                {!compact && <td className="skills muted">{r.missing_skills.join(', ') || '—'}</td>}
                {!compact && <td className="nowrap">{noticeText(r.notice_period_days)}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
