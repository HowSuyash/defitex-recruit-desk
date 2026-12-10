import { useState } from 'react'
import CompareView from '../components/CompareView'
import Icon from '../components/Icon'
import MatchView from '../components/MatchView'
import RankingTable from '../components/RankingTable'
import { EmptyState, ErrorBanner, Loading, PageHeader, Panel } from '../components/ui'
import useApi from '../useApi'

export default function Intelligence({ dataVersion, route }) {
  const jobs = useApi('/jobs/', null, dataVersion)
  const [jobChoice, setJobChoice] = useState(route.query.get('job') ?? '')
  const [pool, setPool] = useState('applicants')
  const [active, setActive] = useState(() => Number(route.query.get('candidate')) || null)
  const [selected, setSelected] = useState([])

  const scorable = (jobs.data ?? []).filter((j) => j.status === 'open' && (j.required_skills || j.preferred_skills))
  const jobId = Number(jobChoice) || scorable[0]?.id || null
  const job = (jobs.data ?? []).find((j) => j.id === jobId)
  const match = useApi(active && jobId ? '/intelligence/match/' : null, { job: jobId, candidate: active }, dataVersion)
  const toggle = (cid) => setSelected((s) => (s.includes(cid) ? s.filter((x) => x !== cid) : [...s, cid]))

  return (
    <>
      <PageHeader
        title="Candidate Intelligence"
        subtitle="Explainable matching: every score shows the evidence behind it, what was missing, and what was never used."
        actions={
          <>
            <select
              value={jobId ?? ''}
              onChange={(e) => {
                setJobChoice(e.target.value)
                setActive(null)
                setSelected([])
              }}
              aria-label="Job"
            >
              {(jobs.data ?? []).map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                  {j.status === 'closed' ? ' (closed)' : ''}
                </option>
              ))}
            </select>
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
      />

      <ErrorBanner error={jobs.error} />
      {jobs.loading && !jobs.data && <Loading rows={4} />}
      {jobs.data && !jobId && (
        <EmptyState icon="intelligence" title="No job can be scored yet">
          Add required or preferred skills to a job to start matching.
        </EmptyState>
      )}

      {jobId && (
        <>
          <div className="how-it-works">
            <div>
              <strong>How the score works</strong>
              <span className="muted small">
                Required skills 55 · preferred skills 15 · experience 20 · qualifications 10. Skills implied by another
                (PostgreSQL → SQL) earn half credit. Criteria with no data are left out, and the coverage says how much
                was measured.
              </span>
            </div>
            <div>
              <strong>
                <Icon name="shield" size={14} /> Never used
              </strong>
              <span className="muted small">
                Name, contact details, location, source, notice period and stage. The score assists recruiters; it never
                rejects anyone.
              </span>
            </div>
          </div>

          <div className="split">
            <Panel
              title={job ? `Ranking for ${job.title}` : 'Ranking'}
              subtitle="Click to explain · tick to compare (2 to 5)"
              actions={job && <a className="small" href={`#/jobs/${job.id}`}>Job page</a>}
              flush
            >
              <RankingTable
                jobId={jobId}
                pool={pool}
                dataVersion={dataVersion}
                selected={selected}
                onToggle={toggle}
                onOpen={(r) => setActive(r.candidate_id)}
                activeId={active}
                compact
              />
            </Panel>

            <div className="stack">
              {selected.length >= 2 && (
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
              )}
              {active ? (
                <Panel
                  title="Why this score"
                  actions={<a className="small" href={`#/candidates/${active}`}>Open profile</a>}
                >
                  <ErrorBanner error={match.error} />
                  {match.loading && !match.data ? <Loading rows={6} /> : match.data && <MatchView analysis={match.data} />}
                </Panel>
              ) : (
                selected.length < 2 && (
                  <Panel>
                    <EmptyState icon="intelligence" title="Pick a candidate">
                      Click a row to see matched skills, what was not found in the profile, strengths, gaps and the
                      arithmetic behind the score. Tick two or more to compare them side by side.
                    </EmptyState>
                  </Panel>
                )
              )}
            </div>
          </div>
        </>
      )}
    </>
  )
}
