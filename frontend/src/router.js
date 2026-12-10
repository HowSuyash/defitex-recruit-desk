import { useEffect, useState } from 'react'

// Hash routes: #/jobs/3?tab=ranking -> { page: 'jobs', id: '3', query }
export function parseHash() {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [path, search = ''] = raw.split('?')
  const parts = path.split('/').filter(Boolean)
  return { page: parts[0] || 'dashboard', id: parts[1] ?? null, query: new URLSearchParams(search) }
}

export function useRoute() {
  const [route, setRoute] = useState(parseHash)
  useEffect(() => {
    const onChange = () => setRoute(parseHash())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

export function link(path, params) {
  const query = params
    ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''))
    : null
  const qs = query && [...query].length ? `?${query}` : ''
  return `#/${path}${qs}`
}

export function navigate(path, params) {
  window.location.hash = link(path, params)
}
