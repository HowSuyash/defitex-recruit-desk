import { useEffect } from 'react'
import Icon from './Icon'

export function PageHeader({ title, subtitle, actions, back }) {
  return (
    <header className="page-head">
      <div>
        {back && (
          <a className="back-link" href={back.href}>
            <Icon name="back" size={14} /> {back.label}
          </a>
        )}
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  )
}

export function Panel({ title, subtitle, actions, children, className = '', flush = false }) {
  return (
    <section className={`panel ${flush ? 'flush' : ''} ${className}`}>
      {(title || actions) && (
        <div className="panel-head">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p className="muted small">{subtitle}</p>}
          </div>
          {actions && <div className="row gap-sm">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function StatTile({ label, value, hint, icon, tone = '', href }) {
  const body = (
    <>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {icon && (
          <span className={`stat-icon ${tone}`}>
            <Icon name={icon} size={16} />
          </span>
        )}
      </div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </>
  )
  return href ? (
    <a className="stat-tile link-tile" href={href}>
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
        <div key={i} className="skeleton" style={{ width: `${92 - i * 11}%` }} />
      ))}
    </div>
  )
}

export function EmptyState({ icon = 'info', title, children, action }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name={icon} size={22} />
      </span>
      <strong>{title}</strong>
      {children && <p className="muted small">{children}</p>}
      {action}
    </div>
  )
}

export function ErrorBanner({ error, onRetry }) {
  if (!error) return null
  return (
    <div className="error banner" role="alert">
      <Icon name="alert" size={16} />
      <span>{error}</span>
      {onRetry && (
        <button className="link small" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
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

export function Chip({ children, tone = '', title }) {
  return (
    <span className={`chip ${tone}`} title={title}>
      {children}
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
          {t.label}
          {t.count !== undefined && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Drawer({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className={`drawer ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <button className="close" onClick={onClose} aria-label="Close">
          <Icon name="x" />
        </button>
        {title && <h2>{title}</h2>}
        {children}
      </aside>
    </div>
  )
}
