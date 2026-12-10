import { useRef, useState } from 'react'
import { api } from '../api'
import CandidateDrawer from '../components/CandidateDrawer'
import Icon from '../components/Icon'
import { ErrorBanner, Loading, PageHeader } from '../components/ui'
import { allowedMoves, noticeText, STAGES, stageLabel } from '../constants'
import { daysSince, initials } from '../format'
import useApi from '../useApi'

const STUCK_DAYS = 14
const CLOSED = ['hired', 'rejected']

export default function Pipeline({ user, dataVersion, onChanged }) {
  const [job, setJob] = useState('')
  const [openId, setOpenId] = useState(null)
  const [error, setError] = useState('')
  // The dragged candidate: a ref so drag events read it immediately, state so the board re-renders.
  const draggedRef = useRef(null)
  const [dragging, setDragging] = useState(null)
  const [over, setOver] = useState(null)
  const [moving, setMoving] = useState(null)
  const jobs = useApi('/jobs/', null, dataVersion)
  const candidates = useApi('/candidates/', { job }, dataVersion)

  async function move(candidate, stage) {
    setError('')
    setMoving(candidate.id)
    try {
      await api(`/candidates/${candidate.id}/move/`, { method: 'POST', body: { stage } })
      onChanged()
    } catch (err) {
      setError(`${candidate.full_name}: ${err.message}`)
    } finally {
      setMoving(null)
    }
  }

  const list = candidates.data ?? []
  const canDropOn = (stage) => {
    const c = draggedRef.current
    return Boolean(c) && allowedMoves(c.stage, user.role).includes(stage)
  }
  const endDrag = () => {
    draggedRef.current = null
    setDragging(null)
    setOver(null)
  }

  return (
    <>
      <PageHeader
        title="Hiring pipeline"
        subtitle="Drag a card to move it. You can only drop where your role allows; the server checks every move and logs it."
        actions={
          <select value={job} onChange={(e) => setJob(e.target.value)} aria-label="Filter by job">
            <option value="">All jobs</option>
            {(jobs.data ?? []).map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
              </option>
            ))}
          </select>
        }
      />

      <ErrorBanner error={error || candidates.error} />
      {candidates.loading && !candidates.data && <Loading rows={4} />}

      <div className="board">
        {STAGES.map((stage) => {
          const inStage = list.filter((c) => c.stage === stage.value)
          const droppable = Boolean(dragging) && allowedMoves(dragging.stage, user.role).includes(stage.value)
          return (
            <section
              key={stage.value}
              className={`column column-${stage.value} ${dragging ? (droppable ? 'can-drop' : 'no-drop') : ''} ${
                over === stage.value && droppable ? 'drop-over' : ''
              }`}
              onDragOver={(e) => {
                if (canDropOn(stage.value)) {
                  e.preventDefault()
                  setOver(stage.value)
                }
              }}
              onDragLeave={() => setOver((o) => (o === stage.value ? null : o))}
              onDrop={(e) => {
                e.preventDefault()
                if (canDropOn(stage.value)) move(draggedRef.current, stage.value)
                endDrag()
              }}
              aria-label={`${stage.label}: ${inStage.length}`}
            >
              <h2>
                <span className={`stage-dot stage-${stage.value}`} />
                {stage.label} <span className="count">{inStage.length}</span>
              </h2>
              {inStage.map((c) => {
                const days = daysSince(c.stage_changed_at)
                const stuck = !CLOSED.includes(c.stage) && days !== null && days >= STUCK_DAYS
                const moves = c.can_edit ? allowedMoves(c.stage, user.role) : []
                return (
                  <article
                    key={c.id}
                    className={`card ${moves.length ? 'draggable' : ''} ${moving === c.id ? 'moving' : ''}`}
                    draggable={moves.length > 0}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move'
                      e.dataTransfer.setData('text/plain', String(c.id))
                      draggedRef.current = c
                      setDragging(c)
                    }}
                    onDragEnd={endDrag}
                    onClick={() => setOpenId(c.id)}
                    onKeyDown={(e) => e.key === 'Enter' && setOpenId(c.id)}
                    tabIndex={0}
                  >
                    <div className="card-top">
                      <span className="avatar sm">{initials(c.full_name)}</span>
                      <div>
                        <strong>{c.full_name}</strong>
                        <span className="muted small block">{c.job_title ?? 'No job'}</span>
                      </div>
                    </div>
                    <div className="card-meta">
                      <span className={c.notice_period_days !== null && c.notice_period_days <= 30 ? 'soon' : ''}>
                        {noticeText(c.notice_period_days)}
                      </span>
                      {c.experience_years !== null && <span>{Number(c.experience_years)}y exp</span>}
                      {stuck && (
                        <span className="stuck" title={`No stage change for ${days} days`}>
                          <Icon name="clock" size={11} /> {days}d
                        </span>
                      )}
                    </div>
                    {moves.length > 0 && (
                      <select
                        className="move"
                        value=""
                        aria-label={`Move ${c.full_name}`}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => move(c, e.target.value)}
                      >
                        <option value="">Move to…</option>
                        {moves.map((s) => (
                          <option key={s} value={s}>
                            {stageLabel(s)}
                          </option>
                        ))}
                      </select>
                    )}
                  </article>
                )
              })}
              {inStage.length === 0 && <p className="empty">{droppable ? 'Drop here' : 'None'}</p>}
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
