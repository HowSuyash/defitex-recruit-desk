import { useCallback, useEffect, useState } from 'react'
import { api } from './api'

// Load `path` (with optional query params) and reload whenever `key` changes.
// Responses to an older request (e.g. while typing in a filter) are ignored.
export default function useApi(path, params, key) {
  const [result, setResult] = useState({ data: null, error: '', forRequest: null })
  const [tick, setTick] = useState(0)
  const paramJson = JSON.stringify(params ?? {})
  const request = path ? `${path}|${paramJson}|${key}|${tick}` : null

  useEffect(() => {
    if (!request) return undefined
    let current = true
    api(path, { params: JSON.parse(paramJson) })
      .then((data) => current && setResult({ data, error: '', forRequest: request }))
      .catch((err) => current && setResult((r) => ({ ...r, error: err.message, forRequest: request })))
    return () => {
      current = false
    }
  }, [request, path, paramJson])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return {
    data: result.data,
    error: result.error,
    loading: request !== null && result.forRequest !== request,
    reload,
  }
}
