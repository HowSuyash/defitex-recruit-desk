import { useEffect, useRef, useState } from 'react'
import { initials } from '../format'
import Icon from './Icon'

export function PageHeader({ title, subtitle, actions, back, eyebrow, meta }) {
  return (
    <header className="page-head">
      <div>
        {back && (
          <a className="back-link" href={back.href}>
            <Icon name="back" size={14} /> {back.label}
          </a>
        )}
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {subtitle && <p className="subtitle">{subtitle}</p>}
        {meta && <div className="meta">{meta}</div>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  )
}

export function Panel({ title, subtitle, actions, children, className = '', flush = false, icon, footer }) {
  return (
    <section className={`panel ${flush ? 'flush' : ''} ${className}`}>
      {(title || actions) && (
        <div className="panel-head">
          <div>
            {title && (
              <h2>
                {icon && <Icon name={icon} size={15} />}
                {title}
              </h2>
            )}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {actions && <div className="row gap-sm panel-actions">{actions}</div>}
        </div>
      )}
      {children}
      {footer && <div className="panel-foot">{footer}</div>}
    </section>
  )
}

export function StatTile({ label, value, hint, hintTone = '', icon, tone = '', href }) {
  const body = (
    <>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {icon && (
          <span className={`stat-icon ${tone}`}>
            <Icon name={icon} size={15} />
          </span>
        )}
      </div>
      <div className="stat-value">{value}</div>
      {hint && <div className={`stat-hint ${hintTone}`}>{hint}</div>}
      {href && <Icon name="arrow" size={14} className="go" />}
    </>
  )
  return href ? (
    <a className="stat-tile" href={href}>
      {body}
    </a>
  ) : (
    <div className="stat-tile">{body}</div>
  )
}

export function Loading({ rows = 3, label = 'Loading' }) {
  return (
    <div className="skeleton-list" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ width: `${92 - ((i * 13) % 40)}%` }} />
      ))}
    </div>
  )
}

export function Skeleton({ height = 12, width = '100%', className = '' }) {
  return <div className={`skeleton ${className}`} style={{ height, width }} aria-hidden="true" />
}

export function EmptyState({ icon = 'inbox', title, children, action, compact = false }) {
  return (
    <div className={`empty-state ${compact ? 'compact' : ''}`}>
      <span className="empty-icon">
        <Icon name={icon} size={19} />
      </span>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  )
}

export function Banner({ tone = 'info', icon, title, children, className = '' }) {
  const fallback = { error: 'alert-circle', danger: 'alert-circle', warn: 'alert', success: 'check-circle', info: 'info', accent: 'info' }
  return (
    <div className={`banner ${tone} ${className}`} role={tone === 'error' ? 'alert' : undefined}>
      <Icon name={icon ?? fallback[tone] ?? 'info'} size={16} />
      <div className="banner-body">
        {title && <strong>{title} </strong>}
        {children}
      </div>
    </div>
  )
}

export function ErrorBanner({ error, onRetry }) {
  if (!error) return null
  return (
    <Banner tone="error">
      {error}
      {onRetry && (
        <>
          {' '}
          <button className="link small" onClick={onRetry}>
            Try again
          </button>
        </>
      )}
    </Banner>
  )
}

// Single-hue meter for a 0-100 score; the number is always printed beside it.
export function ScoreMeter({ score, coverage, size = 'md' }) {
  if (score === null || score === undefined) {
    return (
      <span className="chip neutral" title="Not enough data in the record to score this candidate">
        Not scored
      </span>
    )
  }
  return (
    <span
      className={`meter meter-${size}`}
      title={coverage !== undefined && coverage < 100 ? `${score}% match, based on ${coverage}% of the criteria` : `${score}% match`}
    >
      <span className="meter-track">
        <span className="meter-fill" style={{ width: `${Math.max(2, score)}%` }} />
      </span>
      <span className="meter-value">{score}%</span>
    </span>
  )
}

// Circular score for cards. Same single hue; the number sits in the middle.
export function ScoreRing({ score, size = 'md', coverage }) {
  const big = size === 'lg'
  const box = big ? 72 : 52
  const stroke = big ? 6 : 5
  const r = (box - stroke) / 2
  const c = 2 * Math.PI * r
  if (score === null || score === undefined) {
    return (
      <span className={`score-ring none ${size}`} title="Not enough data in the record to score this candidate">
        <svg width={box} height={box}>
          <circle className="ring-track" cx={box / 2} cy={box / 2} r={r} fill="none" strokeWidth={stroke} />
        </svg>
        <strong>N/A</strong>
      </span>
    )
  }
  return (
    <span
      className={`score-ring ${size}`}
      title={coverage !== undefined && coverage < 100 ? `${score}% match, based on ${coverage}% of the criteria` : `${score}% match`}
      role="img"
      aria-label={`${score}% match`}
    >
      <svg width={box} height={box}>
        <circle className="ring-track" cx={box / 2} cy={box / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle
          className="ring-fill"
          cx={box / 2}
          cy={box / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.max(0, Math.min(100, score)) / 100)}
        />
      </svg>
      <strong>{score}</strong>
    </span>
  )
}

export function Chip({ children, tone = '', title, icon }) {
  return (
    <span className={`chip ${tone}`} title={title}>
      {icon && <Icon name={icon} size={12} />}
      {children}
    </span>
  )
}

// A few quiet avatar tints, picked from the name so a person keeps the same one everywhere.
const AVATAR_TINTS = [
  ['#efeefe', '#4b43d1'],
  ['#e7f1fb', '#2563a6'],
  ['#e8f5ef', '#13774d'],
  ['#fbf0e4', '#93590f'],
  ['#f5ecf6', '#7c3d86'],
  ['#eef0f4', '#46506a'],
]

export function Avatar({ name, size = '', className = '' }) {
  const text = name || '?'
  let h = 0
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const [bg, fg] = AVATAR_TINTS[h % AVATAR_TINTS.length]
  return (
    <span className={`avatar ${size} ${className}`} style={{ '--av-bg': bg, '--av-fg': fg }} aria-hidden="true">
      {initials(text)}
    </span>
  )
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          className={value === t.value ? 'active' : ''}
          onClick={() => onChange(t.value)}
        >
          {t.icon && <Icon name={t.icon} size={15} />}
          {t.label}
          {t.count !== undefined && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? 'active' : ''}
          onClick={() => onChange(o.value)}
          title={o.title}
        >
          {o.icon && <Icon name={o.icon} size={14} />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

function useEscape(onClose) {
  const ref = useRef(onClose)
  useEffect(() => {
    ref.current = onClose
  })
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && ref.current?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

export function Drawer({ title, subtitle, onClose, children, wide = false, size, footer }) {
  useEscape(onClose)
  const width = size ?? (wide ? 'wide' : '')
  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <aside className={`drawer ${width}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="drawer-head">
          <div className="grow">
            {title && <h2>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </aside>
    </>
  )
}

export function Modal({ title, children, onClose, footer, icon, tone = '' }) {
  useEscape(onClose)
  return (
    <div className="modal-wrap">
      <div className="backdrop" onClick={onClose} />
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-body">
          {icon && (
            <span className={`modal-icon ${tone}`}>
              <Icon name={icon} size={18} />
            </span>
          )}
          <div className="grow">
            <h2>{title}</h2>
            {children}
          </div>
        </div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

/*
 * Dropdown menu. `items` is a list of { label, icon, onClick, tone, disabled, hint }
 * plus { label, heading: true } and { separator: true }. Closes on pick, outside click and Escape.
 */
export function Menu({ trigger, items, align = 'left', up = false, label = 'Menu', className = '' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className={`menu-anchor ${className}`} ref={ref} onClick={(e) => e.stopPropagation()}>
      {trigger({ open, toggle: () => setOpen((o) => !o), props: { 'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-label': label } })}
      {open && (
        <div className={`menu align-${align} ${up ? 'up' : ''}`} role="menu">
          {items.map((it, i) =>
            it.separator ? (
              <div key={`sep-${i}`} className="menu-sep" />
            ) : it.heading ? (
              <div key={`h-${i}`} className="menu-label">
                {it.label}
              </div>
            ) : (
              <button
                key={it.key ?? it.label}
                role="menuitem"
                className={`menu-item ${it.tone ?? ''}`}
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false)
                  it.onClick?.()
                }}
              >
                {it.icon && <Icon name={it.icon} size={15} />}
                {it.render ?? it.label}
                {it.hint && <span className="menu-hint">{it.hint}</span>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  )
}
