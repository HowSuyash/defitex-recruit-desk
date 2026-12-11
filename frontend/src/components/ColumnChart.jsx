import { useState } from 'react'

/*
 * Vertical columns for one series over time. One hue, a recessive baseline,
 * values labelled on the latest and the peak column only; every column has a
 * hover/focus tooltip, and the whole chart has a text alternative.
 */
export default function ColumnChart({ columns, ariaLabel, height = 140, unit = '' }) {
  const [hover, setHover] = useState(null)
  const max = Math.max(1, ...columns.map((c) => c.value))
  const peak = columns.reduce((best, c, i) => (c.value > columns[best].value ? i : best), 0)
  const last = columns.length - 1

  return (
    <div className="colchart" role="img" aria-label={ariaLabel}>
      <div className="col-plot" style={{ height }}>
        <span className="col-gridline" style={{ bottom: '50%' }} />
        <span className="col-gridline" style={{ bottom: '100%' }} />
        {columns.map((c, i) => {
          const showValue = (i === last || i === peak) && c.value > 0
          return (
            <div
              key={c.key}
              className={`col ${hover === i ? 'hover' : ''}`}
              tabIndex={0}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={c.tooltip}
            >
              <span className="col-bar" style={{ height: `${(c.value / max) * 100}%` }}>
                {(showValue || hover === i) && (
                  <span className="col-value">
                    {c.value}
                    {unit}
                  </span>
                )}
              </span>
              {hover === i && <span className="col-tooltip">{c.tooltip}</span>}
            </div>
          )
        })}
      </div>
      <div className="col-axis">
        {columns.map((c, i) => (
          <span key={c.key} className={i === 0 || i === last || i % 2 === 0 ? '' : 'thin'}>
            {c.label}
          </span>
        ))}
      </div>
    </div>
  )
}
