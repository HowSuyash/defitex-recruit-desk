import { useState } from 'react'
import Icon from './Icon'

/*
 * Horizontal bar chart for one series (counts per stage, candidates per job).
 * One hue; value printed at each bar tip; whole row is the hover/focus target,
 * which shows a tooltip with the detail. An optional threshold draws a marker
 * line, and rows below it carry an icon + label (never colour alone).
 */
export default function BarList({ rows, threshold, thresholdLabel, unit = '', ariaLabel, max: fixedMax }) {
  const [hover, setHover] = useState(null)
  const max = fixedMax ?? Math.max(1, threshold ?? 0, ...rows.map((r) => r.value))
  const pct = (v) => `${(v / max) * 100}%`

  return (
    <div className="barlist" role="list" aria-label={ariaLabel}>
      {rows.map((r) => {
        const below = threshold !== undefined && r.value < threshold
        const Row = r.href ? 'a' : 'div'
        return (
          <Row
            key={r.key}
            href={r.href}
            role="listitem"
            className={`bar-row ${hover === r.key ? 'hover' : ''} ${r.muted ? 'muted-row' : ''}`}
            onMouseEnter={() => setHover(r.key)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(r.key)}
            onBlur={() => setHover(null)}
            tabIndex={r.href ? undefined : 0}
            aria-label={`${r.label}: ${r.value}${unit}${below ? `, below ${thresholdLabel}` : ''}`}
          >
            <span className="bar-label">
              <span className="truncate">{r.label}</span>
              {below && (
                <span className="flag-warn">
                  <Icon name="alert" size={11} /> Low
                </span>
              )}
            </span>
            <span className="bar-track">
              <span className="bar-fill" style={{ width: r.value ? pct(r.value) : 0 }} />
              {threshold !== undefined && <span className="bar-threshold" style={{ left: pct(threshold) }} />}
            </span>
            <span className="bar-value">
              {r.value}
              {unit}
              {r.share !== undefined && <span className="bar-share">{r.share}%</span>}
            </span>
            {hover === r.key && r.tooltip && <span className="bar-tooltip">{r.tooltip}</span>}
          </Row>
        )
      })}
      {threshold !== undefined && (
        <p className="bar-legend">
          <span className="threshold-swatch" /> {thresholdLabel}
        </p>
      )}
    </div>
  )
}
