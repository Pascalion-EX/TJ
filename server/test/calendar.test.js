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
  t.mock.method(EmployeeSchedule.collection, 'findOne', async (filter) => {
    assert.ok(mongoose.isObjectIdOrHexString(filter.employee))
    return schedules.get(filter.employee.toString()) || null
  })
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
      type: 'Installation',
      address: '10 El Tahrir Street, Cairo',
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

test('a job stores its type, address, employee, times, notes, and author', async () => {
  const response = await eventRequest({
    title: ' Installation ',
    address: ' 10 El Tahrir Street, Cairo ',
    notes: ' Bring tools. ',
  }).expect(201)
  assert.equal(response.body.event.title, 'Installation')
  assert.equal(response.body.event.type, 'Installation')
  assert.equal(response.body.event.address, '10 El Tahrir Street, Cairo')
  assert.equal(response.body.event.notes, 'Bring tools.')
  assert.equal(response.body.event.employee.publicName, 'Alice')
  assert.equal(response.body.event.startAt, startAt)
  const event = schedules.get(alice._id.toString()).events[0]
  assert.equal(event.type, 'Installation')
  assert.equal(event.address, '10 El Tahrir Street, Cairo')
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
  assert.equal(response.body.busy[0].events[0].type, 'Installation')
  assert.equal(
    response.body.busy[0].events[0].address,
    '10 El Tahrir Street, Cairo',
  )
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
  assert.equal(response.body.events[0].type, 'Installation')
  assert.equal(response.body.events[0].address, '10 El Tahrir Street, Cairo')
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
    { type: null },
    { type: '' },
    { type: 'Repair' },
    { type: 'installation' },
    { type: ['Installation'] },
    { address: null },
    { address: '' },
    { address: '   ' },
    { address: 'a'.repeat(501) },
    { address: { street: '10 El Tahrir Street' } },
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
          type: 'Fixing',
          address: '10 El Tahrir Street, Cairo',
          startAt: new Date(endAt),
          endAt: new Date(startAt),
          createdBy: moderator._id,
        },
      ],
    }).validate(),
  )
})

test('all four task types can be booked and returned by the calendar', async () => {
  const types = ['Fixing', 'Installation', 'Overlook', 'Internal']
  for (const [index, type] of types.entries()) {
    const start = `2026-10-27T${11 + index}:00:00.000Z`
    const end = `2026-10-27T${12 + index}:00:00.000Z`
    const response = await eventRequest({
      type,
      address: '1 شارع التحرير، القاهرة',
      startAt: start,
      endAt: end,
    }).expect(201)
    assert.equal(response.body.event.type, type)
    assert.equal(response.body.event.address, '1 شارع التحرير، القاهرة')
  }
  const response = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: '2026-10-28T00:00:00Z' })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.deepEqual(
    response.body.events.map((event) => event.type),
    types,
  )
})

test('missing task type or address is rejected before a schedule is written', async () => {
  for (const field of ['type', 'address']) {
    await eventRequest({ [field]: undefined }).expect(400)
  }
  assert.equal(schedules.size, 0)
})

test('legacy jobs without task type or address remain readable and cancellable', async () => {
  const response = await eventRequest().expect(201)
  const event = schedules.get(alice._id.toString()).events[0]
  delete event.type
  delete event.address
  const calendar = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.equal(calendar.body.events[0].type, '')
  assert.equal(calendar.body.events[0].address, '')
  const busy = await availability().expect(200)
  assert.equal(busy.body.busy[0].events[0].type, '')
  assert.equal(busy.body.busy[0].events[0].address, '')
  await request(app)
    .delete(`/api/mod/events/${response.body.event._id}`)
    .set('Cookie', sessionCookie(moderator))
    .expect(204)
})

test('the model requires task addresses and restricts types independently of the API', async () => {
  const base = {
    title: 'Site visit',
    type: 'Overlook',
    address: '10 El Tahrir Street, Cairo',
    startAt,
    endAt,
    createdBy: moderator._id,
  }
  for (const invalid of [
    { type: undefined },
    { type: 'Repair' },
    { address: undefined },
    { address: '   ' },
    { address: 'a'.repeat(501) },
  ]) {
    await assert.rejects(
      new EmployeeSchedule({
        employee: alice._id,
        employeeName: 'Alice',
        events: [{ ...base, ...invalid }],
      }).validate(),
      { name: 'ValidationError' },
    )
  }
})

test('employees receive only their own assigned tasks with full job details in schedule order', async () => {
  await eventRequest({
    title: 'Later installation',
    notes: 'Bring tools.\nCall on arrival.',
    startAt: endAt,
    endAt: '2026-10-27T11:00:00Z',
  }).expect(201)
  await eventRequest({ title: 'Earlier repair', type: 'Fixing' }).expect(201)
  await eventRequest({
    title: 'Bob private job',
    employeeId: bob._id.toString(),
  }).expect(201)

  const { body, headers } = await request(app)
    .get('/api/employee/tasks')
    .set('Cookie', sessionCookie(alice))
    .expect(200)
  assert.equal(headers['cache-control'], 'no-store')
  assert.deepEqual(
    body.tasks.map((task) => task.title),
    ['Earlier repair', 'Later installation'],
  )
  const [earlier, later] = body.tasks
  assert.equal(earlier.type, 'Fixing')
  assert.equal(earlier.address, '10 El Tahrir Street, Cairo')
  assert.equal(earlier.startAt, startAt)
  assert.equal(earlier.endAt, endAt)
  assert.equal(earlier.assignedBy, moderator.publicName)
  assert.equal(earlier.employee.publicName, 'Alice')
  assert.equal(earlier.employee._id, alice._id.toString())
  assert.ok(earlier.createdAt)
  assert.equal(later.notes, 'Bring tools.\nCall on arrival.')
  for (const task of body.tasks) {
    assert.deepEqual(Object.keys(task).sort(), [
      '_id',
      'address',
      'assignedBy',
      'createdAt',
      'employee',
      'endAt',
      'notes',
      'startAt',
      'title',
      'type',
    ])
    assert.equal(task.employee.password, undefined)
    assert.equal(task.employee.sessionVersion, undefined)
  }
  const activity = activityEntries.find(
    (entry) => entry.action === 'tasks.viewed',
  )
  assert.ok(activity.actorId.equals(alice._id))
  assert.equal(activity.actorRole, 'Employess')
  assert.equal(JSON.stringify(activity).includes('Bring tools'), false)
})

test('employee task queries cannot select another employee or use forged role headers', async () => {
  await eventRequest({ title: 'Alice job' }).expect(201)
  await eventRequest({
    title: 'Bob private job',
    employeeId: bob._id.toString(),
  }).expect(201)
  const response = await request(app)
    .get('/api/employee/tasks')
    .query({ employeeId: bob._id.toString(), role: 'Admin' })
    .set('X-User-Id', bob._id.toString())
    .set('X-User-Role', 'Admin')
    .set('Cookie', sessionCookie(alice))
    .expect(200)
  assert.deepEqual(
    response.body.tasks.map((task) => task.title),
    ['Alice job'],
  )
  const own = await request(app)
    .get('/api/employee/tasks')
    .set('Cookie', sessionCookie(bob))
    .expect(200)
  assert.deepEqual(
    own.body.tasks.map((task) => task.title),
    ['Bob private job'],
  )
})

test('employee tasks require a valid Employee or Admin session and remain read-only', async () => {
  await request(app).get('/api/employee/tasks').expect(401)
  await request(app)
    .get('/api/employee/tasks')
    .set('Cookie', 'tj_session=invalid-token')
    .expect(401)
  await request(app)
    .get('/api/employee/tasks?role=Employess')
    .set('Cookie', sessionCookie(moderator))
    .set('X-User-Role', 'Employess')
    .expect(403)
  for (const user of [alice, admin]) {
    const response = await request(app)
      .get('/api/employee/tasks')
      .set('Cookie', sessionCookie(user))
      .expect(200)
    assert.deepEqual(response.body.tasks, [])
  }
  await request(app)
    .post('/api/employee/tasks')
    .set('Cookie', sessionCookie(alice))
    .send({ title: 'Unauthorized assignment' })
    .expect(404)
  assert.equal(schedules.size, 0)
})

test('cancelled assignments disappear from the employee task list', async () => {
  const created = await eventRequest().expect(201)
  const before = await request(app)
    .get('/api/employee/tasks')
    .set('Cookie', sessionCookie(alice))
    .expect(200)
  assert.equal(before.body.tasks.length, 1)
  await request(app)
    .delete(`/api/mod/events/${created.body.event._id}`)
    .set('Cookie', sessionCookie(moderator))
    .expect(204)
  const after = await request(app)
    .get('/api/employee/tasks')
    .set('Cookie', sessionCookie(alice))
    .expect(200)
  assert.deepEqual(after.body.tasks, [])
})

test('employee task details support legacy assignments and missing creator accounts', async () => {
  await eventRequest().expect(201)
  const event = schedules.get(alice._id.toString()).events[0]
  delete event.type
  delete event.address
  event.createdBy = new mongoose.Types.ObjectId()
  const response = await request(app)
    .get('/api/employee/tasks')
    .set('Cookie', sessionCookie(alice))
    .expect(200)
  assert.equal(response.body.tasks[0].type, '')
  assert.equal(response.body.tasks[0].address, '')
  assert.equal(response.body.tasks[0].assignedBy, '')
  assert.equal(response.body.tasks[0].title, 'Installation')
})
