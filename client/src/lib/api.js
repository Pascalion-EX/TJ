const apiBase = (import.meta.env?.VITE_API_URL || '/api').replace(/\/$/, '')

export function apiUrl(path) {
  return `${apiBase}/${path.replace(/^\//, '')}`
}

export async function api(path, options = {}) {
  const response = await fetch(apiUrl(path), {
    credentials: 'include',
    ...options,
  })
  if (response.status === 204) return null
  const contentType = response.headers.get('content-type') || ''

  if (!contentType.includes('application/json')) {
    throw new Error(
      'Expected a JSON API response. Check the API URL and server.',
    )
  }

  const data = await response.json()

  if (!response.ok) {
    const error = new Error(
      data.message || `Request failed (${response.status})`,
    )
    error.status = response.status
    throw error
  }

  return data
}
