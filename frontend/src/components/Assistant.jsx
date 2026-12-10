import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { stageLabel } from '../constants'
import CandidateDrawer from './CandidateDrawer'

const SUGGESTIONS = [
  'Who can join soon?',
  'Find the 5 best candidates for the Python Developer job and prepare shortlist updates',
  'Which jobs need more candidates?',
  'Who has been stuck in one stage for over 3 weeks?',
  'What is the salary band for a Data Analyst?',
]

const CITE_RE = /(\*\*[^*]+\*\*|\[(?:candidate|job|doc|search|match|ranking|pipeline|stuck|compare):[\d:]+\])/g
const KIND_LABEL = {
  candidate: 'Candidate',
  job: 'Job',
  document: 'Document',
  search: 'Search',
  match: 'Match',
  ranking: 'Ranking',
  compare: 'Comparison',
  pipeline: 'Pipeline',
}
const STORAGE_KEY = 'recruit-desk-chat'

// ------------------------------------------------------------------ rendering

function Inline({ text, numbers, onCite }) {
  return text.split(CITE_RE).map((part, i) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>
    const cite = part.match(/^\[(.+)\]$/)
    if (cite && numbers[cite[1]]) {
      return (
        <button key={i} className="cite" title="Show source" onClick={() => onCite(cite[1])}>
          {numbers[cite[1]]}
        </button>
      )
    }
    return part
  })
}

// Just enough markdown for the model's answers: paragraphs, bullet lists, bold.
function AnswerText({ text, numbers, onCite }) {
  const blocks = []
  for (const line of text.split('\n')) {
    const item = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/)
    if (item) {
      const last = blocks.at(-1)
      if (last?.type === 'list') last.items.push(item[1])
      else blocks.push({ type: 'list', items: [item[1]] })
    } else if (line.trim()) {
      blocks.push({ type: 'p', text: line })
    }
  }
  return blocks.map((b, i) =>
    b.type === 'list' ? (
      <ul key={i}>
        {b.items.map((t, j) => (
          <li key={j}>
            <Inline text={t} numbers={numbers} onCite={onCite} />
          </li>
        ))}
      </ul>
    ) : (
      <p key={i}>
        <Inline text={b.text} numbers={numbers} onCite={onCite} />
      </p>
    ),
  )
}

function describeChange(field, value, previous) {
  if (field === 'stage') return `Stage: ${stageLabel(previous.stage)} → ${stageLabel(value)}`
  if (field === 'notice_period_days') {
    const before = previous.notice_period_days ?? 'unknown'
    return `Notice period: ${before} → ${value} days`
  }
  if (field === 'append_note') return `Add note: “${value}”`
  return `${field}: ${value}`
}

function ActionCard({ action, onDecide }) {
  const [busy, setBusy] = useState(false)
  const decide = async (verb) => {
    setBusy(true)
    await onDecide(action, verb)
    setBusy(false)
  }
  return (
    <div className={`action-card ${action.status}`}>
      <div className="action-head">
        <span>Proposed change · {action.candidate_name}</span>
        <span className="tag">{action.status === 'pending' ? 'needs your approval' : action.status}</span>
      </div>
      <ul>
        {Object.entries(action.changes).map(([field, value]) => (
          <li key={field}>{describeChange(field, value, action.previous)}</li>
        ))}
      </ul>
      {action.reason && <p className="small muted">Why: {action.reason}</p>}
      {action.status === 'pending' && (
        <div className="row gap">
          <button className="primary" disabled={busy} onClick={() => decide('approve')}>
            Approve and apply
          </button>
          <button disabled={busy} onClick={() => decide('reject')}>
            Reject
          </button>
        </div>
      )}
      {action.status === 'applied' && <p className="small success">Applied. The change is in the candidate's history.</p>}
      {action.status === 'rejected' && <p className="small muted">Rejected. Nothing was changed.</p>}
      {action.status === 'failed' && <p className="small error">Not applied: {action.error}</p>}
    </div>
  )
}

// Several proposals from one request (e.g. a shortlist). "Approve all" is a shortcut
// for clicking each card: every proposal is still approved, and re-checked, on its own.
function ActionList({ actions, onDecide }) {
  const [busy, setBusy] = useState(false)
  const pending = actions.filter((a) => a.status === 'pending')
  const decideAll = async (verb) => {
    setBusy(true)
    for (const a of pending) await onDecide(a, verb)
    setBusy(false)
  }
  return (
    <>
      {pending.length > 1 && (
        <div className="batch-bar">
          <span>{pending.length} proposed changes</span>
          <div className="row gap-sm">
            <button className="primary" disabled={busy} onClick={() => decideAll('approve')}>
              Approve all {pending.length}
            </button>
            <button disabled={busy} onClick={() => decideAll('reject')}>
              Reject all
            </button>
          </div>
        </div>
      )}
      {actions.map((a) => (
        <ActionCard key={a.id} action={a} onDecide={onDecide} />
      ))}
    </>
  )
}

const SOURCES_SHOWN = 4

function Sources({ sources, highlighted, onOpenCandidate }) {
  const [expanded, setExpanded] = useState(false)
  if (!sources.length) return null
  const highlightedIndex = sources.findIndex((s) => s.id === highlighted)
  // Clicking a citation further down the list reveals it too.
  const showAll = expanded || sources.length <= SOURCES_SHOWN || highlightedIndex >= SOURCES_SHOWN
  const visible = showAll ? sources : sources.slice(0, SOURCES_SHOWN)
  return (
    <ol className="sources">
      {visible.map((s, i) => (
        <li key={s.id} id={`src-${s.id}`} className={highlighted === s.id ? 'highlight' : ''}>
          <span className="num">{i + 1}</span>
          <div>
            <span className={`kind kind-${s.kind}`}>{KIND_LABEL[s.kind] ?? s.kind}</span>{' '}
            {s.candidate_id && (s.kind === 'candidate' || s.kind === 'match') ? (
              <button className="link" onClick={() => onOpenCandidate(s.candidate_id)}>
                {s.label}
              </button>
            ) : (
              <strong>{s.label}</strong>
            )}
            {s.detail && <div className="small muted detail">{s.detail}</div>}
          </div>
        </li>
      ))}
      {!showAll && (
        <li>
          <button className="link small" onClick={() => setExpanded(true)}>
            Show {sources.length - SOURCES_SHOWN} more sources
          </button>
        </li>
      )}
    </ol>
  )
}

function Message({ msg, onDecide, onOpenCandidate }) {
  const [highlighted, setHighlighted] = useState(null)
  if (msg.role === 'user') return <div className="msg user">{msg.content}</div>
  if (msg.error) return <div className="msg assistant error-msg">{msg.content}</div>

  const numbers = Object.fromEntries(msg.sources.map((s, i) => [s.id, i + 1]))
  const cite = (id) => {
    setHighlighted(id)
    // Wait a tick: the source may only render once highlighted (if it was collapsed).
    setTimeout(() => document.getElementById(`src-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }
  return (
    <div className="msg assistant">
      <div className="answer">
        <AnswerText text={msg.content} numbers={numbers} onCite={cite} />
      </div>
      <ActionList actions={msg.actions} onDecide={onDecide} />
      <Sources sources={msg.sources} highlighted={highlighted} onOpenCandidate={onOpenCandidate} />
      {!msg.grounded && msg.actions.length === 0 && <p className="small muted">No sources: nothing to verify.</p>}
      {msg.trace?.length > 0 && (
        <p className="trace">Checked: {[...new Set(msg.trace.map((t) => t.tool.replaceAll('_', ' ')))].join(' · ')}</p>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ panel

export default function Assistant({ user, onClose, onDataChanged, variant = 'panel' }) {
  const [messages, setMessages] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) ?? []
    } catch {
      return []
    }
  })
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [openCandidate, setOpenCandidate] = useState(null)
  const [earlierPending, setEarlierPending] = useState([])
  const endRef = useRef(null)

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages))
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, busy])

  // Proposals made in an earlier session that still wait for a decision.
  useEffect(() => {
    api('/assistant/actions/', { params: { status: 'pending' } })
      .then((list) => {
        const shown = new Set(messages.flatMap((m) => (m.actions ?? []).map((a) => a.id)))
        setEarlierPending(list.filter((a) => !shown.has(a.id)))
      })
      .catch(() => {})
    // Only on mount: later proposals arrive through the chat itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function ask(text) {
    const question = text.trim()
    if (!question || busy) return
    const history = messages.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content }))
    setMessages((m) => [...m, { role: 'user', content: question }])
    setInput('')
    setBusy(true)
    try {
      const reply = await api('/assistant/chat/', { method: 'POST', body: { message: question, history } })
      setMessages((m) => [
        ...m,
        {
          role: 'assistant',
          content: reply.answer,
          sources: reply.sources,
          actions: reply.actions,
          trace: reply.trace,
          grounded: reply.grounded,
        },
      ])
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', content: err.message, error: true }])
    } finally {
      setBusy(false)
    }
  }

  function replaceAction(updated) {
    setMessages((list) =>
      list.map((m) =>
        m.actions ? { ...m, actions: m.actions.map((a) => (a.id === updated.id ? updated : a)) } : m,
      ),
    )
    setEarlierPending((list) => list.map((a) => (a.id === updated.id ? updated : a)))
  }

  async function decide(action, verb) {
    try {
      const updated = await api(`/assistant/actions/${action.id}/${verb}/`, { method: 'POST' })
      replaceAction(updated)
      if (verb === 'approve') onDataChanged()
    } catch (err) {
      // The server records failures (permission changed, candidate edited meanwhile) on the proposal.
      replaceAction({ ...action, status: 'failed', error: err.message })
    }
  }

  return (
    <aside className={variant === 'page' ? 'assistant-panel assistant-page' : 'assistant-panel'}>
      <header>
        <div>
          <h2>{variant === 'page' ? 'AI Assistant' : 'Assistant'}</h2>
          <p className="small muted">
            Answers from live data and uploaded documents, with sources. It can rank, compare and prepare updates; every
            change waits for your approval.
          </p>
        </div>
        <div className="row gap-sm">
          {messages.length > 0 && (
            <button className="link small" onClick={() => setMessages([])}>
              Clear
            </button>
          )}
          {onClose && (
            <button className="close" onClick={onClose} aria-label="Hide assistant">
              ×
            </button>
          )}
        </div>
      </header>

      <div className="messages">
        {earlierPending.length > 0 && (
          <div className="earlier">
            <p className="small muted">Still waiting for your decision:</p>
            <ActionList actions={earlierPending} onDecide={decide} />
          </div>
        )}

        {messages.length === 0 && (
          <div className="welcome">
            <p>
              Hi {user.first_name || user.username}. Ask about candidates, jobs or the hiring policy. I cite every source,
              and I'll say when I don't know.
            </p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => ask(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <Message key={i} msg={m} onDecide={decide} onOpenCandidate={setOpenCandidate} />
        ))}
        {busy && <div className="msg assistant thinking">Checking the data…</div>}
        <div ref={endRef} />
      </div>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          ask(input)
        }}
      >
        <textarea
          rows={2}
          value={input}
          placeholder="Ask, or request a change…"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              ask(input)
            }
          }}
        />
        <button className="primary" disabled={busy || !input.trim()}>
          Send
        </button>
      </form>

      {openCandidate && (
        <CandidateDrawer
          id={openCandidate}
          user={user}
          dataVersion={0}
          onClose={() => setOpenCandidate(null)}
          onChanged={onDataChanged}
        />
      )}
    </aside>
  )
}
