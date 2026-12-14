import assert from 'node:assert/strict'
import { before, beforeEach, after, test } from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import mongoose from 'mongoose'
import request from 'supertest'
import User from '../src/models/user.model.js'
import EmployeeSchedule from '../src/models/employee-schedule.model.js'
import {
  EmployeeLocation,
  LocationPoint,
  TrackingSession,
} from '../src/models/tracking.model.js'
import { configureTestAuth, sessionCookie } from '../test-support/auth.js'
import { locationState } from '../../shared/tracking.js'

configureTestAuth()
const id = () => new mongoose.Types.ObjectId()
const [employee, other, moderator, admin, upperEmployee] = [
  'Employess',
  'Employess',
  'Moderator',
  'Admin',
  'upperEmployee',
].map((role, i) => ({
  _id: id(),
  username: `user${i}`,
  publicName: `Person ${i}`,
  roles: [role],
  sessionVersion: '0',
}))
const users = [employee, other, moderator, admin, upperEmployee]
const job = {
  _id: id(),
  title: 'Install at Cairo office',
  status: 'in_progress',
  version: 1,
  endAt: new Date(Date.now() + 86400000),
}
let app, sessions, points, cache, jobs, mapsDir
function equal(a, b) {
  return a instanceof mongoose.Types.ObjectId ||
    b instanceof mongoose.Types.ObjectId
    ? String(a) === String(b)
    : a instanceof Date || b instanceof Date
      ? Number(a) === Number(b)
      : a === b
}
function valueAt(doc, key) {
  return key.split('.').reduce((v, part) => v?.[part], doc)
}
function matches(doc, filter) {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === '$or') return expected.some((part) => matches(doc, part))
    const actual = valueAt(doc, key)
    if (
      expected &&
      typeof expected === 'object' &&
      !(expected instanceof Date) &&
      !(expected instanceof mongoose.Types.ObjectId)
    )
      return Object.entries(expected).every(([op, value]) => {
        if (op === '$gt') return actual > value
        if (op === '$gte') return actual >= value
        if (op === '$lt') return actual < value
        if (op === '$lte') return actual <= value
        if (op === '$exists') return (actual !== undefined) === value
        throw new Error(`Unsupported mock comparison ${op}`)
      })
    return (
      equal(actual, expected) || (actual === undefined && expected === null)
    )
  })
}
const post = (path, user, body) =>
  request(app)
    .post(`/api/tracking/${path}`)
    .set('Cookie', sessionCookie(user))
    .send(body)
const get = (path, user = moderator) =>
  request(app).get(`/api/tracking/${path}`).set('Cookie', sessionCookie(user))
async function start(user = employee) {
  const response = await post('start', user, {
    jobId: String(job._id),
    consent: true,
  })
  assert.equal(response.status, 201, JSON.stringify(response.body))
  return response.body.session
}
function fix(session, overrides = {}) {
  return {
    sessionId: session._id,
    latitude: 30.0444,
    longitude: 31.2357,
    accuracy: 15,
    recordedAt: new Date().toISOString(),
    ...overrides,
  }
}
before(async () => {
  mapsDir = await mkdtemp(join(tmpdir(), 'tj-maps-test-'))
  process.env.MAPS_DIRECTORY = mapsDir
  await writeFile(join(mapsDir, 'cairo.pmtiles'), 'PMTiles-map-byte-range-test')
  await writeFile(join(mapsDir, 'assets.ready'), 'ready')
  app = (await import('../src/app.js')).default
})
after(async () => {
  await rm(mapsDir, { recursive: true })
})
beforeEach((t) => {
  sessions = []
  points = []
  cache = []
  jobs = [{ employee: employee._id, events: [{ ...job }] }]
  t.mock.method(
    User.collection,
    'findOne',
    async (filter) => users.find((user) => equal(user._id, filter._id)) || null,
  )
  t.mock.method(User.collection, 'find', async (filter) => ({
    toArray: async () =>
      users.filter(
        (user) => !filter.roles || user.roles[0] === filter.roles[0],
      ),
  }))
  t.mock.method(
    EmployeeSchedule.collection,
    'findOne',
    async (filter) =>
      jobs.find(
        (schedule) =>
          equal(schedule.employee, filter.employee) &&
          schedule.events.some((event) =>
            matches(event, filter.events.$elemMatch),
          ),
      ) || null,
  )
  for (const [model, documents] of [
    [TrackingSession, sessions],
    [LocationPoint, points],
    [EmployeeLocation, cache],
  ]) {
    t.mock.method(
      model.collection,
      'findOne',
      async (filter) => documents.find((doc) => matches(doc, filter)) || null,
    )
    t.mock.method(model.collection, 'find', async (filter, options) => ({
      toArray: async () => {
        const filtered = documents.filter((doc) => matches(doc, filter))
        const [sortKey, direction] = Object.entries(
          options.sort || { _id: 1 },
        )[0]
        filtered.sort(
          (a, b) =>
            String(valueAt(a, sortKey)).localeCompare(
              String(valueAt(b, sortKey)),
            ) * direction,
        )
        return filtered.slice(0, options.limit || Infinity)
      },
    }))
    t.mock.method(model.collection, 'insertOne', async (document) => {
      if (
        model === TrackingSession &&
        sessions.some((s) => equal(s.employee, document.employee) && s.active)
      )
        throw Object.assign(new Error('Duplicate active session'), {
          code: 11000,
        })
      documents.push(document)
      return { acknowledged: true, insertedId: document._id }
    })
    t.mock.method(model.collection, 'updateMany', async (filter, update) => {
      let count = 0
      for (const doc of documents)
        if (matches(doc, filter)) {
          Object.assign(doc, update.$set)
          count++
        }
      return { acknowledged: true, matchedCount: count, modifiedCount: count }
    })
    t.mock.method(model.collection, 'updateOne', async (filter, update) => {
      let doc = documents.find((doc) => matches(doc, filter))
      if (!doc) {
        doc = { _id: id(), employee: filter.employee }
        documents.push(doc)
      }
      Object.assign(doc, update.$set)
      return { acknowledged: true, modifiedCount: 1 }
    })
    t.mock.method(
      model.collection,
      'findOneAndUpdate',
      async (filter, update) => {
        const doc = documents.find((doc) => matches(doc, filter))
        if (!doc) return null
        Object.assign(doc, update.$set)
        return doc
      },
    )
  }
})

test('tracking requires a session cookie, correct portal role and trusted origin', async () => {
  assert.equal((await request(app).get('/api/tracking/live')).status, 401)
  for (const path of ['live', `history/${employee._id}`, `sessions/${id()}`])
    assert.equal((await get(path, employee)).status, 403)
  assert.equal(
    (await post('start', moderator, { jobId: String(job._id), consent: true }))
      .status,
    403,
  )
  assert.equal(
    (
      await request(app)
        .post('/api/tracking/start')
        .set('Cookie', sessionCookie(employee))
        .set('Origin', 'https://bad.example')
        .send({ jobId: String(job._id), consent: true })
    ).status,
    403,
  )
  assert.equal((await get('live', admin)).status, 200)
})
test('upperEmployees can view live tracking and history without employee tracking controls', async () => {
  const session = await start()
  await post('location', employee, fix(session)).expect(200)
  const live = await get('live', upperEmployee).expect(200)
  assert.equal(
    live.body.employees.find((p) => p.employeeId === String(employee._id))
      .session._id,
    session._id,
  )
  const history = await get(`history/${employee._id}`, upperEmployee).expect(
    200,
  )
  assert.equal(history.body.sessions[0]._id, session._id)
  const points = await get(`sessions/${session._id}`, upperEmployee).expect(200)
  assert.equal(points.body.points.length, 1)
  await get('current', upperEmployee).expect(403)
  await post('start', upperEmployee, {
    jobId: String(job._id),
    consent: true,
  }).expect(403)
  await post('location', upperEmployee, fix(session)).expect(403)
  await post('stop', upperEmployee, { sessionId: session._id }).expect(403)
})

test('explicit consent and an owned active job are required; identities cannot be injected', async () => {
  for (const body of [
    { jobId: String(job._id) },
    { jobId: String(job._id), consent: false },
    { jobId: String(job._id), consent: true, employeeId: String(other._id) },
  ])
    assert.equal((await post('start', employee, body)).status, 400)
  assert.equal(
    (await post('start', other, { jobId: String(job._id), consent: true }))
      .status,
    409,
  )
  jobs[0].events[0].status = 'waiting'
  assert.equal(
    (await post('start', employee, { jobId: String(job._id), consent: true }))
      .status,
    409,
  )
  assert.equal(sessions.length, 0)
})
test('retries and simultaneous starts reuse one active session; refresh does not request GPS', async () => {
  const results = await Promise.all([start(), start()])
  assert.equal(results[0]._id, results[1]._id)
  assert.equal(sessions.length, 1)
  const response = await get('current', employee)
  assert.equal(response.body.session._id, results[0]._id)
  assert.equal(response.body.session.state, 'unavailable')
})
test('locations use longitude/latitude order; last fix and history survive ending a session', async () => {
  const session = await start()
  let response = await post('location', employee, fix(session))
  assert.equal(response.status, 200, JSON.stringify(response.body))
  assert.deepEqual(
    response.body.session.lastPoint.location.coordinates,
    [31.2357, 30.0444],
  )
  assert.equal(points.length, 1)
  assert.equal(cache.length, 1)
  response = await get('live')
  assert.equal(
    response.body.employees.find((p) => p.employeeId === String(employee._id))
      .session.state,
    'live',
  )
  assert.equal(
    (await post('stop', employee, { sessionId: session._id })).status,
    200,
  )
  assert.equal(
    (await post('stop', employee, { sessionId: session._id })).status,
    200,
  )
  assert.equal((await get('current', employee)).body.session, null)
  response = await get(`sessions/${session._id}`)
  assert.equal(response.body.points.length, 1)
  assert.equal(response.body.session.active, false)
  assert.equal(
    (await get('live')).body.employees.find(
      (p) => p.employeeId === String(employee._id),
    ).session,
    null,
  )
  assert.equal((await post('location', employee, fix(session))).status, 409)
})
test('another employee cannot upload to or end an owned session', async () => {
  const session = await start()
  assert.equal((await post('location', other, fix(session))).status, 409)
  assert.equal(
    (await post('stop', other, { sessionId: session._id })).status,
    404,
  )
  assert.equal(sessions[0].active, true)
})

test('tracking invalidations distinguish session changes from location uploads', async (t) => {
  const existing = app.get('trackingIO')
  const events = []
  app.set('trackingIO', {
    to(room) {
      assert.equal(room, 'tracking-supervisors')
      return { emit: (...args) => events.push(args) }
    },
  })
  t.after(() => app.set('trackingIO', existing))

  const session = await start()
  await post('location', employee, fix(session)).expect(200)
  await post('stop', employee, { sessionId: session._id }).expect(200)
  assert.deepEqual(events, [
    ['tracking:changed', { sessionsChanged: true }],
    ['tracking:changed', { sessionsChanged: false }],
    ['tracking:changed', { sessionsChanged: true }],
  ])
})
test('invalid coordinates, accuracy, timestamps and unknown fields are rejected', async () => {
  const session = await start()
  for (const override of [
    { latitude: 91 },
    { longitude: -181 },
    { latitude: '30' },
    { latitude: null },
    { accuracy: -1 },
    { accuracy: 201 },
    { accuracy: '10' },
    { recordedAt: 'invalid' },
    { recordedAt: '2026-01-01T10:00:00' },
    { recordedAt: new Date(Date.now() - 130000).toISOString() },
    { recordedAt: new Date(Date.now() + 20000).toISOString() },
    { employeeId: String(other._id) },
  ])
    assert.equal(
      (await post('location', employee, fix(session, override))).status,
      400,
      JSON.stringify(override),
    )
  assert.equal(points.length, 0)
})
test('rate gate is persisted, rejects duplicate and out of order fixes across clients', async () => {
  const session = await start()
  const body = fix(session)
  const responses = await Promise.all([
    post('location', employee, body),
    post('location', employee, body),
  ])
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 429])
  assert.equal(points.length, 1)
  sessions[0].lastPoint.receivedAt = new Date(Date.now() - 16000)
  assert.equal((await post('location', employee, body)).status, 429)
})
test('an ended or restarted job cannot reuse its previous tracking session', async () => {
  const session = await start()
  jobs[0].events[0].version = 3
  assert.equal((await post('location', employee, fix(session))).status, 409)
  assert.equal(sessions[0].active, false)
  assert.equal(sessions[0].endReason, 'job_ended')
})
test('the job deadline limits tracking and rejects fixes from older sessions', async (t) => {
  const now = Date.now()
  const deadline = new Date(now + 1000)
  t.mock.timers.enable({ apis: ['Date'], now })
  jobs[0].events[0].endAt = new Date(deadline.getTime() - 6 * 60 * 60 * 1000)
  const session = await start()
  assert.equal(session.validUntil, deadline.toISOString())

  t.mock.timers.setTime(deadline.getTime())
  const { employees } = (await get('live').expect(200)).body
  assert.equal(
    employees.find(({ employeeId }) => employeeId === String(employee._id))
      .session,
    null,
  )
  await post('start', employee, {
    jobId: String(job._id),
    consent: true,
  }).expect(409)

  // Older sessions could have a tracking limit later than the job's deadline.
  sessions[0].validUntil = new Date(deadline.getTime() + 60000)
  await post('location', employee, fix(session)).expect(409)
  assert.equal(sessions[0].active, false)
  assert.equal(points.length, 0)
})
test('sessions expire after twelve hours and data beyond retention is inaccessible', async () => {
  const session = await start()
  sessions[0].validUntil = new Date(Date.now() - 1)
  assert.equal((await get('current', employee)).body.session, null)
  assert.equal(sessions[0].endReason, 'expired')
  sessions[0].expiresAt = new Date(Date.now() - 1)
  assert.equal((await get(`sessions/${session._id}`)).status, 404)
  assert.equal((await get(`history/${employee._id}`)).body.sessions.length, 0)
})
test('history cursors are validated and session history is paginated without loss', async () => {
  const session = await start()
  assert.equal((await get(`history/${employee._id}?before=bad`)).status, 400)
  assert.equal((await get(`sessions/${session._id}?after=bad`)).status, 400)
  for (let i = 0; i < 1002; i++)
    points.push({
      _id: id(),
      employee: employee._id,
      session: new mongoose.Types.ObjectId(session._id),
      location: { type: 'Point', coordinates: [31.2, 30.1] },
      accuracy: 10,
      recordedAt: new Date(),
      receivedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000),
    })
  const first = await get(`sessions/${session._id}`)
  assert.equal(first.body.points.length, 1000)
  assert.equal(
    first.body.session.expiresAt,
    sessions[0].expiresAt.toISOString(),
  )
  const second = await get(`sessions/${session._id}?after=${first.body.next}`)
  assert.equal(second.body.points.length, 2)
  assert.equal(second.body.next, null)

  const cursor = second.body.points.at(-1)._id
  const lastPoint = { ...points.at(-1), _id: id() }
  points.push(lastPoint)
  const delta = await get(`sessions/${session._id}?after=${cursor}`).expect(200)
  assert.deepEqual(
    delta.body.points.map((point) => point._id),
    [String(lastPoint._id)],
  )
  assert.equal(delta.body.next, null)
})
test('map archives require authentication and support byte range requests', async () => {
  assert.equal((await request(app).get('/api/maps/cairo.pmtiles')).status, 401)
  let response = await request(app)
    .get('/api/maps/config')
    .set('Cookie', sessionCookie(moderator))
  assert.equal(response.body.available, true)
  response = await request(app)
    .get('/api/maps/cairo.pmtiles')
    .set('Cookie', sessionCookie(moderator))
    .set('Range', 'bytes=0-6')
  assert.equal(response.status, 206)
  assert.match(response.headers['content-range'], /^bytes 0-6\//)
  assert.equal(response.headers['accept-ranges'], 'bytes')
  assert.match(response.headers['cache-control'], /private/)
  assert.equal(response.body.toString(), 'PMTiles')
  assert.equal(
    (
      await request(app)
        .get('/api/maps/.env')
        .set('Cookie', sessionCookie(moderator))
    ).status,
    404,
  )
})
test('freshness uses recorded GPS time rather than upload time', () => {
  const session = {
    active: true,
    validUntil: new Date(Date.now() + 60000),
    lastPoint: {
      recordedAt: new Date(Date.now() - 100000),
      receivedAt: new Date(),
    },
  }
  assert.equal(locationState(session), 'stale')
  session.lastPoint = null
  assert.equal(locationState(session), 'unavailable')
})
test('history, cache and session models have TTL indexes and active-session uniqueness', () => {
  for (const model of [TrackingSession, LocationPoint, EmployeeLocation])
    assert.ok(
      model.schema
        .indexes()
        .some(
          ([keys, options]) =>
            keys.expiresAt && options.expireAfterSeconds === 0,
        ),
    )
  assert.ok(
    TrackingSession.schema
      .indexes()
      .some(
        ([keys, options]) =>
          keys.employee &&
          options.unique &&
          options.partialFilterExpression.active,
      ),
  )
  assert.ok(
    LocationPoint.schema
      .indexes()
      .some(([keys]) => keys.location === '2dsphere'),
  )
  assert.ok(
    LocationPoint.schema
      .indexes()
      .some(([keys]) => keys.session === 1 && keys._id === 1),
  )
})
