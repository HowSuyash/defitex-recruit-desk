import { allowedMoves, stageLabel } from '../constants'
import Icon from './Icon'
import StageBadge from './StageBadge'
import { Menu } from './ui'

/*
 * "Move to…" dropdown. It only offers moves the stage rule allows for this role;
 * the server still checks every move and its answer is what the caller shows.
 */
export default function StageMenu({ stage, role, onMove, size = '', align = 'right', label = 'Move to stage', disabled = false }) {
  const moves = allowedMoves(stage, role)
  if (!moves.length) return null
  return (
    <Menu
      align={align}
      label={label}
      items={[
        { heading: true, label: 'Move to' },
        ...moves.map((s) => ({
          key: s,
          label: stageLabel(s),
          render: <StageBadge stage={s} />,
          tone: s === 'rejected' ? 'danger' : '',
          onClick: () => onMove(s),
        })),
      ]}
      trigger={({ toggle, props }) => (
        <button className={`stage-trigger ${size}`} onClick={toggle} disabled={disabled} {...props}>
          {size === 'icon' ? <Icon name="arrow" size={14} /> : <>Move to <Icon name="chevron-down" size={14} /></>}
        </button>
      )}
    />
  )
}
