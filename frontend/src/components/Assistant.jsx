import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import Icon from './Icon'
import { ApprovalList } from './ApprovalCard'
import CandidateDrawer from './CandidateDrawer'
import { WorkflowProgress, WorkflowResults } from './WorkflowView'

const SUGGESTIONS = [
  'Who can join soon?',
  'Find the five best candidates for the Python Developer position, compare them, and prepare shortlist updates',
  'Which jobs need more candidates?',
  'Who has been stuck in one stage for over 3 weeks?',
  'Give me a recruitment summary for the last 30 days',
  'What is the salary band for a Data Analyst?',
]

const CITE_RE = /(\*\*[^*]+\*\*|\[(?:candidate|job|doc|search|match|ranking|pipeline|stuck|compare|summary):[\d:]+\])/g
const KIND_LABEL = {
  candidate: 'Candidate',
  job: 'Job',
  document: 'Document',
  search: 'Search',
  match: 'Match',
  ranking: 'Ranking',
  compare: 'Comparison',
  pipeline: 'Pipeline',
  summary: 'Summary',
}
const STORAGE_KEY = 'recruit-desk-chat'
const CONVERSATION_KEY = 'recruit-desk-conversation'
const POLL_MS = 700

function conversationId() {
  let id = sessionStorage.getItem(CONVERSATION_KEY)
  if (!id) {
    id = crypto.randomUUID()
    sessionStorage.setItem(CONVERSATION_KEY, id)
  }
  return id
}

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
  if (msg.error) {
    return (
      <div className="msg assistant error-msg">
        <p>
          <strong>That request failed.</strong> {msg.content}
        </p>
        {msg.workflow && (
          <>
            <WorkflowProgress workflow={msg.workflow} />
            <p className="small muted">Nothing was changed. Steps that ran before the failure are listed above.</p>
          </>
        )}
      </div>
    )
  }

  const numbers = Object.fromEntries(msg.sources.map((s, i) => [s.id, i + 1]))
  const cite = (id) => {
    setHighlighted(id)
    // Wait a tick: the source may only render once highlighted (if it was collapsed).
    setTimeout(() => document.getElementById(`src-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }
  return (
    <div className={`msg assistant${msg.decisionPrompt ? ' decision-prompt' : ''}`}>
      {msg.workflow && (msg.workflow.plan?.length > 0 || msg.workflow.steps?.length > 0) && (
        <WorkflowProgress workflow={msg.workflow} />
      )}
      <div className="answer">
        {msg.decisionPrompt && <Icon name="shield" size={15} />}
        <AnswerText text={msg.content} numbers={numbers} onCite={cite} />
      </div>
      {msg.workflow && <WorkflowResults workflow={msg.workflow} onOpenCandidate={onOpenCandidate} />}
      <ApprovalList
        actions={msg.actions}
        onDecide={onDecide}
        onOpenCandidate={onOpenCandidate}
        highlight={Boolean(msg.decisionPrompt)}
      />
      <Sources sources={msg.sources} highlighted={highlighted} onOpenCandidate={onOpenCandidate} />
      {!msg.grounded && !msg.decisionPrompt && msg.actions.length === 0 && (
        <p className="small muted">No sources: nothing to verify.</p>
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
  const [live, setLive] = useState(null) // the workflow being run right now, as last polled
  const endRef = useRef(null)

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages))
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, busy, live])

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
    // The id lets us poll the workflow while the request runs, to show its plan and steps live.
    const workflowId = crypto.randomUUID()
    setLive({ status: 'running', plan: [], steps: [] })
    let polling = true
    const poll = async () => {
      while (polling) {
        await new Promise((r) => setTimeout(r, POLL_MS))
        if (!polling) break
        try {
          const wf = await api(`/assistant/workflows/${workflowId}/`)
          if (polling) setLive(wf)
        } catch {
          // not created yet, or a typed approval that needs no workflow
        }
      }
    }
    poll()
    try {
      const reply = await api('/assistant/chat/', {
        method: 'POST',
        body: { message: question, history, workflow_id: workflowId, conversation_id: conversationId() },
      })
      setMessages((m) => [
        ...m,
        {
          role: 'assistant',
          content: reply.answer,
          sources: reply.sources,
          actions: reply.actions,
          grounded: reply.grounded,
          workflow: reply.workflow,
          decisionPrompt: reply.decision_prompt,
        },
      ])
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', content: err.message, error: true, workflow: err.data?.workflow }])
    } finally {
      polling = false
      setLive(null)
      setBusy(false)
    }
  }

  function replaceAction(updated) {
    setMessages((list) =>
      list.map((m) => {
        if (!m.actions?.some((a) => a.id === updated.id)) return m
        const next = { ...m, actions: m.actions.map((a) => (a.id === updated.id ? updated : a)) }
        // Keep the workflow's status in step with the decision the server just recorded.
        if (m.workflow && updated.workflow_state && String(updated.workflow) === m.workflow.id) {
          next.workflow = { ...m.workflow, ...updated.workflow_state }
        }
        return next
      }),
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
      // Re-read it so the card shows exactly what the server decided.
      try {
        const list = await api('/assistant/actions/')
        replaceAction(list.find((a) => a.id === action.id) ?? { ...action, status: 'failed', error: err.message })
      } catch {
        replaceAction({ ...action, status: 'failed', error: err.message })
      }
    }
  }

  return (
    <aside className={variant === 'page' ? 'assistant-panel assistant-page' : 'assistant-panel'}>
      <header>
        <div>
          <h2>{variant === 'page' ? 'AI Assistant' : 'Assistant'}</h2>
          <p className="small muted">
            Plans multi-step requests, works from live data and uploaded documents, and cites its sources. It can rank,
            compare and prepare updates; every change waits for your explicit approval.
          </p>
        </div>
        <div className="row gap-sm">
          {messages.length > 0 && (
            <button
              className="link small"
              onClick={() => {
                setMessages([])
                sessionStorage.removeItem(CONVERSATION_KEY) // a new conversation: earlier results are forgotten
              }}
            >
              New conversation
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
            <ApprovalList actions={earlierPending} onDecide={decide} onOpenCandidate={setOpenCandidate} />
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
        {busy && live && (
          <div className="msg assistant thinking">
            <WorkflowProgress workflow={live} live />
          </div>
        )}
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
