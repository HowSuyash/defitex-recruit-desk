import { Chip, ScoreMeter } from './ui'
import Icon from './Icon'

/* The full, explained result of matching one candidate to one job (GET /intelligence/match/). */
export default function MatchView({ analysis, compact = false }) {
  const a = analysis
  const missingInfo = a.gaps.filter((g) => g.kind === 'missing_info')
  const negative = a.gaps.filter((g) => g.kind === 'negative_evidence')

  return (
    <div className="match-view">
      <div className="match-score">
        <div>
          <div className="match-number">{a.score === null ? '—' : `${a.score}%`}</div>
          <div className="small muted">
            {a.score === null ? 'Not scored' : `match · based on ${a.coverage}% of the criteria`}
          </div>
        </div>
        <p className="match-explanation">{a.explanation}</p>
      </div>

      {a.components?.length > 0 && (
        <div className="components">
          {a.components.map((c) => (
            <div key={c.name} className={`component ${c.status}`}>
              <span className="component-name">
                {c.name} <span className="muted small">· weight {c.weight}</span>
              </span>
              {c.status === 'measured' ? (
                <ScoreMeter score={Math.round(c.score * 100)} size="sm" />
              ) : (
                <Chip tone="neutral" title="Left out of the score instead of counting against the candidate">
                  Not measured
                </Chip>
              )}
              <span className="small muted component-detail">{c.detail}</span>
            </div>
          ))}
        </div>
      )}

      <div className={compact ? '' : 'match-grid'}>
        <div>
          <h3>Skills found</h3>
          <div className="chips">
            {a.matched_skills.map((m) => (
              <Chip
                key={m.skill}
                tone={m.kind === 'implied' ? 'implied' : 'good'}
                title={`${m.kind === 'implied' ? `Implied by ${m.via}. ` : ''}From ${m.source}: “${m.quote}”`}
              >
                <Icon name="check" size={12} /> {m.skill}
                {m.kind === 'implied' && <span className="chip-note">via {m.via}</span>}
                {!m.required && <span className="chip-note">preferred</span>}
              </Chip>
            ))}
            {a.matched_skills.length === 0 && <span className="muted small">None found in the profile.</span>}
          </div>
          <h3>Not found in the profile</h3>
          <div className="chips">
            {a.missing_skills.map((m) => (
              <Chip key={m.skill} tone="missing" title="Not mentioned in the record. That is missing information, not proof they lack it.">
                <Icon name="minus" size={12} /> {m.skill}
                <span className="chip-note">{m.required ? 'required' : 'preferred'}</span>
              </Chip>
            ))}
            {a.missing_skills.length === 0 && <span className="muted small">Nothing missing.</span>}
          </div>
        </div>

        <div>
          <h3>Strengths</h3>
          <ul className="evidence-list good">
            {a.strengths.map((s) => (
              <li key={s}>
                <Icon name="check" size={14} /> {s}
              </li>
            ))}
            {a.strengths.length === 0 && <li className="muted">None recorded.</li>}
          </ul>
          {negative.length > 0 && (
            <>
              <h3>Evidence against</h3>
              <ul className="evidence-list bad">
                {negative.map((g) => (
                  <li key={g.text}>
                    <Icon name="x" size={14} /> {g.text}
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3>Missing information</h3>
          <ul className="evidence-list neutral">
            {missingInfo.map((g) => (
              <li key={g.text}>
                <Icon name="info" size={14} /> {g.text}
              </li>
            ))}
            {missingInfo.length === 0 && <li className="muted">Nothing important is missing.</li>}
          </ul>
        </div>
      </div>

      {!compact && (a.relevant_experience?.length > 0 || a.relevant_projects?.length > 0) && (
        <div className="match-grid">
          {a.relevant_experience?.length > 0 && (
            <div>
              <h3>Relevant experience</h3>
              <ul className="quote-list">
                {a.relevant_experience.map((e) => (
                  <li key={e.text}>
                    “{e.text}” <span className="muted small">{e.skills.join(', ')}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {a.relevant_projects?.length > 0 && (
            <div>
              <h3>Relevant projects</h3>
              <ul className="quote-list">
                {a.relevant_projects.map((p) => (
                  <li key={p.text}>
                    “{p.text}” <span className="muted small">{p.skills.join(', ')}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <p className="fairness">
        <Icon name="shield" size={14} /> {a.not_used} The score helps you decide; it never rejects anyone.
      </p>
    </div>
  )
}
