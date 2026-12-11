import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { ApprovalList } from './ApprovalCard'
import CandidateDrawer from './CandidateDrawer'
import Icon from './Icon'
import StageBadge from './StageBadge'
import { Avatar } from './ui'
import { WorkflowProgress, WorkflowResults } from './WorkflowView'

const SUGGESTIONS = [
  {
    icon: 'workflow',
    kind: 'Multi-step workflow',
    text: 'Find the five best candidates for the Python Developer position, compare them, and prepare shortlist updates',
  },
  { icon: 'clock', kind: 'Pipeline', text: 'Who can join soon?' },
  { icon: 'jobs', kind: 'Jobs', text: 'Which jobs need more candidates?' },
  { icon: 'hourglass', kind: 'Pipeline', text: 'Who has been stuck in one stage for over 3 weeks?' },
  { icon: 'chart', kind: 'Reporting', text: 'Give me a recruitment summary for the last 30 days' },
  { icon: 'docs', kind: 'Policy', text: 'What is the salary band for a Data Analyst?' },
]

const CAPABILITIES = [
  { icon: 'search', text: 'Searches candidates, jobs and policy documents' },
  { icon: 'target', text: 'Ranks and compares candidates with explainable scores' },
  { icon: 'workflow', text: 'Plans multi-step requests and shows each tool call' },
  { icon: 'shield', text: 'Prepares changes; nothing is applied without your approval' },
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
const KIND_ICON = {
  candidate: 'user',
  job: 'jobs',
  document: 'docs',
  search: 'search',
  match: 'target',
  ranking: 'target',
  compare: 'compare',
  pipeline: 'pipeline',
  summary: 'chart',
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
    <div className="sources-block">
      <span className="sources-label">
        <Icon name="quote" size={12} /> Sources
      </span>
      <ol className="sources">
        {visible.map((s, i) => (
          <li key={s.id} id={`src-${s.id}`} className={highlighted === s.id ? 'highlight' : ''}>
            <span className="num">{i + 1}</span>
            <div className="grow">
              <span className="src-kind">
                <Icon name={KIND_ICON[s.kind] ?? 'file'} size={11} /> {KIND_LABEL[s.kind] ?? s.kind}
              </span>
              {s.candidate_id && (s.kind === 'candidate' || s.kind === 'match') ? (
                <button className="link src-label" onClick={() => onOpenCandidate(s.candidate_id)}>
                  {s.label}
                </button>
              ) : (
                <strong className="src-label">{s.label}</strong>
              )}
              {s.detail && <div className="src-detail">{s.detail}</div>}
            </div>
          </li>
        ))}
      </ol>
      {!showAll && (
        <button className="link xsmall sources-more" onClick={() => setExpanded(true)}>
          Show {sources.length - SOURCES_SHOWN} more sources
        </button>
      )}
    </div>
  )
}

function BotAvatar() {
  return (
    <span className="bot-avatar" aria-hidden="true">
      <Icon name="bot" size={15} />
    </span>
  )
}

function Message({ msg, user, onDecide, onOpenCandidate, onRetry }) {
  const [highlighted, setHighlighted] = useState(null)
  if (msg.role === 'user') {
    return (
      <div className="msg-row user">
        <div className="bubble user">{msg.content}</div>
        <Avatar name={user.first_name || user.username} size="sm" />
      </div>
    )
  }
  if (msg.error) {
    return (
      <div className="msg-row assistant">
        <BotAvatar />
        <div className="msg-body">
          <div className="bubble error">
            <div className="row gap-sm">
              <Icon name="alert-circle" size={15} />
              <strong>That request failed.</strong>
            </div>
            <p>{msg.content}</p>
            {msg.question && onRetry && (
              <button className="sm" onClick={() => onRetry(msg.question)}>
                <Icon name="refresh" size={13} /> Try again
              </button>
            )}
          </div>
          {msg.workflow && (
            <>
              <WorkflowProgress workflow={msg.workflow} />
              <p className="xsmall muted">Nothing was changed. Steps that ran before the failure are listed above.</p>
            </>
          )}
        </div>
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
    <div className="msg-row assistant">
      <BotAvatar />
      <div className="msg-body">
        {msg.workflow && (msg.workflow.plan?.length > 0 || msg.workflow.steps?.length > 0) && <WorkflowProgress workflow={msg.workflow} />}
        <div className={`answer ${msg.decisionPrompt ? 'decision-prompt' : ''}`}>
          {msg.decisionPrompt && (
            <span className="decision-tag">
              <Icon name="shield" size={13} /> Decision needed
            </span>
          )}
          <AnswerText text={msg.content} numbers={numbers} onCite={cite} />
        </div>
        {msg.workflow && <WorkflowResults workflow={msg.workflow} onOpenCandidate={onOpenCandidate} />}
        <ApprovalList actions={msg.actions} onDecide={onDecide} onOpenCandidate={onOpenCandidate} highlight={Boolean(msg.decisionPrompt)} />
        <Sources sources={msg.sources} highlighted={highlighted} onOpenCandidate={onOpenCandidate} />
        {!msg.grounded && !msg.decisionPrompt && msg.actions.length === 0 && (
          <p className="ungrounded">
            <Icon name="info" size={12} /> No sources: nothing to verify.
          </p>
        )}
      </div>
    </div>
  )
}

function Composer({ value, onChange, onSend, busy, compact }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [value])
  return (
    <form
      className={`composer ${busy ? 'busy' : ''}`}
      onSubmit={(e) => {
        e.preventDefault()
        onSend(value)
      }}
    >
      <div className="composer-box">
        <textarea
          ref={ref}
          rows={1}
          value={value}
          placeholder={busy ? 'Working on your request…' : 'Ask about candidates, jobs or policy, or request a change…'}
          aria-label="Message the assistant"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              onSend(value)
            }
          }}
        />
        <button className="primary send" disabled={busy || !value.trim()} aria-label="Send">
          {busy ? <Icon name="loader" size={16} className="spin" /> : <Icon name="send" size={15} />}
        </button>
      </div>
      {!compact && (
        <p className="composer-hint">
          <kbd>Enter</kbd> to send · <kbd>Shift</kbd> + <kbd>Enter</kbd> for a new line · changes always wait for your approval
        </p>
      )}
    </form>
  )
}

// ------------------------------------------------------------------ workspace

export default function Assistant({ user, onClose, onDataChanged, variant = 'sheet' }) {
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
  const isPage = variant === 'page'

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages))
    // An empty thread shows the welcome screen, which should be read from the top.
    if (messages.length > 0 || busy) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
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
      if (reply.actions?.length) onDataChanged() // refreshes the pending-approval badge
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', content: err.message, error: true, question, workflow: err.data?.workflow }])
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
    onDataChanged()
  }

  const newConversation = () => {
    setMessages([])
    sessionStorage.removeItem(CONVERSATION_KEY) // a new conversation: earlier results are forgotten
  }

  const allActions = [...earlierPending, ...messages.flatMap((m) => m.actions ?? [])]
  const pendingNow = allActions.filter((a, i) => a.status === 'pending' && allActions.findIndex((b) => b.id === a.id) === i)
  const decided = allActions.filter((a) => a.status !== 'pending').length
  const name = user.first_name || user.username

  const thread = (
    <div className="thread">
      <div className="thread-inner">
        {earlierPending.length > 0 && (
          <div className="earlier">
            <div className="earlier-head">
              <Icon name="shield" size={14} /> Still waiting for your decision from earlier
            </div>
            <ApprovalList actions={earlierPending} onDecide={decide} onOpenCandidate={setOpenCandidate} />
          </div>
        )}

        {messages.length === 0 && (
          <div className="welcome">
            <span className="welcome-mark">
              <Icon name="assistant" size={22} />
            </span>
            <h2>How can I help, {name}?</h2>
            <p>
              I work from live hiring data and your uploaded policy documents, cite every source, and say when I don't know. I can rank,
              compare and prepare updates; every change waits for your approval.
            </p>
            <div className="prompt-grid">
              {(isPage ? SUGGESTIONS : SUGGESTIONS.slice(0, 4)).map((s) => (
                <button key={s.text} className="prompt-card" onClick={() => ask(s.text)} disabled={busy}>
                  <span className="pc-kind">
                    <Icon name={s.icon} size={13} /> {s.kind}
                  </span>
                  <span className="pc-text">{s.text}</span>
                  <Icon name="arrow-up-right" size={14} className="pc-go" />
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <Message key={i} msg={m} user={user} onDecide={decide} onOpenCandidate={setOpenCandidate} onRetry={ask} />
        ))}
        {busy && live && (
          <div className="msg-row assistant thinking">
            <BotAvatar />
            <div className="msg-body">
              <WorkflowProgress workflow={live} live />
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  )

  if (!isPage) {
    return (
      <aside className="assistant-sheet" role="dialog" aria-label="Assistant">
        <header className="sheet-head">
          <span className="bot-avatar">
            <Icon name="bot" size={15} />
          </span>
          <div className="grow">
            <h2>Assistant</h2>
            <p>Cites sources · changes need approval</p>
          </div>
          {messages.length > 0 && (
            <button className="icon-button" onClick={newConversation} title="New conversation" aria-label="New conversation">
              <Icon name="plus" size={16} />
            </button>
          )}
          <a className="icon-button-link" href="#/assistant" onClick={onClose} title="Open the full workspace" aria-label="Open the full workspace">
            <Icon name="external" size={15} />
          </a>
          <button className="icon-button" onClick={onClose} aria-label="Close assistant">
            <Icon name="x" size={17} />
          </button>
        </header>
        {thread}
        <Composer value={input} onChange={setInput} onSend={ask} busy={busy} compact />
        {openCandidate && (
          <CandidateDrawer id={openCandidate} user={user} dataVersion={0} onClose={() => setOpenCandidate(null)} onChanged={onDataChanged} />
        )}
      </aside>
    )
  }

  return (
    <div className="assistant-workspace">
      <section className="aw-main">
        <header className="aw-head">
          <div className="row gap">
            <span className="bot-avatar lg">
              <Icon name="bot" size={18} />
            </span>
            <div>
              <h1>AI Assistant</h1>
              <p>Plans multi-step requests, works from live data and documents, and cites its sources.</p>
            </div>
          </div>
          {messages.length > 0 && (
            <button onClick={newConversation} disabled={busy}>
              <Icon name="plus" size={15} /> New conversation
            </button>
          )}
        </header>
        {thread}
        <div className="aw-composer">
          <Composer value={input} onChange={setInput} onSend={ask} busy={busy} />
        </div>
      </section>

      <aside className="aw-rail" aria-label="Session">
        <div className="rail-section">
          <div className="rail-title">
            <Icon name="shield-check" size={14} /> Approvals
            {pendingNow.length > 0 && <span className="chip warn">{pendingNow.length} pending</span>}
          </div>
          {pendingNow.length === 0 ? (
            <p className="rail-empty">
              Nothing waiting for you.{decided > 0 && ` ${decided} decided in this session.`}
            </p>
          ) : (
            <ul className="rail-list">
              {pendingNow.map((a) => (
                <li key={a.id}>
                  <button
                    className="rail-item"
                    onClick={() => document.getElementById(`proposal-${a.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  >
                    <Avatar name={a.candidate_name} size="xs" />
                    <span className="grow truncate">
                      <strong className="truncate">{a.candidate_name}</strong>
                      {a.changes.stage ? (
                        <span className="rail-change">
                          <StageBadge stage={a.previous.stage} /> <Icon name="arrow" size={11} /> <StageBadge stage={a.changes.stage} />
                        </span>
                      ) : (
                        <span className="xsmall muted">{Object.keys(a.changes).join(', ').replaceAll('_', ' ')}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rail-section">
          <div className="rail-title">
            <Icon name="zap" size={14} /> What I can do
          </div>
          <ul className="rail-caps">
            {CAPABILITIES.map((c) => (
              <li key={c.text}>
                <Icon name={c.icon} size={14} />
                <span>{c.text}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rail-section">
          <div className="rail-title">
            <Icon name="lock" size={14} /> Your permissions
          </div>
          <p className="rail-text">
            {user.role === 'viewer'
              ? 'Read-only: I can answer questions but will not prepare changes for you.'
              : user.role === 'admin'
                ? 'Admin: I can prepare changes for any candidate. You approve each one.'
                : 'Recruiter: I can prepare changes only for candidates on jobs you own. You approve each one.'}
          </p>
        </div>

        <div className="rail-section">
          <div className="rail-title">
            <Icon name="history" size={14} /> This session
          </div>
          <dl className="rail-stats">
            <dt>Messages</dt>
            <dd>{messages.length}</dd>
            <dt>Proposals</dt>
            <dd>{allActions.length}</dd>
            <dt>Tool calls</dt>
            <dd>{messages.reduce((n, m) => n + (m.workflow?.steps?.length ?? 0), 0)}</dd>
          </dl>
        </div>
      </aside>

      {openCandidate && (
        <CandidateDrawer id={openCandidate} user={user} dataVersion={0} onClose={() => setOpenCandidate(null)} onChanged={onDataChanged} />
      )}
    </div>
  )
}
