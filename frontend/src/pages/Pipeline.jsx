import { useRef, useState } from 'react'
import { api } from '../api'
import CandidateDrawer from '../components/CandidateDrawer'
import { useFeedback } from '../components/feedbackContext'
import Icon from '../components/Icon'
import StageMenu from '../components/StageMenu'
import { Avatar, ErrorBanner, PageHeader, Segmented, Skeleton } from '../components/ui'
import { allowedMoves, noticeText, STAGES, stageLabel } from '../constants'
import { daysSince } from '../format'
import useApi from '../useApi'

const STUCK_DAYS = 14
const CLOSED = ['hired', 'rejected']

const skillsOf = (text) =>
  (text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export default function Pipeline({ user, dataVersion, onChanged }) {
  const [job, setJob] = useState('')
  const [query, setQuery] = useState('')
  const [show, setShow] = useState('all')
  const [openId, setOpenId] = useState(null)
  const { toast } = useFeedback()
  // The dragged candidate: a ref so drag events read it immediately, state so the board re-renders.
  const draggedRef = useRef(null)
  const [dragging, setDragging] = useState(null)
  const [over, setOver] = useState(null)
  // Moves sent to the server and not answered yet: the card shows in its new column, marked as saving.
  const [inFlight, setInFlight] = useState({})
  const [justMoved, setJustMoved] = useState(null)
  const [settled, setSettled] = useState({})
  const jobs = useApi('/jobs/', null, dataVersion)
  const candidates = useApi('/candidates/', { job }, dataVersion)

  async function move(candidate, stage) {
    if (candidate.stage === stage) return
    setInFlight((m) => ({ ...m, [candidate.id]: stage }))
    try {
      await api(`/candidates/${candidate.id}/move/`, { method: 'POST', body: { stage } })
      toast(`${stageLabel(candidate.stage)} → ${stageLabel(stage)}. Recorded in the audit log.`, { title: `Moved ${candidate.full_name}` })
      // Keep the card in its new column until the reloaded list arrives, so it does not jump back.
      setSettled((m) => ({ ...m, [candidate.id]: { stage, base: candidates.data } }))
      setJustMoved(candidate.id)
      setTimeout(() => setJustMoved((id) => (id === candidate.id ? null : id)), 1600)
      onChanged()
    } catch (err) {
      toast(err.message, { tone: 'error', title: `Could not move ${candidate.full_name}` })
    } finally {
      setInFlight(({ [candidate.id]: _done, ...rest }) => rest)
    }
  }

  const q = query.trim().toLowerCase()
  const list = (candidates.data ?? [])
    .map((c) => {
      if (inFlight[c.id]) return { ...c, stage: inFlight[c.id], saving: true }
      const done = settled[c.id]
      return done && done.base === candidates.data ? { ...c, stage: done.stage } : c
    })
    .filter((c) => !q || [c.full_name, c.skills, c.location, c.job_title].join(' ').toLowerCase().includes(q))
    .filter((c) => {
      if (show === 'stuck') {
        const d = daysSince(c.stage_changed_at)
        return !CLOSED.includes(c.stage) && d !== null && d >= STUCK_DAYS
      }
      if (show === 'mine') return c.can_edit
      return true
    })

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
        subtitle="Drag a card to another stage, or use its menu. You can only drop where your role allows; the server checks every move and records it in the audit log."
      />

      <div className="toolbar">
        <div className="search toolbar-search">
          <Icon name="search" size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, skill or city" aria-label="Search the board" />
        </div>
        <select className="toolbar-select" value={job} onChange={(e) => setJob(e.target.value)} aria-label="Filter by job">
          <option value="">All jobs</option>
          {(jobs.data ?? []).map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </select>
        <Segmented
          label="Show"
          value={show}
          onChange={setShow}
          options={[
            { value: 'all', label: 'Everyone' },
            ...(user.role !== 'viewer' ? [{ value: 'mine', label: 'I can move' }] : []),
            { value: 'stuck', label: `Stuck ${STUCK_DAYS}d+` },
          ]}
        />
        <span className="push muted small result-count">
          {candidates.data && `${list.length} shown`}
          {candidates.loading && candidates.data && <Icon name="loader" size={13} className="spin" />}
        </span>
      </div>

      <ErrorBanner error={candidates.error} onRetry={candidates.reload} />

      <div className={`board ${dragging ? 'is-dragging' : ''}`}>
        {STAGES.map((stage) => {
          const inStage = list.filter((c) => c.stage === stage.value)
          const droppable = Boolean(dragging) && allowedMoves(dragging.stage, user.role).includes(stage.value)
          const isSource = dragging?.stage === stage.value
          return (
            <section
              key={stage.value}
              className={`column column-${stage.value} ${dragging && !isSource ? (droppable ? 'can-drop' : 'no-drop') : ''} ${
                over === stage.value && droppable ? 'drop-over' : ''
              }`}
              onDragOver={(e) => {
                if (canDropOn(stage.value)) {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  setOver(stage.value)
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setOver((o) => (o === stage.value ? null : o))
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (canDropOn(stage.value)) move(draggedRef.current, stage.value)
                endDrag()
              }}
              aria-label={`${stage.label}: ${inStage.length}`}
            >
              <header className="col-head">
                <span className={`sf-dot dot-${stage.value}`} />
                <h2>{stage.label}</h2>
                <span className="col-count">{inStage.length}</span>
              </header>

              <div className="col-body">
                {candidates.loading && !candidates.data
                  ? [0, 1].map((i) => (
                      <div key={i} className="kcard skeleton-card">
                        <Skeleton width="70%" />
                        <Skeleton width="45%" />
                      </div>
                    ))
                  : inStage.map((c) => {
                      const days = daysSince(c.stage_changed_at)
                      const stuck = !CLOSED.includes(c.stage) && days !== null && days >= STUCK_DAYS
                      const movable = c.can_edit && !c.saving && allowedMoves(c.stage, user.role).length > 0
                      const skills = skillsOf(c.skills)
                      return (
                        <article
                          key={c.id}
                          className={`kcard ${movable ? 'draggable' : ''} ${c.saving ? 'saving' : ''} ${
                            dragging?.id === c.id ? 'dragging' : ''
                          } ${justMoved === c.id ? 'landed' : ''}`}
                          draggable={movable}
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'move'
                            e.dataTransfer.setData('text/plain', String(c.id))
                            draggedRef.current = c
                            setDragging(c)
                          }}
                          onDragEnd={endDrag}
                          onClick={() => setOpenId(c.id)}
                          onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setOpenId(c.id)}
                          tabIndex={0}
                          aria-label={`${c.full_name}, ${stageLabel(c.stage)}`}
                        >
                          <div className="kc-top">
                            <Avatar name={c.full_name} size="sm" />
                            <div className="kc-name">
                              <strong>{c.full_name}</strong>
                              <span>{c.job_title ?? 'No job'}</span>
                            </div>
                            {movable && <Icon name="grip" size={14} className="kc-grip" />}
                          </div>
                          {skills.length > 0 && (
                            <div className="kc-skills">
                              {skills.slice(0, 3).map((s) => (
                                <span key={s} className="skill">
                                  {s}
                                </span>
                              ))}
                              {skills.length > 3 && <span className="skill more">+{skills.length - 3}</span>}
                            </div>
                          )}
                          <div className="kc-foot">
                            <span className={`kc-meta ${c.notice_period_days !== null && c.notice_period_days <= 30 ? 'soon' : ''}`}>
                              {noticeText(c.notice_period_days)}
                            </span>
                            {c.experience_years !== null && <span className="kc-meta">{Number(c.experience_years)}y</span>}
                            {c.saving ? (
                              <span className="kc-saving">
                                <Icon name="loader" size={12} className="spin" /> Saving
                              </span>
                            ) : stuck ? (
                              <span className="kc-stuck" title={`No stage change for ${days} days`}>
                                <Icon name="clock" size={11} /> {days}d
                              </span>
                            ) : (
                              days !== null && !CLOSED.includes(c.stage) && <span className="kc-days">{days}d</span>
                            )}
                            {movable && (
                              <span className="kc-menu" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                                <StageMenu stage={c.stage} role={user.role} onMove={(s) => move(c, s)} size="icon" label={`Move ${c.full_name}`} />
                              </span>
                            )}
                          </div>
                        </article>
                      )
                    })}
                {candidates.data && inStage.length === 0 && (
                  <div className={`col-empty ${droppable ? 'drop' : ''}`}>{droppable ? 'Drop here' : 'No candidates'}</div>
                )}
              </div>
            </section>
          )
        })}
      </div>

      {openId && (
        <CandidateDrawer id={openId} user={user} dataVersion={dataVersion} onClose={() => setOpenId(null)} onChanged={onChanged} />
      )}
    </>
  )
}
