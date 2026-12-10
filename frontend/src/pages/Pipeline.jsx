import { useState } from 'react'
import { api } from '../api'
import CandidateDrawer from '../components/CandidateDrawer'
import { allowedMoves, noticeText, STAGES, stageLabel } from '../constants'
import useApi from '../useApi'

export default function Pipeline({ user, dataVersion, onChanged }) {
  const [job, setJob] = useState('')
  const [openId, setOpenId] = useState(null)
  const [error, setError] = useState('')
  const jobs = useApi('/jobs/', null, dataVersion)
  const candidates = useApi('/candidates/', { job }, dataVersion)

  async function move(candidate, stage) {
    setError('')
    try {
      await api(`/candidates/${candidate.id}/move/`, { method: 'POST', body: { stage } })
      onChanged()
    } catch (err) {
      setError(`${candidate.full_name}: ${err.message}`)
    }
  }

  const list = candidates.data ?? []

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Pipeline</h1>
          <p className="muted">Every candidate by hiring stage. Move them along as they progress.</p>
        </div>
        <select value={job} onChange={(e) => setJob(e.target.value)}>
          <option value="">All jobs</option>
          {(jobs.data ?? []).map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </select>
      </header>

      {(error || candidates.error) && <p className="error banner">{error || candidates.error}</p>}

      <div className="board">
        {STAGES.map((stage) => {
          const inStage = list.filter((c) => c.stage === stage.value)
          return (
            <section key={stage.value} className={`column column-${stage.value}`}>
              <h2>
                {stage.label} <span className="count">{inStage.length}</span>
              </h2>
              {inStage.map((c) => (
                <article key={c.id} className="card" onClick={() => setOpenId(c.id)}>
                  <strong>{c.full_name}</strong>
                  <span className="muted small">{c.job_title ?? 'No job'}</span>
                  <div className="card-meta">
                    <span className={c.notice_period_days !== null && c.notice_period_days <= 30 ? 'soon' : ''}>
                      {noticeText(c.notice_period_days)}
                    </span>
                    {c.experience_years !== null && <span>{Number(c.experience_years)}y exp</span>}
                  </div>
                  {c.can_edit && allowedMoves(c.stage, user.role).length > 0 && (
                    <select
                      className="move"
                      value=""
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => move(c, e.target.value)}
                    >
                      <option value="">Move to…</option>
                      {allowedMoves(c.stage, user.role).map((s) => (
                        <option key={s} value={s}>
                          {stageLabel(s)}
                        </option>
                      ))}
                    </select>
                  )}
                </article>
              ))}
              {inStage.length === 0 && <p className="empty">None</p>}
            </section>
          )
        })}
      </div>

      {openId && (
        <CandidateDrawer
          id={openId}
          user={user}
          dataVersion={dataVersion}
          onClose={() => setOpenId(null)}
          onChanged={onChanged}
        />
      )}
    </>
  )
}
