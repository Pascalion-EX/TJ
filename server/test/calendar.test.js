import assert from 'node:assert/strict'
import { before, beforeEach, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import express from 'express'
import { trackActivity } from '../src/middleware/activity.middleware.js'
import User from '../src/models/user.model.js'
import EmployeeSchedule from '../src/models/employee-schedule.model.js'
import { configureTestAuth, sessionCookie } from '../test-support/auth.js'

configureTestAuth()
const users = ['Admin', 'Moderator', 'Employess', 'Employess', 'Employess'].map(
  (role, index) => ({
    _id: new mongoose.Types.ObjectId(),
    username: `user-${index}`,
    publicName: ['Admin', 'Moderator', 'Alice', 'Bob', 'Cara'][index],
    roles: [role],
  }),
)
const [admin, moderator, alice, bob] = users
const startAt = '2026-10-27T09:00:00.000Z'
const endAt = '2026-10-27T10:00:00.000Z'
let app, schedules, activityEntries

before(async () => {
  app = express()
  app.use(trackActivity(async (entry) => activityEntries.push(entry)))
  app.use((await import('../src/app.js')).default)
})

beforeEach((t) => {
  activityEntries = []
  schedules = new Map()
  t.mock.method(
    User.collection,
    'findOne',
    async (filter) =>
      users.find(
        (user) =>
          user._id.equals(filter._id) &&
          (!filter.roles || user.roles[0] === filter.roles[0]),
      ) || null,
  )
  t.mock.method(User.collection, 'find', async (filter) => ({
    toArray: async () =>
      users.filter((user) =>
        filter.roles
          ? user.roles[0] === filter.roles[0]
          : filter._id.$in.some((id) => user._id.equals(id)),
      ),
  }))
  t.mock.method(EmployeeSchedule.collection, 'find', async () => ({
    toArray: async () => [...schedules.values()],
  }))
  t.mock.method(
    EmployeeSchedule.collection,
    'updateOne',
    async (filter, update, options) => {
      if (options.upsert) {
        const key = filter.employee.toString()
        if (!schedules.has(key))
          schedules.set(key, {
            _id: new mongoose.Types.ObjectId(),
            employee: filter.employee,
            employeeName: update.$set.employeeName,
            events: [],
          })
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
      }
      if (update.$push) {
        // Model MongoDB's conditional single-document update, including boundaries.
        const schedule = schedules.get(filter.employee.toString())
        const overlap = filter.events.$not.$elemMatch
        assert.ok(overlap.startAt.$lt instanceof Date)
        assert.ok(overlap.endAt.$gt instanceof Date)
        if (
          !schedule ||
          schedule.events.some(
            (event) =>
              event.startAt < overlap.startAt.$lt &&
              event.endAt > overlap.endAt.$gt,
          )
        )
          return { acknowledged: true, matchedCount: 0, modifiedCount: 0 }
        schedule.events.push(update.$push.events.toObject())
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
      }
      const schedule = [...schedules.values()].find((schedule) =>
        schedule.events.some((event) => event._id.equals(filter['events._id'])),
      )
      if (!schedule)
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0 }
      schedule.events = schedule.events.filter(
        (event) => !event._id.equals(update.$pull.events._id),
      )
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
    },
  )
})

function eventRequest(body = {}, user = moderator) {
  return request(app)
    .post('/api/mod/events')
    .set('Cookie', sessionCookie(user))
    .send({
      title: 'Installation',
      employeeId: alice._id.toString(),
      startAt,
      endAt,
      ...body,
    })
}
function availability(start = startAt, end = endAt, user = moderator) {
  return request(app)
    .get('/api/mod/availability')
    .query({ startAt: start, endAt: end })
    .set('Cookie', sessionCookie(user))
}

test('only Moderators and Admins can access calendar endpoints', async () => {
  for (const user of [moderator, admin]) {
    await availability(startAt, endAt, user).expect(200)
    await request(app)
      .get('/api/mod/events')
      .query({ from: startAt, to: endAt })
      .set('Cookie', sessionCookie(user))
      .expect(200)
  }
  await availability(startAt, endAt, alice).expect(403)
  await eventRequest({}, alice).expect(403)
  await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(alice))
    .expect(403)
  await request(app)
    .delete(`/api/mod/events/${new mongoose.Types.ObjectId()}`)
    .set('Cookie', sessionCookie(alice))
    .expect(403)
  await request(app)
    .get('/api/mod/availability')
    .query({ startAt, endAt })
    .expect(401)
})

test('a job stores its employee, times, notes, and author', async () => {
  const response = await eventRequest({
    title: ' Installation ',
    notes: ' Bring tools. ',
  }).expect(201)
  assert.equal(response.body.event.title, 'Installation')
  assert.equal(response.body.event.notes, 'Bring tools.')
  assert.equal(response.body.event.employee.publicName, 'Alice')
  assert.equal(response.body.event.startAt, startAt)
  const event = schedules.get(alice._id.toString()).events[0]
  assert.ok(event.createdBy.equals(moderator._id))
  assert.ok(event.createdAt instanceof Date)
  const activity = activityEntries.find(
    (entry) => entry.action === 'event.created',
  )
  assert.ok(activity.actorId.equals(moderator._id))
  assert.equal(activity.actorRole, 'Moderator')
  assert.equal(activity.subjectName, 'Installation')
  assert.equal(activity.subjectId, response.body.event._id)
  assert.equal(JSON.stringify(activity).includes('Bring tools'), false)
})

test('overlapping jobs are rejected, while adjacent jobs are allowed', async () => {
  await eventRequest().expect(201)
  for (const [start, end] of [
    [startAt, endAt],
    ['2026-10-27T09:15:00Z', '2026-10-27T09:45:00Z'],
    ['2026-10-27T08:30:00Z', '2026-10-27T10:30:00Z'],
    ['2026-10-27T09:30:00Z', '2026-10-27T10:30:00Z'],
  ]) {
    await eventRequest({ startAt: start, endAt: end }).expect(409)
  }
  await eventRequest({ startAt: endAt, endAt: '2026-10-27T11:00:00Z' }).expect(
    201,
  )
  await eventRequest({
    startAt: '2026-10-27T08:00:00Z',
    endAt: startAt,
  }).expect(201)
  assert.equal(schedules.get(alice._id.toString()).events.length, 3)
})

test('availability lists busy jobs and other free employees for the entire interval', async () => {
  await eventRequest().expect(201)
  await eventRequest({
    title: 'Repair',
    employeeId: bob._id.toString(),
  }).expect(201)
  const response = await availability(
    '2026-10-27T09:30:00Z',
    '2026-10-27T10:30:00Z',
  ).expect(200)
  assert.deepEqual(
    response.body.available.map((employee) => employee.publicName),
    ['Cara'],
  )
  assert.deepEqual(
    response.body.busy.map(({ employee }) => employee.publicName),
    ['Alice', 'Bob'],
  )
  assert.equal(response.body.busy[0].events[0].title, 'Installation')
  assert.equal(response.body.available[0].roles, undefined)
  assert.equal(response.body.available[0].password, undefined)
  const adjacent = await availability(endAt, '2026-10-27T11:00:00Z').expect(200)
  assert.equal(adjacent.body.busy.length, 0)
  assert.equal(adjacent.body.available.length, 3)
})

test('calendar queries include overnight jobs and exclude events ending at the range boundary', async () => {
  await eventRequest({ startAt: '2026-10-26T22:00:00Z', endAt: endAt }).expect(
    201,
  )
  const response = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.equal(response.body.events.length, 1)
  const after = await request(app)
    .get('/api/mod/events')
    .query({ from: endAt, to: '2026-10-27T11:00:00Z' })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.equal(after.body.events.length, 0)
})

test('invalid dates, ranges, fields, and non-employee assignments are rejected before booking', async () => {
  for (const body of [
    { title: '' },
    { title: 'a'.repeat(141) },
    { notes: 'a'.repeat(2001) },
    { employeeId: 'invalid' },
    { employeeId: moderator._id.toString() },
    { employeeId: new mongoose.Types.ObjectId().toString() },
    { startAt: endAt },
    { endAt: startAt },
    { startAt: '2026-02-30T09:00:00Z' },
    { startAt: '2026-10-27T09:00' },
    { createdBy: admin._id.toString() },
  ]) {
    await eventRequest(body).expect(400)
  }
  assert.equal(schedules.size, 0)
  await availability(endAt, startAt).expect(400)
  await request(app)
    .get('/api/mod/events')
    .set('Cookie', sessionCookie(moderator))
    .expect(400)
})

test('concurrent requests use a conditional atomic write and only one overlapping job is stored', async () => {
  const responses = await Promise.all([
    eventRequest({ title: 'First' }),
    eventRequest({ title: 'Second' }),
  ])
  assert.deepEqual(
    responses.map((response) => response.status).sort(),
    [201, 409],
  )
  assert.equal(schedules.get(alice._id.toString()).events.length, 1)
  assert.equal(
    activityEntries.filter((entry) => entry.action === 'event.created').length,
    1,
  )
})

test('cancelling an event frees the employee and missing events return 404', async () => {
  const response = await eventRequest().expect(201)
  const path = `/api/mod/events/${response.body.event._id}`
  await request(app)
    .delete(path)
    .set('Cookie', sessionCookie(admin))
    .expect(204)
  const available = await availability().expect(200)
  assert.equal(available.body.busy.length, 0)
  assert.ok(
    available.body.available.some(
      (employee) => employee._id === alice._id.toString(),
    ),
  )
  await request(app)
    .delete(path)
    .set('Cookie', sessionCookie(moderator))
    .expect(404)
  await request(app)
    .delete('/api/mod/events/invalid')
    .set('Cookie', sessionCookie(moderator))
    .expect(400)
  const cancellations = activityEntries.filter(
    (entry) => entry.action === 'event.cancelled',
  )
  assert.equal(cancellations.length, 1)
  assert.equal(cancellations[0].actorRole, 'Admin')
  assert.equal(cancellations[0].subjectId, response.body.event._id)
})

test('the model enforces event boundaries and unique employee schedules', async () => {
  assert.ok(
    EmployeeSchedule.schema
      .indexes()
      .some(([fields, options]) => fields.employee === 1 && options.unique),
  )
  await assert.rejects(
    new EmployeeSchedule({
      employee: alice._id,
      employeeName: 'Alice',
      events: [
        {
          title: 'Bad range',
          startAt: new Date(endAt),
          endAt: new Date(startAt),
          createdBy: moderator._id,
        },
      ],
    }).validate(),
  )
})
