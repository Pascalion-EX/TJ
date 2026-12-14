import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  loadTrackingPath,
  needsTrackingPath,
  trackingSessionExpiry,
} from '../src/lib/tracking-history.js'

const point = (id) => ({
  _id: String(id),
  recordedAt: new Date(Date.UTC(2026, 0, 1, 0, id)).toISOString(),
})
const [first, second, third] = [point(1), point(2), point(3)]
const session = { _id: 'session', active: true, lastPoint: first }

test('paths follow the selected session rather than each roster refresh', () => {
  const path = { session, points: [first], next: null }
  assert.equal(needsTrackingPath(path, { ...session }), false)
  assert.equal(needsTrackingPath(path, { ...session, lastPoint: second }), true)
  assert.equal(needsTrackingPath(path, null), true)

  const ended = { ...session, active: false }
  assert.equal(needsTrackingPath({ ...path, session: ended }, null), false)
  assert.equal(
    needsTrackingPath({ ...path, session: ended, next: '1' }, null),
    true,
  )
  assert.equal(
    needsTrackingPath(
      { ...path, session: { ...ended, lastPoint: second } },
      null,
    ),
    true,
  )
})

test('live refreshes append pages starting at the last loaded point', async (t) => {
  const requests = []
  const pages = [
    { session, points: [second], next: second._id },
    { session, points: [third], next: null },
    { session, points: [], next: null },
  ]
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url)
    return Response.json(pages.shift())
  })

  const signal = new AbortController().signal
  let path = { session, points: [first], next: null }
  const update = (page) => (path = page)
  await loadTrackingPath(session._id, path, signal, update)
  const points = path.points
  await loadTrackingPath(session._id, path, signal, update)

  assert.deepEqual(requests, [
    '/api/tracking/sessions/session?after=1',
    '/api/tracking/sessions/session?after=2',
    '/api/tracking/sessions/session?after=3',
  ])
  assert.deepEqual(points, [first, second, third])
  assert.equal(path.points, points)
})

test('a canceled path request cannot publish GPS fixes', async (t) => {
  const controller = new AbortController()
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    controller.abort()
    return Response.json({ session, points: [first], next: first._id })
  })

  await loadTrackingPath(session._id, null, controller.signal, () => {
    assert.fail('An aborted request updated the path')
  })
  assert.equal(fetch.mock.callCount(), 1)
})

test('cached paths use the server retention deadline', () => {
  const startedAt = '2026-01-01T00:00:00.000Z'
  const expiresAt = '2026-01-02T00:00:00.000Z'
  assert.equal(
    trackingSessionExpiry({ startedAt, expiresAt }),
    Date.parse(expiresAt),
  )
  assert.equal(
    trackingSessionExpiry({ startedAt }),
    Date.parse('2026-01-31T00:00:00.000Z'),
  )
})
