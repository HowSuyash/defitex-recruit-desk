// Small fetch wrapper: adds the auth token, parses JSON, and turns
// Django REST Framework error shapes into one readable message.

const TOKEN_KEY = 'recruit-desk-token'

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (token) =>
  token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY)

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.status = status
    this.data = data
  }
}

function messageFrom(data, status) {
  if (!data) return `Request failed (${status})`
  if (typeof data === 'string') return data
  if (Array.isArray(data)) return data.join(' ')
  if (data.detail) return String(data.detail)
  return Object.entries(data)
    .map(([field, errors]) => {
      const text = Array.isArray(errors) ? errors.join(' ') : String(errors)
      return field === 'non_field_errors' ? text : `${field.replaceAll('_', ' ')}: ${text}`
    })
    .join(' ')
}

export async function api(path, { method = 'GET', body, form, params } = {}) {
  const headers = {}
  const token = getToken()
  if (token) headers.Authorization = `Token ${token}`

  let payload
  if (form) {
    payload = form // FormData: the browser sets the multipart boundary itself
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  let url = `/api${path}`
  if (params) {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''),
    )
    if ([...query].length) url += `?${query}`
  }

  const response = await fetch(url, { method, headers, body: payload })
  if (response.status === 401) {
    setToken(null)
    window.dispatchEvent(new Event('auth:expired'))
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(messageFrom(data, response.status), response.status, data)
  return data
}
