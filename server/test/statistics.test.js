import assert from 'node:assert/strict'
import { before, beforeEach, test } from 'node:test'
import express from 'express'
import mongoose from 'mongoose'
import request from 'supertest'
import { DateTime } from 'luxon'
import User from '../src/models/user.model.js'
import Activity from '../src/models/activity.model.js'
import { trackActivity } from '../src/middleware/activity.middleware.js'
import { statisticsFilters } from '../src/services/statistics.service.js'
import { configureTestAuth, sessionCookie } from '../test-support/auth.js'

configureTestAuth()

const accounts = ['Admin', 'Moderator', 'Employess'].map((role) => ({
  _id: new mongoose.Types.ObjectId(),
  publicName: `${role} name`,
  username: role.toLowerCase(),
  roles: [role],
  sessionVersion: '0',
  password: 'never-store-this-password',
}))
const [admin, moderator, employee] = accounts
let app, trackedApp, entries, pipeline, facet

before(async () => {
  app = (await import('../src/app.js')).default
})

beforeEach((t) => {
  entries = []
  pipeline = null
  facet = {
    summary: [],
    byRole: [],
    byAction: [],
    daily: [],
    people: [],
    recent: [],
  }
  t.mock.method(
    User.collection,
    'findOne',
    async (filter) =>
      accounts.find((user) =>
        filter.username
          ? user.username === filter.username
          : user._id.equals(filter._id),
      ) || null,
  )
  t.mock.method(Activity, 'aggregate', async (stages) => {
    pipeline = stages
    return [facet]
  })
  trackedApp = express()
  trackedApp.use(trackActivity(async (entry) => entries.push(entry)))
  trackedApp.use(app)
})

test('statistics require an existing Admin session, including direct API requests', async () => {
  await request(app).get('/api/admin/statistics').expect(401)
  await request(app)
    .get('/api/admin/statistics')
    .set('Cookie', 'tj_session=invalid')
    .expect(401)
  for (const user of [moderator, employee]) {
    await request(app)
      .get('/api/admin/statistics')
      .set('Cookie', sessionCookie(user))
      .set('X-User-Role', 'Admin')
      .query({ role: 'Admin' })
      .expect(403)
  }
  assert.equal(pipeline, null)
  const response = await request(app)
    .get('/api/admin/statistics')
    .set('Cookie', sessionCookie(admin))
    .expect(200)
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.equal(response.body.summary.totalActions, 0)
  assert.equal(response.body.summary.activePeople, 0)
})

test('statistics permissions follow stored roles after an Admin is demoted', async (t) => {
  t.mock.method(User.collection, 'findOne', async () => ({
    ...admin,
    roles: ['Moderator'],
  }))
  await request(app)
    .get('/api/admin/statistics')
    .set('Cookie', sessionCookie(admin))
    .expect(403)
  assert.equal(pipeline, null)
})

test('date, role, and person filters apply before every aggregation and pagination', async () => {
  const response = await request(app)
    .get('/api/admin/statistics')
    .set('Cookie', sessionCookie(admin))
    .query({
      from: '2026-01-15',
      to: '2026-01-16',
      role: 'Moderator',
      userId: moderator._id.toString(),
      page: '2',
    })
    .expect(200)
  const match = pipeline[0].$match
  assert.equal(match.createdAt.$gte.toISOString(), '2026-01-14T22:00:00.000Z')
  assert.equal(match.createdAt.$lt.toISOString(), '2026-01-16T22:00:00.000Z')
  assert.equal(match.actorRole, 'Moderator')
  assert.ok(match.actorId.equals(moderator._id))
  const facets = pipeline[1].$facet
  assert.equal(facets.recent[1].$skip, 20)
  assert.equal(facets.recent[2].$limit, 20)
  assert.equal(
    facets.daily[0].$group._id.$dateToString.timezone,
    'Africa/Cairo',
  )
  assert.deepEqual(response.body.daily, [
    { date: '2026-01-15', count: 0 },
    { date: '2026-01-16', count: 0 },
  ])
})

test('statistics fill missing days and actions and keep summary totals separate from recent pages', async () => {
  facet = {
    summary: [
      {
        totalActions: 27,
        activePeople: 2,
        signIns: 3,
        eventsCreated: 4,
        eventsCancelled: 1,
      },
    ],
    byRole: [{ role: 'Moderator', count: 27, activePeople: 2 }],
    byAction: [{ _id: 'event.created', count: 4 }],
    daily: [{ _id: '2026-01-16', count: 27 }],
    people: [
      {
        _id: moderator._id,
        name: moderator.publicName,
        role: 'Moderator',
        count: 27,
      },
    ],
    recent: [
      {
        _id: new mongoose.Types.ObjectId(),
        actorId: moderator._id,
        actorName: moderator.publicName,
        actorRole: 'Moderator',
        action: 'event.created',
        subjectName: 'Installation',
      },
    ],
  }
  const { body } = await request(app)
    .get('/api/admin/statistics')
    .set('Cookie', sessionCookie(admin))
    .query({ from: '2026-01-15', to: '2026-01-16', userId: '' })
    .expect(200)
  assert.equal(body.summary.totalActions, 27)
  assert.equal(body.recent.length, 1)
  assert.equal(body.recent[0].label, 'Created an event')
  assert.equal(
    body.byAction.find((item) => item.action === 'auth.login').count,
    0,
  )
  assert.equal(
    body.byRole.find((item) => item.role === 'Employess').activePeople,
    0,
  )
  assert.deepEqual(
    body.daily.map((item) => item.count),
    [0, 27],
  )
  assert.deepEqual(body.pagination, {
    page: 1,
    pageSize: 20,
    total: 27,
    pages: 2,
  })
})

test('invalid dates, ranges, roles, users, and pages return 400 before querying activity', async () => {
  for (const query of [
    { from: '2026-02-30' },
    { from: 'invalid' },
    { from: '2026-01-17', to: '2026-01-15' },
    { from: '2024-01-01', to: '2026-01-01' },
    { role: 'Manager' },
    { role: ['Admin', 'Moderator'] },
    { userId: 'invalid' },
    { userId: { $ne: '' } },
    { page: '0' },
    { page: '-1' },
    { page: '1.5' },
    { page: '1000000' },
  ]) {
    await request(app)
      .get('/api/admin/statistics')
      .set('Cookie', sessionCookie(admin))
      .query(query)
      .expect(400)
  }
  assert.equal(pipeline, null)
})

test('a one-day statistics period follows Cairo daylight-saving boundaries', () => {
  const filters = statisticsFilters({ from: '2026-04-24', to: '2026-04-24' })
  assert.equal(filters.end.diff(filters.start, 'hours').hours, 23)
  const defaults = statisticsFilters(
    {},
    DateTime.fromISO('2026-01-30', { zone: 'Africa/Cairo' }),
  )
  assert.equal(defaults.from, '2026-01-01')
  assert.equal(defaults.to, '2026-01-30')
})

test('database outages return an actionable statistics error', async (t) => {
  t.mock.method(Activity, 'aggregate', async () => {
    throw new Error('Database disconnected')
  })
  const response = await request(app)
    .get('/api/admin/statistics')
    .set('Cookie', sessionCookie(admin))
    .expect(503)
  assert.match(response.body.message, /working MongoDB connection/)
})

test('Employee and Moderator portal visits record server-verified identities and roles', async () => {
  for (const [user, path] of [
    [employee, '/api/employee/me'],
    [moderator, '/api/mod/me'],
  ]) {
    await request(trackedApp)
      .get(path)
      .set('Cookie', sessionCookie(user))
      .set('X-User-Role', 'Admin')
      .query({ password: 'never-persist-query', role: 'Admin' })
      .expect(200)
  }
  assert.deepEqual(
    entries.map((entry) => [entry.actorRole, entry.action, entry.subjectName]),
    [
      ['Employess', 'portal.viewed', 'Employee portal'],
      ['Moderator', 'portal.viewed', 'Moderator portal'],
    ],
  )
  assert.equal(entries[0].actorUsername, employee.username)
  assert.equal(JSON.stringify(entries).includes('never-'), false)
  assert.equal(JSON.stringify(entries).includes('tj_session'), false)
})

test('failed requests, session restoration, and statistics refreshes do not create activity', async () => {
  await request(trackedApp)
    .get('/api/mod/me')
    .set('Cookie', sessionCookie(employee))
    .expect(403)
  await request(trackedApp).get('/api/admin/me').expect(401)
  await request(trackedApp)
    .get('/api/mod/events')
    .set('Cookie', sessionCookie(moderator))
    .expect(400)
  await request(trackedApp)
    .get('/api/auth/me')
    .set('Cookie', sessionCookie(employee))
    .expect(200)
  await request(trackedApp)
    .get('/api/admin/statistics')
    .set('Cookie', sessionCookie(admin))
    .expect(200)
  assert.deepEqual(entries, [])
})

test('successful login and logout are recorded without credentials; anonymous logout stays idempotent', async (t) => {
  t.mock.method(User.prototype, 'verifyPassword', async () => true)
  await request(trackedApp)
    .post('/api/auth/login')
    .send({ username: employee.username, password: 'private-password-value' })
    .expect(200)
  await request(trackedApp)
    .post('/api/auth/logout')
    .set('Cookie', sessionCookie(employee))
    .expect(204)
  await request(trackedApp).post('/api/auth/logout').expect(204)
  await request(trackedApp)
    .post('/api/auth/logout')
    .set('Cookie', 'tj_session=invalid')
    .expect(204)
  assert.deepEqual(
    entries.map((entry) => entry.action),
    ['auth.login', 'auth.logout'],
  )
  assert.equal(JSON.stringify(entries).includes('password'), false)
  assert.equal(JSON.stringify(entries).includes('sessionVersion'), false)
})

test('logout still clears cookies when the database is unavailable', async (t) => {
  t.mock.method(User.collection, 'findOne', async () => {
    throw new Error('Database unavailable')
  })
  const response = await request(trackedApp)
    .post('/api/auth/logout')
    .set('Cookie', sessionCookie(employee))
    .expect(204)
  assert.match(response.headers['set-cookie'][0], /Expires=Thu, 01 Jan 1970/)
  assert.deepEqual(entries, [])
})

test('activity storage retains only explicit, validated fields', async () => {
  const record = new Activity({
    actorId: employee._id,
    actorName: employee.publicName,
    actorUsername: employee.username,
    actorRole: 'Employess',
    action: 'auth.login',
    password: 'private-password',
    cookie: 'private-cookie',
    sessionVersion: 'private-version',
  })
  await record.validate()
  const serialized = JSON.stringify(record)
  assert.equal(serialized.includes('private-'), false)
  record.action = 'arbitrary.untrusted.action'
  await assert.rejects(record.validate(), /not a valid enum value/)
})
