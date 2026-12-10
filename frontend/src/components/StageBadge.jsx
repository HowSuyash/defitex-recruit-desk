import { stageLabel } from '../constants'

export default function StageBadge({ stage }) {
  return <span className={`stage stage-${stage}`}>{stageLabel(stage)}</span>
}
