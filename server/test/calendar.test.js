import assert from 'node:assert/strict'
import { before, beforeEach, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import express from 'express'
import { trackActivity } from '../src/middleware/activity.middleware.js'
import User from '../src/models/user.model.js'
import EmployeeSchedule from '../src/models/employee-schedule.model.js'
import { TrackingSession } from '../src/models/tracking.model.js'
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
  t.mock.method(TrackingSession.collection, 'updateMany', async () => ({
    modifiedCount: 0,
  }))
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
    if (filter.employee) {
      assert.ok(mongoose.isObjectIdOrHexString(filter.employee))
      return schedules.get(filter.employee.toString()) || null
    }
    const match = filter.events.$elemMatch
    return (
      [...schedules.values()].find((schedule) =>
        schedule.events.some(
          (event) =>
            event._id.equals(match._id) && event.status === match.status,
        ),
      ) || null
    )
  })
  t.mock.method(
    EmployeeSchedule.collection,
    'updateOne',
    async (filter, update, options = {}) => {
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
      if (update.$inc) {
        const schedule = schedules.get(filter.employee.toString())
        const match = filter.events.$elemMatch
        assert.equal(
          options.arrayFilters[0]['task._id'].toString(),
          match._id.toString(),
        )
        const matches = (actual, expected) =>
          expected?.$in
            ? expected.$in.some(
                (value) =>
                  value === actual || (value == null && actual == null),
              )
            : actual === expected
        const event = schedule?.events.find(
          (event) =>
            event._id.equals(match._id) &&
            matches(event.status, match.status) &&
            matches(event.version, match.version),
        )
        if (
          !event ||
          (filter.$nor &&
            schedule.events.some((event) => event.status === 'in_progress'))
        )
          return { acknowledged: true, matchedCount: 0, modifiedCount: 0 }
        if (filter.$nor)
          assert.deepEqual(filter.$nor, [
            { events: { $elemMatch: { status: 'in_progress' } } },
          ])
        for (const [path, value] of Object.entries(update.$set))
          event[path.split('.').at(-1)] = value
        event.version = (event.version || 0) + 1
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
      }
      const match = filter.events.$elemMatch
      const schedule = [...schedules.values()].find((schedule) =>
        schedule.events.some(
          (event) =>
            event._id.equals(match._id) && event.status !== match.status.$ne,
        ),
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

function jobAction(id, action, version = 0, user = alice) {
  return request(app)
    .post(`/api/employee/tasks/${id}/action`)
    .set('Cookie', sessionCookie(user))
    .send({ action, version })
}

function employeeTasks(user = alice) {
  return request(app)
    .get('/api/employee/tasks')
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
      'finishedAt',
      'lastAction',
      'notes',
      'startAt',
      'startedAt',
      'status',
      'statusChangedAt',
      'title',
      'type',
      'version',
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

test('employee tasks require a valid Employee or Admin session and cannot create assignments', async () => {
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

test('starting a waiting job persists its state and exposes it to both portals', async () => {
  const created = (await eventRequest().expect(201)).body.event
  assert.equal(created.status, 'waiting')
  assert.equal(created.version, 0)
  const { body } = await jobAction(created._id, 'start').expect(200)
  const active = body.tasks[0]
  assert.equal(active.status, 'in_progress')
  assert.equal(active.version, 1)
  assert.equal(active.lastAction, 'start')
  assert.ok(active.startedAt)
  assert.equal(active.finishedAt, null)
  assert.equal(active.statusChangedAt, active.startedAt)
  const stored = schedules.get(alice._id.toString()).events[0]
  assert.equal(stored.status, 'in_progress')
  assert.ok(stored.startedAt instanceof Date)
  const restored = await employeeTasks().expect(200)
  assert.equal(restored.body.tasks[0].status, 'in_progress')
  const calendar = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.equal(calendar.body.events[0].status, 'in_progress')
  assert.equal(calendar.body.events[0].startedAt, active.startedAt)
  const busy = await availability().expect(200)
  assert.equal(busy.body.busy[0].events[0].status, 'in_progress')
  const activity = activityEntries.find(
    (entry) => entry.action === 'task.started',
  )
  assert.ok(activity.actorId.equals(alice._id))
  assert.equal(activity.subjectId, created._id)
  assert.equal(activity.subjectName, created.title)
})

test('finishing completes the active job and prevents it from being started again', async () => {
  const created = (await eventRequest().expect(201)).body.event
  const started = (await jobAction(created._id, 'start').expect(200)).body
    .tasks[0]
  const finished = (await jobAction(created._id, 'finish', 1).expect(200)).body
    .tasks[0]
  assert.equal(finished.status, 'completed')
  assert.equal(finished.version, 2)
  assert.equal(finished.lastAction, 'finish')
  assert.equal(finished.startedAt, started.startedAt)
  assert.ok(new Date(finished.finishedAt) >= new Date(started.startedAt))
  const trackingEnd =
    TrackingSession.collection.updateMany.mock.calls.at(-1).arguments
  assert.ok(trackingEnd[0].employee.equals(alice._id))
  assert.equal(String(trackingEnd[0].jobId), created._id)
  assert.equal(trackingEnd[1].$set.active, false)
  assert.equal(trackingEnd[1].$set.endReason, 'job_ended')
  await jobAction(created._id, 'finish', 1).expect(409)
  await jobAction(created._id, 'start', 2).expect(409)
  assert.equal(
    activityEntries.filter((entry) => entry.action === 'task.finished').length,
    1,
  )
  const second = (
    await eventRequest({
      startAt: endAt,
      endAt: '2026-10-27T11:00:00Z',
    }).expect(201)
  ).body.event
  await jobAction(second._id, 'start').expect(200)
})

for (const action of ['stop', 'cancel']) {
  test(`${action} returns the same job to waiting and permits another work session`, async () => {
    const created = (await eventRequest().expect(201)).body.event
    await jobAction(created._id, 'start').expect(200)
    const returned = (await jobAction(created._id, action, 1).expect(200)).body
      .tasks[0]
    assert.equal(returned._id, created._id)
    assert.equal(returned.status, 'waiting')
    assert.equal(returned.version, 2)
    assert.equal(returned.lastAction, action)
    assert.equal(returned.startedAt, null)
    assert.equal(returned.finishedAt, null)
    assert.equal(
      TrackingSession.collection.updateMany.mock.calls.at(-1).arguments[1].$set
        .active,
      false,
    )
    for (const field of ['title', 'type', 'address', 'startAt', 'endAt'])
      assert.equal(returned[field], created[field])
    const calendar = await request(app)
      .get('/api/mod/events')
      .query({ from: startAt, to: endAt })
      .set('Cookie', sessionCookie(moderator))
      .expect(200)
    assert.equal(calendar.body.events[0].status, 'waiting')
    assert.equal(calendar.body.events[0].lastAction, action)
    await jobAction(created._id, 'start', 2).expect(200)
    // A late finish from the previous attempt cannot finish the restarted job.
    await jobAction(created._id, 'finish', 1).expect(409)
    const restored = await employeeTasks().expect(200)
    assert.equal(restored.body.tasks[0].status, 'in_progress')
    assert.equal(restored.body.tasks[0].version, 3)
    const activity = action === 'stop' ? 'task.stopped' : 'task.cancelled'
    assert.equal(
      activityEntries.filter((entry) => entry.action === activity).length,
      1,
    )
  })
}

test('concurrent starts of different jobs allow only one active job per employee', async () => {
  const first = (await eventRequest().expect(201)).body.event
  const second = (
    await eventRequest({
      startAt: endAt,
      endAt: '2026-10-27T11:00:00Z',
    }).expect(201)
  ).body.event
  const responses = await Promise.all([
    jobAction(first._id, 'start'),
    jobAction(second._id, 'start'),
  ])
  assert.deepEqual(
    responses.map((response) => response.status).sort(),
    [200, 409],
  )
  assert.equal(
    schedules
      .get(alice._id.toString())
      .events.filter((event) => event.status === 'in_progress').length,
    1,
  )
  assert.equal(
    activityEntries.filter((entry) => entry.action === 'task.started').length,
    1,
  )
})

test('duplicate starts and competing finish/stop requests apply each version at most once', async () => {
  const created = (await eventRequest().expect(201)).body.event
  const starts = await Promise.all([
    jobAction(created._id, 'start'),
    jobAction(created._id, 'start'),
  ])
  assert.deepEqual(starts.map((response) => response.status).sort(), [200, 409])
  const endings = await Promise.all([
    jobAction(created._id, 'finish', 1),
    jobAction(created._id, 'stop', 1),
  ])
  assert.deepEqual(
    endings.map((response) => response.status).sort(),
    [200, 409],
  )
  const stored = schedules.get(alice._id.toString()).events[0]
  assert.equal(stored.version, 2)
  assert.ok(['completed', 'waiting'].includes(stored.status))
})

test('job actions enforce ownership, authentication, current state, and strict input validation', async () => {
  const created = (await eventRequest().expect(201)).body.event
  await jobAction(created._id, 'start', 0, bob).expect(404)
  await jobAction(created._id, 'start', 0, moderator).expect(403)
  await request(app)
    .post(`/api/employee/tasks/${created._id}/action`)
    .send({ action: 'start', version: 0 })
    .expect(401)
  await jobAction('invalid', 'start').expect(400)
  await jobAction(new mongoose.Types.ObjectId().toString(), 'start').expect(404)
  for (const action of ['finish', 'stop', 'cancel'])
    await jobAction(created._id, action).expect(409)
  for (const body of [
    {},
    { action: 'invalid', version: 0 },
    { action: 'start' },
    { action: 'start', version: '0' },
    { action: 'start', version: -1 },
    { action: 'start', version: 0.5 },
    { action: 'start', version: Number.MAX_VALUE },
    { action: 'start', version: 0, employeeId: bob._id.toString() },
    { action: 'start', version: 0, status: 'completed' },
    { action: 'start', version: 0, startedAt: '2000-01-01T00:00:00Z' },
  ])
    await request(app)
      .post(`/api/employee/tasks/${created._id}/action`)
      .set('Cookie', sessionCookie(alice))
      .send(body)
      .expect(400)
  assert.equal(schedules.get(alice._id.toString()).events[0].version, 0)
  assert.equal(
    activityEntries.filter((entry) => entry.action.startsWith('task.')).length,
    0,
  )
})

test('an active job cannot be removed from the moderator calendar', async () => {
  const created = (await eventRequest().expect(201)).body.event
  await jobAction(created._id, 'start').expect(200)
  await request(app)
    .delete(`/api/mod/events/${created._id}`)
    .set('Cookie', sessionCookie(moderator))
    .expect(409)
  assert.equal(schedules.get(alice._id.toString()).events.length, 1)
  await jobAction(created._id, 'stop', 1).expect(200)
  await request(app)
    .delete(`/api/mod/events/${created._id}`)
    .set('Cookie', sessionCookie(moderator))
    .expect(204)
})

test('legacy assignments without a status or version can enter the job workflow', async () => {
  const created = (await eventRequest().expect(201)).body.event
  const event = schedules.get(alice._id.toString()).events[0]
  delete event.status
  delete event.version
  const listed = (await employeeTasks().expect(200)).body.tasks[0]
  assert.equal(listed.status, 'waiting')
  assert.equal(listed.version, 0)
  const active = (await jobAction(created._id, 'start').expect(200)).body
    .tasks[0]
  assert.equal(active.status, 'in_progress')
  assert.equal(active.version, 1)
})

test('starting and removing an assignment concurrently cannot erase active work', async () => {
  const created = (await eventRequest().expect(201)).body.event
  const [started, removed] = await Promise.all([
    jobAction(created._id, 'start'),
    request(app)
      .delete(`/api/mod/events/${created._id}`)
      .set('Cookie', sessionCookie(moderator)),
  ])
  if (started.status === 200) {
    assert.equal(removed.status, 409)
    assert.equal(
      schedules.get(alice._id.toString()).events[0].status,
      'in_progress',
    )
  } else {
    assert.equal(started.status, 404)
    assert.equal(removed.status, 204)
    assert.equal(schedules.get(alice._id.toString()).events.length, 0)
  }
})

test('the model validates job statuses and nonnegative integer versions', async () => {
  const base = {
    title: 'Site visit',
    type: 'Overlook',
    address: 'Cairo',
    startAt,
    endAt,
    createdBy: moderator._id,
  }
  for (const invalid of [
    { status: 'unknown' },
    { version: -1 },
    { version: 0.5 },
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
