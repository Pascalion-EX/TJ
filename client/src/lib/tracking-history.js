import { TRACKING_RETENTION_DAYS } from '../../../shared/tracking.js'
import { api } from './api.js'

export function trackingSessionExpiry(session) {
  return session.expiresAt
    ? Date.parse(session.expiresAt)
    : Date.parse(session.startedAt) + TRACKING_RETENTION_DAYS * 86400000
}

export function needsTrackingPath(path, liveSession) {
  if (!path || path.next || (path.session.active && !liveSession)) return true

  const lastFix = path.points.at(-1)?.recordedAt || ''
  // The roster can see the latest fix before the point history write finishes.
  return [liveSession, path.session].some(
    (session) => (session?.lastPoint?.recordedAt || '') > lastFix,
  )
}

export async function loadTrackingPath(id, path, signal, onPage) {
  let points = path?.points || []
  let after = points.at(-1)?._id
  while (!signal.aborted) {
    const page = await api(
      `/tracking/sessions/${id}${after ? `?after=${after}` : ''}`,
      { signal, cache: 'no-store' },
    )
    if (signal.aborted) return
    if (page.points.length) points = [...points, ...page.points]
    onPage({ session: page.session, points, next: page.next })
    if (!page.next) return
    after = page.next
  }
}
