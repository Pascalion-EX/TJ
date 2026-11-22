import { api } from './api.js'

export function customerReviewTaskId(path) {
  return /^\/customer-review\/([a-f0-9]{24})$/i.exec(path)?.[1] || null
}

export function customerHandoffTaskId(path) {
  return /^\/employee\/confirmation\/([a-f0-9]{24})$/i.exec(path)?.[1] || null
}

export function reviewHeaders(token) {
  return { Authorization: `Bearer ${token}` }
}

export function customerReviewApi(taskId, token, options = {}) {
  const { confirm, ...request } = options
  return api(`/customer-reviews/${taskId}${confirm ? '/confirm' : ''}`, {
    ...request,
    credentials: 'omit',
    headers: { ...request.headers, ...reviewHeaders(token) },
    cache: 'no-store',
  })
}
