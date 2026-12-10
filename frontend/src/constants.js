export const STAGES = [
  { value: 'applied', label: 'Applied' },
  { value: 'screening', label: 'Screening' },
  { value: 'interview', label: 'Interview' },
  { value: 'offer', label: 'Offer' },
  { value: 'hired', label: 'Hired' },
  { value: 'rejected', label: 'Rejected' },
]

export const stageLabel = (value) => STAGES.find((s) => s.value === value)?.label ?? value

const ORDER = ['applied', 'screening', 'interview', 'offer', 'hired']

// Mirrors the server's rule so the UI only offers moves that will work.
// The server still checks every move; this is just to avoid dead-end buttons.
export function allowedMoves(stage, role) {
  if (role === 'admin') return STAGES.map((s) => s.value).filter((s) => s !== stage)
  if (stage === 'hired' || stage === 'rejected') return []
  const later = ORDER.slice(ORDER.indexOf(stage) + 1)
  return [...later, 'rejected']
}

export const noticeText = (days) =>
  days === null || days === undefined ? 'Notice unknown' : days === 0 ? 'Immediate' : `${days}d notice`

export const DEMO_USERS = [
  { username: 'admin', role: 'Admin', blurb: 'Everything, incl. jobs and CSV import' },
  { username: 'riya', role: 'Recruiter', blurb: 'Owns Backend + Data Analyst jobs' },
  { username: 'kabir', role: 'Recruiter', blurb: 'Owns Frontend + HR jobs' },
  { username: 'meera', role: 'Viewer', blurb: 'Hiring manager, read-only' },
]

// The compare endpoint accepts 2 to 5 candidates.
export const MAX_COMPARE = 5
