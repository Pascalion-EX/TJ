export const TRACKING_INTERVAL_MS = 15000
export const TRACKING_STALE_MS = 90000
export const TRACKING_RETENTION_DAYS = 30
export const TRACKING_MAX_SESSION_MS = 12 * 60 * 60 * 1000
export const TRACKING_MAX_ACCURACY_METRES = 200
export const MAP_BOUNDS = [30.75, 29.65, 32.05, 30.4]
export const MAP_REGION = 'Cairo, Giza, New Cairo & New Administrative Capital'

export function locationState(session, now = Date.now()) {
  if (!session?.active || new Date(session.validUntil).getTime() <= now)
    return 'stopped'
  if (!session.lastPoint) return 'unavailable'
  return now - new Date(session.lastPoint.recordedAt).getTime() >
    TRACKING_STALE_MS
    ? 'stale'
    : 'live'
}
