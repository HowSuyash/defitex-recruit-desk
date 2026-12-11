import { api } from './api'
import { stageLabel } from './constants'

// Move a candidate through the server (which applies the role and stage rules) and report the outcome.
export async function moveCandidate({ id, name, stage }, toast) {
  try {
    await api(`/candidates/${id}/move/`, { method: 'POST', body: { stage } })
    toast(`${name} is now at ${stageLabel(stage)}. It's in the audit log.`, { title: 'Stage updated' })
    return true
  } catch (err) {
    toast(err.message, { tone: 'error', title: `Could not move ${name}` })
    return false
  }
}
