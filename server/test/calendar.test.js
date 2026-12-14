import assert from 'node:assert/strict'
import { before, beforeEach, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import express from 'express'
import sharp from 'sharp'
import { trackActivity } from '../src/middleware/activity.middleware.js'
import User from '../src/models/user.model.js'
import RolePermission from '../src/models/role-permission.model.js'
import EmployeeSchedule from '../src/models/employee-schedule.model.js'
import TaskPhoto from '../src/models/task-photo.model.js'
import { TrackingSession } from '../src/models/tracking.model.js'
import {
  MAX_CUSTOM_JOB_DESCRIPTION_LENGTH,
  SMALL_HORSEPOWER_SUBTYPE,
  TASK_TYPES_BY_JOB_TITLE,
} from '../../shared/tasks.js'
import { SMALL_HORSEPOWER_FIELDS } from '../../shared/small-horsepower-report.js'
import {
  defaultRolePermissions,
  JOB_VISIBILITY,
} from '../../shared/role-permissions.js'
import { configureTestAuth, sessionCookie } from '../test-support/auth.js'

configureTestAuth()
const users = [
  'Admin',
  'Moderator',
  'Employess',
  'Employess',
  'Employess',
  'upperEmployee',
].map((role, index) => ({
  _id: new mongoose.Types.ObjectId(),
  username: `user-${index}`,
  publicName: ['Admin', 'Moderator', 'Alice', 'Bob', 'Cara', 'Upper employee'][
    index
  ],
  roles: [role],
}))
const [admin, moderator, alice, bob, , upperEmployee] = users
const startAt = '2026-10-27T09:00:00.000Z'
const endAt = '2026-10-27T10:00:00.000Z'
const expiresAt = '2026-10-27T16:00:00.000Z'
let app, schedules, activityEntries, photoRecords, photoBytes

function matchesRoles(user, roles) {
  return roles.$in
    ? user.roles.length === roles.$size && roles.$in.includes(user.roles[0])
    : user.roles[0] === roles[0]
}

function matchesJob(job, filter) {
  return (
    (!filter._id || job._id.equals(filter._id)) &&
    (!filter.status || job.status === filter.status) &&
    (!filter.startAt?.$lt || job.startAt < filter.startAt.$lt) &&
    (!filter.startAt?.$gte || job.startAt >= filter.startAt.$gte) &&
    (!filter.endAt?.$gt || job.endAt > filter.endAt.$gt) &&
    (!filter['completionReport.photos.photoId'] ||
      job.completionReport?.photos.some((photo) =>
        photo.photoId.equals(filter['completionReport.photos.photoId']),
      ))
  )
}

function matchesSchedule(schedule, filter) {
  const employees = filter.employee?.$in ?? [filter.employee]
  return (
    (!filter.employee ||
      employees.some((id) => schedule.employee.equals(id))) &&
    (!filter.events ||
      schedule.events.some((job) =>
        matchesJob(job, filter.events.$elemMatch),
      )) &&
    (!filter.$or ||
      filter.$or.some((condition) => matchesSchedule(schedule, condition)))
  )
}

function projectionValue(expression, scope) {
  if (typeof expression === 'string' && expression.startsWith('$'))
    return expression
      .replace(/^\$+/, '')
      .split('.')
      .reduce((value, key) => value?.[key], scope)
  if (
    !expression ||
    typeof expression !== 'object' ||
    expression instanceof Date ||
    expression instanceof mongoose.Types.ObjectId
  )
    return expression
  const value = (item) => projectionValue(item, scope)
  if (expression.$map || expression.$filter) {
    const operation = expression.$map || expression.$filter
    const evaluate = (job) =>
      projectionValue(operation.in ?? operation.cond, {
        ...scope,
        [operation.as]: job,
      })
    const jobs = value(operation.input)
    return expression.$map ? jobs.map(evaluate) : jobs.filter(evaluate)
  }
  if (expression.$cond) {
    const [test, yes, no] = expression.$cond
    return value(value(test) ? yes : no)
  }
  if (expression.$mergeObjects)
    return Object.assign({}, ...expression.$mergeObjects.map(value))
  if (expression.$size) return value(expression.$size).length
  if (expression.$and) return expression.$and.every(value)

  const [operator, operands] = Object.entries(expression)[0] || []
  if (operator?.startsWith('$')) {
    const [first, second] = operands.map(value)
    if (operator === '$ifNull') return first ?? second
    if (operator === '$lt') return first < second
    if (operator === '$gt') return first > second
    if (operator === '$gte') return first >= second
    if (operator === '$ne') return first !== second
    if (operator === '$eq') return first?.equals?.(second) ?? first === second
    assert.fail(`Unsupported projection operator ${operator}`)
  }
  return Object.fromEntries(
    Object.entries(expression).map(([key, item]) => [key, value(item)]),
  )
}

function projectSchedule(schedule, projection) {
  if (!schedule || !projection) return schedule ?? null
  return Object.fromEntries(
    Object.entries(projection).map(([key, expression]) => {
      if (expression === 1) return [key, schedule[key]]
      if (expression.$elemMatch) {
        const job = schedule.events.find((item) =>
          matchesJob(item, expression.$elemMatch),
        )
        return [key, job ? [{ ...job }] : []]
      }
      return [key, projectionValue(expression, schedule)]
    }),
  )
}

before(async () => {
  app = express()
  app.use(trackActivity(async (entry) => activityEntries.push(entry)))
  app.use((await import('../src/app.js')).default)
  photoBytes = await sharp({
    create: { width: 4, height: 3, channels: 3, background: '#acf' },
  })
    .png()
    .toBuffer()
})

beforeEach((t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(startAt) })
  t.mock.method(TrackingSession.collection, 'updateMany', async () => ({
    modifiedCount: 0,
  }))
  activityEntries = []
  schedules = new Map()
  photoRecords = new Map()
  t.mock.method(TaskPhoto.collection, 'insertOne', async (document) => {
    photoRecords.set(String(document._id), document)
    return { acknowledged: true, insertedId: document._id }
  })
  t.mock.method(
    TaskPhoto.collection,
    'findOne',
    async (filter) => photoRecords.get(String(filter._id)) || null,
  )
  t.mock.method(TaskPhoto.collection, 'deleteMany', async (filter) => {
    let deletedCount = 0
    for (const [id, photo] of photoRecords) {
      if (
        filter.taskId
          ? String(filter.taskId) === String(photo.taskId)
          : filter._id.$in.some((item) => String(item) === id)
      ) {
        photoRecords.delete(id)
        deletedCount++
      }
    }
    return { acknowledged: true, deletedCount }
  })
  t.mock.method(
    User.collection,
    'findOne',
    async (filter) =>
      users.find(
        (user) =>
          user._id.equals(filter._id) &&
          (!filter.roles || matchesRoles(user, filter.roles)),
      ) || null,
  )
  t.mock.method(User.collection, 'find', async (filter) => ({
    toArray: async () =>
      users.filter((user) =>
        filter.roles
          ? matchesRoles(user, filter.roles)
          : filter._id.$in.some((id) => user._id.equals(id)),
      ),
  }))
  t.mock.method(
    EmployeeSchedule.collection,
    'find',
    async (filter, options) => ({
      toArray: async () =>
        [...schedules.values()]
          .filter((schedule) => matchesSchedule(schedule, filter))
          .map((schedule) => projectSchedule(schedule, options.projection)),
    }),
  )
  t.mock.method(
    EmployeeSchedule.collection,
    'findOne',
    async (filter, options) =>
      projectSchedule(
        [...schedules.values()].find((schedule) =>
          matchesSchedule(schedule, filter),
        ),
        options.projection,
      ),
  )
  t.mock.method(
    EmployeeSchedule.collection,
    'findOneAndUpdate',
    async (filter, update, options) => {
      const schedule = schedules.get(filter.employee.toString())
      if (!schedule) return null
      const conflicting = filter.events.$not?.$elemMatch
      if (conflicting) {
        assert.ok(conflicting.endAt.$gt instanceof Date)
        if (conflicting.startAt)
          assert.ok(conflicting.startAt.$lt instanceof Date)
        if (
          schedule.events.some(
            (event) =>
              (!conflicting._id || !event._id.equals(conflicting._id.$ne)) &&
              (!conflicting.status || event.status === conflicting.status) &&
              (!conflicting.startAt ||
                event.startAt < conflicting.startAt.$lt) &&
              event.endAt > conflicting.endAt.$gt,
          )
        )
          return null
      }

      const match = filter.events.$elemMatch
      if (match) {
        assert.ok(options.arrayFilters[0]['job._id'].equals(match._id))
        assert.ok(options.projection.events.$elemMatch._id.equals(match._id))
        assert.equal(options.returnDocument, 'after')
        const event = schedule.events.find(
          (item) =>
            item._id.equals(match._id) &&
            +item.endAt === +match.endAt &&
            (item.status ?? null) === match.status &&
            (item.version ?? null) === match.version,
        )
        if (!event) return null
        for (const [path, value] of Object.entries(update.$set))
          if (path.startsWith('events.')) event[path.split('.').at(-1)] = value
        return { events: [{ ...event }] }
      }

      const [source, newEvents] = update[0].$set.events.$concatArrays
      assert.deepEqual(source, { $ifNull: ['$events', []] })
      let selection = newEvents
      if (newEvents.$cond) {
        const [condition, aboveQuota, withinQuota] = newEvents.$cond
        const [{ $size: count }, jobsPerMonth] = condition.$gte
        const { $and: month } = count.$filter.cond
        assert.deepEqual(count.$filter.input, source)
        assert.equal(month[0].$gte[0], '$$job.startAt')
        assert.equal(month[1].$lt[0], '$$job.startAt')
        const monthlyCount = schedule.events.filter(
          (event) =>
            event.startAt >= month[0].$gte[1] &&
            event.startAt < month[1].$lt[1],
        ).length
        selection = monthlyCount >= jobsPerMonth ? aboveQuota : withinQuota
      }
      const [event] = selection.$literal
      assert.ok(options.projection.events.$elemMatch._id.equals(event._id))
      assert.equal(options.returnDocument, 'after')
      schedule.events.push(event)
      return { events: [event] }
    },
  )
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
            matches(event.version, match.version) &&
            event.endAt > match.endAt.$gt,
        )
        const active = filter.$nor?.[0].events.$elemMatch
        if (
          !event ||
          (active &&
            schedule.events.some(
              (event) =>
                event.status === active.status &&
                event.endAt > active.endAt.$gt,
            ))
        )
          return { acknowledged: true, matchedCount: 0, modifiedCount: 0 }
        for (const [path, value] of Object.entries(update.$set))
          event[path.split('.').at(-1)] = value
        event.version = (event.version || 0) + 1
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
      }
      if (!update.$pull) {
        const schedule = schedules.get(String(filter.employee))
        const match = filter.events.$elemMatch
        const event = schedule?.events.find(
          (item) =>
            item._id.equals(match._id) &&
            item.status === match.status &&
            (!Object.hasOwn(match, 'customerReviewKey') ||
              (match.customerReviewKey == null
                ? item.customerReviewKey == null
                : item.customerReviewKey === match.customerReviewKey)) &&
            (!Object.hasOwn(match, 'completionReport.type') ||
              item.completionReport?.type === match['completionReport.type']) &&
            (!Object.hasOwn(match, 'customerConfirmation.confirmedAt') ||
              item.customerConfirmation?.confirmedAt == null),
        )
        if (!event)
          return { acknowledged: true, matchedCount: 0, modifiedCount: 0 }
        assert.equal(
          String(options.arrayFilters[0]['task._id']),
          String(event._id),
        )
        for (const [path, value] of Object.entries(update.$set))
          if (path.startsWith('events.')) event[path.split('.').at(-1)] = value
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
      }
      const match = filter.events.$elemMatch
      const [{ status }, { endAt }] = match.$or
      const schedule = [...schedules.values()].find((schedule) =>
        schedule.events.some(
          (event) =>
            event._id.equals(match._id) &&
            (event.status !== status.$ne || event.endAt <= endAt.$lte),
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
      title: 'Internal',
      type: 'Installation',
      address: '10 El Tahrir Street, Cairo',
      employeeId: alice._id.toString(),
      startAt,
      endAt,
      ...body,
    })
}
function availability(
  start = startAt,
  end = endAt,
  user = moderator,
  query = {},
) {
  return request(app)
    .get('/api/mod/availability')
    .query({ startAt: start, endAt: end, ...query })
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

function employeeReport(id, user = alice) {
  return request(app)
    .get(`/api/employee/tasks/${id}/report`)
    .set('Cookie', sessionCookie(user))
}

function eventReport(id, user = moderator) {
  return request(app)
    .get(`/api/mod/events/${id}/report`)
    .set('Cookie', sessionCookie(user))
}

function assertReportSummary(job, report, confirmedAt = null) {
  assert.equal(Object.hasOwn(job, 'completionReport'), false)
  assert.equal(Object.hasOwn(job, 'customerConfirmation'), false)
  assert.deepEqual(job.reportSummary, {
    type: report.type,
    submittedAt: report.submittedAt,
    confirmedAt,
  })
}

function editEndTime(id, body, user = moderator) {
  return request(app)
    .patch(`/api/mod/events/${id}`)
    .set('Cookie', sessionCookie(user))
    .send(body)
}

function editStatus(id, body, user = admin) {
  return request(app)
    .patch(`/api/mod/events/${id}/status`)
    .set('Cookie', sessionCookie(user))
    .send(body)
}

test('a granted role can start its own assignment and close it after permissions are revoked', async (t) => {
  let policy = {
    _id: 'Moderator',
    ...defaultRolePermissions('Moderator'),
    jobs: JOB_VISIBILITY.BOTH,
    startJobs: true,
  }
  t.mock.method(RolePermission.collection, 'findOne', async ({ _id }) =>
    _id === policy._id ? policy : null,
  )
  t.mock.method(RolePermission.collection, 'find', async () => ({
    toArray: async () => [policy],
  }))
  const {
    body: { event },
  } = await eventRequest({
    employeeId: String(moderator._id),
  }).expect(201)
  const another = (await eventRequest().expect(201)).body.event
  await jobAction(another._id, 'start', 0, moderator).expect(404)
  await jobAction(event._id, 'start', 0, moderator).expect(200)

  policy = {
    ...policy,
    jobs: JOB_VISIBILITY.NONE,
    startJobs: false,
  }
  await employeeTasks(moderator).expect(403)
  await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(moderator))
    .expect(403)
  await request(app)
    .get('/api/tracking/live')
    .set('Cookie', sessionCookie(moderator))
    .expect(403)
  const active = await request(app)
    .get('/api/employee/tasks/active')
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.deepEqual(
    active.body.tasks.map(({ _id }) => _id),
    [event._id],
  )
  assert.deepEqual(
    (await employeeReport(event._id, moderator).expect(200)).body,
    {
      report: null,
      confirmation: null,
    },
  )
  await employeeReport(another._id, moderator).expect(403)
  const availabilityOnly = await availability(startAt, endAt, moderator).expect(
    200,
  )
  assert.equal(availabilityOnly.body.busy[0].employee.publicName, 'Alice')
  assert.deepEqual(availabilityOnly.body.busy[0].events, [])
  const closed = await jobAction(event._id, 'stop', 1, moderator).expect(200)
  assert.deepEqual(closed.body, { tasks: [], assignedJobsVisible: false })
  await employeeReport(event._id, moderator).expect(403)
  await jobAction(event._id, 'start', 2, moderator).expect(403)
  await jobAction(event._id, 'stop', 2, moderator).expect(403)
})

test('Moderators, upperEmployees, and Admins can read calendar endpoints', async () => {
  for (const user of [moderator, upperEmployee, admin]) {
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

test('upperEmployees can inspect scheduled tasks and availability but cannot create tasks', async (t) => {
  const {
    body: { event },
  } = await eventRequest().expect(201)
  const response = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(upperEmployee))
    .expect(200)
  assert.equal(response.body.events[0]._id, event._id)
  const slots = await availability(startAt, endAt, upperEmployee).expect(200)
  assert.equal(slots.body.busy[0].employee._id, String(alice._id))

  const write = t.mock.method(EmployeeSchedule.collection, 'updateOne', () =>
    assert.fail('upperEmployees must not create tasks'),
  )
  await eventRequest({}, upperEmployee)
    .set('X-User-Role', 'Moderator')
    .query({ role: 'Moderator' })
    .expect(403)
  assert.equal(write.mock.callCount(), 0)
  assert.equal(schedules.get(String(alice._id)).events.length, 1)
  assert.equal(
    activityEntries.filter((entry) => entry.action === 'event.created').length,
    1,
  )
})

test('changing a Moderator to upperEmployee immediately removes task creation access', async (t) => {
  const cookie = sessionCookie(moderator)
  const originalRoles = moderator.roles
  t.after(() => {
    moderator.roles = originalRoles
  })
  moderator.roles = ['upperEmployee']
  await request(app).get('/api/mod/me').set('Cookie', cookie).expect(200)
  await eventRequest({}, moderator).set('Cookie', cookie).expect(403)
  assert.equal(schedules.size, 0)
  moderator.roles = ['Moderator']
  await eventRequest({}, moderator).set('Cookie', cookie).expect(201)
})

test('upperEmployees retain moderator permission to cancel scheduled tasks', async () => {
  const response = await eventRequest().expect(201)
  await request(app)
    .delete(`/api/mod/events/${response.body.event._id}`)
    .set('Cookie', sessionCookie(upperEmployee))
    .expect(204)
  assert.equal(schedules.get(String(alice._id)).events.length, 0)
})

test('moderators and directors can update only a job end time and recalculate expiry', async () => {
  const { event } = (await eventRequest({ baseCost: 500 }).expect(201)).body
  const body = { endAt: '2026-10-27T14:15:00+03:00' }
  await request(app)
    .patch(`/api/mod/events/${event._id}`)
    .send(body)
    .expect(401)
  for (const user of [alice, upperEmployee])
    await editEndTime(event._id, body, user)
      .set('X-User-Role', 'Moderator')
      .expect(403)

  const extended = (await editEndTime(event._id, body).expect(200)).body.event
  assert.equal(extended.endAt, '2026-10-27T11:15:00.000Z')
  assert.equal(extended.expiresAt, '2026-10-27T17:15:00.000Z')
  assert.equal(extended.startAt, event.startAt)
  assert.deepEqual(extended.employee, event.employee)
  assert.deepEqual(extended.payment, event.payment)
  assert.equal(extended.status, 'waiting')

  const shorter = { endAt: '2026-10-27T09:30:00.000Z' }
  const edited = (await editEndTime(event._id, shorter, admin).expect(200)).body
    .event
  assert.equal(edited.endAt, shorter.endAt)
  assert.equal(edited.expiresAt, '2026-10-27T15:30:00.000Z')
  const { tasks } = (await employeeTasks().expect(200)).body
  assert.equal(tasks[0].endAt, edited.endAt)
  assert.equal(tasks[0].expiresAt, edited.expiresAt)
  const { busy } = (await availability(shorter.endAt, endAt).expect(200)).body
  assert.equal(busy.length, 0)
  const changes = activityEntries.filter(
    ({ action }) => action === 'event.updated',
  )
  assert.deepEqual(
    changes.map(({ actorRole }) => actorRole),
    ['Moderator', 'Director'],
  )
  assert.ok(changes.every(({ subjectId }) => subjectId === event._id))
})

test('resizing a job requires a valid end after its start and keeps adjacent bookings available', async () => {
  const { event } = (await eventRequest().expect(201)).body
  const nextStart = '2026-10-27T11:00:00Z'
  await eventRequest({
    startAt: nextStart,
    endAt: '2026-10-27T12:00:00Z',
  }).expect(201)
  for (const body of [
    {},
    { endAt, startAt },
    { endAt: startAt },
    { endAt: '2026-10-27T10:30' },
  ])
    await editEndTime(event._id, body).expect(400)
  await editEndTime('invalid', { endAt }).expect(400)
  await editEndTime(String(new mongoose.Types.ObjectId()), { endAt }).expect(
    404,
  )
  await editEndTime(event._id, { endAt: '2026-10-27T11:30:00Z' }).expect(409)
  assert.equal(
    schedules.get(String(alice._id)).events[0].endAt.toISOString(),
    endAt,
  )
  await editEndTime(event._id, { endAt: nextStart }).expect(200)
})

test('simultaneous booking and end time changes cannot overlap an employee’s jobs', async () => {
  const { event } = (await eventRequest().expect(201)).body
  const sharedEnd = '2026-10-27T11:00:00Z'
  const [edited, booked] = await Promise.all([
    editEndTime(event._id, { endAt: sharedEnd }),
    eventRequest({ startAt: '2026-10-27T10:30:00Z', endAt: sharedEnd }),
  ])
  if (edited.status === 200) assert.equal(booked.status, 409)
  else {
    assert.equal(edited.status, 409)
    assert.equal(booked.status, 201)
  }
})

test('only directors can set a job status directly', async (t) => {
  const { event } = (await eventRequest({ type: 'Fixing' }).expect(201)).body
  const start = { status: 'in_progress' }
  await request(app)
    .patch(`/api/mod/events/${event._id}/status`)
    .send(start)
    .expect(401)
  for (const user of [moderator, upperEmployee, alice])
    await editStatus(event._id, start, user)
      .set('X-User-Role', 'Director')
      .expect(403)
  for (const body of [
    {},
    { status: 'cancelled' },
    { status: '__proto__' },
    { ...start, endAt },
  ])
    await editStatus(event._id, body).expect(400)
  await editStatus('invalid', start).expect(400)
  await editStatus(String(new mongoose.Types.ObjectId()), start).expect(404)

  const started = (await editStatus(event._id, start).expect(200)).body.event
  assert.equal(started.status, 'in_progress')
  assert.equal(started.startedAt, startAt)
  assert.equal(started.version, 1)
  const active = await request(app)
    .get('/api/employee/tasks/active')
    .set('Cookie', sessionCookie(alice))
    .expect(200)
  assert.equal(active.body.tasks[0]._id, event._id)
  await jobAction(event._id, 'finish', started.version).expect(400)

  t.mock.timers.setTime(Date.parse(startAt) + 60000)
  const completed = (
    await editStatus(event._id, { status: 'completed' }).expect(200)
  ).body.event
  assert.equal(completed.status, 'completed')
  assert.equal(completed.finishedAt, new Date().toISOString())
  assert.equal(completed.completionReport, null)
  assert.equal(completed.version, 2)
  const retried = (
    await editStatus(event._id, { status: 'completed' }).expect(200)
  ).body.event
  assert.deepEqual(retried, completed)
  const changes = activityEntries.filter(
    ({ action }) => action === 'task.updated',
  )
  assert.equal(changes.length, 3)
  assert.ok(
    changes.every(
      ({ actorRole, subjectId }) =>
        actorRole === 'Director' && subjectId === event._id,
    ),
  )
  assert.deepEqual(
    TrackingSession.collection.updateMany.mock.calls.at(-1).arguments[0]
      .jobVersion,
    { $lt: 2 },
  )
})

test('director status changes and employee starts share the single-active-job limit', async () => {
  const first = (await eventRequest().expect(201)).body.event
  const second = (
    await eventRequest({
      startAt: endAt,
      endAt: '2026-10-27T11:00:00Z',
    }).expect(201)
  ).body.event
  const results = await Promise.all([
    editStatus(first._id, { status: 'in_progress' }),
    jobAction(second._id, 'start'),
  ])
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409])
  assert.equal(
    schedules
      .get(String(alice._id))
      .events.filter(({ status }) => status === 'in_progress').length,
    1,
  )
})

test('directors can expire jobs early and must extend the deadline before reopening overdue work', async (t) => {
  const { event } = (await eventRequest().expect(201)).body
  const expired = (
    await editStatus(event._id, { status: 'expired' }).expect(200)
  ).body.event
  assert.equal(expired.status, 'expired')
  assert.equal(expired.expiresAt, expiresAt)
  assert.equal(expired.statusChangedAt, startAt)
  await jobAction(event._id, 'start', expired.version).expect(409)

  const extended = (
    await editEndTime(event._id, { endAt: '2026-10-27T11:00:00Z' }).expect(200)
  ).body.event
  assert.equal(extended.status, 'expired')
  const reopened = (
    await editStatus(event._id, { status: 'waiting' }).expect(200)
  ).body.event
  assert.equal(reopened.status, 'waiting')
  t.mock.timers.setTime(Date.parse(extended.expiresAt))
  for (const status of ['waiting', 'in_progress']) {
    const { body } = await editStatus(event._id, { status }).expect(409)
    assert.match(body.message, /Extend the job end time/)
  }
  const { event: completed } = (
    await editStatus(event._id, { status: 'completed' }).expect(200)
  ).body
  assert.equal(completed.status, 'completed')
  assert.equal(completed.version, reopened.version + 2)
})

test('a job stores its type, address, employee, times, notes, and author', async () => {
  const response = await eventRequest({
    address: ' 10 El Tahrir Street, Cairo ',
    notes: ' Bring tools. ',
  }).expect(201)
  assert.equal(response.body.event.title, 'Internal')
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
  assert.equal(activity.subjectName, 'Internal')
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
    type: 'Fixing',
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
  assert.equal(response.body.busy[0].events[0].title, 'Internal')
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
    { title: 'Installation' },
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
    eventRequest({ type: 'Fixing' }),
    eventRequest({ type: 'Installation' }),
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

test('concurrent bookings apply extra pay exactly once when they cross the monthly quota', async (t) => {
  const policy = { jobsPerMonth: 1, extraPaymentPercentage: 10 }
  t.mock.method(User.collection, 'findOne', async ({ _id }) =>
    _id.equals(alice._id) ? { ...alice, ...policy } : moderator,
  )
  const baseCost = 10.05
  const secondSlot = { startAt: endAt, endAt: '2026-10-27T11:00:00.000Z' }
  await eventRequest().expect(400)
  await eventRequest({ baseCost, extraPayment: 123 }).expect(400)
  for (const invalidCost of [-1, 1.001, null, '10', 10_000_000]) {
    await eventRequest({ baseCost: invalidCost }).expect(400)
  }
  assert.equal(schedules.size, 0)

  const replies = await Promise.all([
    eventRequest({ baseCost }).expect(201),
    eventRequest({ baseCost, ...secondSlot }).expect(201),
  ])
  const payments = replies
    .map(({ body }) => body.event.payment)
    .sort((a, b) => a.extraPayment - b.extraPayment)
  assert.deepEqual(payments, [
    {
      baseCost,
      extraPaymentPercentage: 0,
      extraPayment: 0,
      totalPayment: 10.05,
    },
    {
      baseCost,
      extraPaymentPercentage: 10,
      extraPayment: 1.01,
      totalPayment: 11.06,
    },
  ])
  policy.extraPaymentPercentage = 25
  const calendar = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: secondSlot.endAt })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.deepEqual(
    calendar.body.events.map((event) => event.payment),
    replies.map(({ body }) => body.event.payment),
  )
})

test('availability and booking count assignments in the scheduled Cairo month', async (t) => {
  const policy = { jobsPerMonth: 1, extraPaymentPercentage: 20 }
  t.mock.method(User.collection, 'findOne', async ({ _id }) =>
    _id.equals(alice._id) ? { ...alice, ...policy } : moderator,
  )
  t.mock.method(User.collection, 'find', async () => ({
    toArray: async () => [{ ...alice, ...policy }],
  }))
  // UTC Oct 31, 22:00 is Cairo Nov 1, 00:00.
  await eventRequest({
    baseCost: 200,
    startAt: '2026-10-31T21:00:00Z',
    endAt: '2026-10-31T22:00:00Z',
  }).expect(201)
  const firstOfMonth = await eventRequest({
    baseCost: 200,
    startAt: '2026-10-31T22:00:00Z',
    endAt: '2026-10-31T23:00:00Z',
  }).expect(201)
  assert.equal(firstOfMonth.body.event.payment.extraPayment, 0)

  const nextSlot = {
    startAt: '2026-11-02T09:00:00Z',
    endAt: '2026-11-02T10:00:00Z',
  }
  const preview = await availability(
    nextSlot.startAt,
    nextSlot.endAt,
    moderator,
    {
      jobPayment: 'true',
    },
  ).expect(200)
  const [employee] = preview.body.available
  assert.equal(employee.monthlyJobCount, 1)
  assert.equal(employee.jobsPerMonth, 1)
  assert.equal(employee.extraPaymentPercentage, 20)
  const extra = await eventRequest({ ...nextSlot, baseCost: 200 }).expect(201)
  assert.equal(extra.body.event.payment.totalPayment, 240)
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
  assert.equal(cancellations[0].actorRole, 'Director')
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
          title: 'Internal',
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

test('all three Internal task types can be booked and returned by the calendar', async () => {
  const types = ['Fixing', 'Installation', 'Overlook']
  for (const [index, type] of types.entries()) {
    const start = `2026-10-27T${11 + index}:00:00.000Z`
    const end = `2026-10-27T${12 + index}:00:00.000Z`
    const response = await eventRequest({
      type,
      address: '1 شارع التحرير، القاهرة',
      startAt: start,
      endAt: end,
    }).expect(201)
    assert.equal(response.body.event.title, 'Internal')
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

test('Fixing jobs preserve their optional maintenance type in calendar and employee views', async () => {
  const types = ['periodic', 'fixing', 'contract']
  for (const [index, maintenanceType] of types.entries()) {
    const { body } = await eventRequest({
      type: 'Fixing',
      maintenanceType,
      startAt: `2026-10-27T${10 + index}:00:00Z`,
      endAt: `2026-10-27T${11 + index}:00:00Z`,
    }).expect(201)
    assert.equal(body.event.type, 'Fixing')
    assert.equal(body.event.maintenanceType, maintenanceType)
  }

  const until = '2026-10-27T13:00:00Z'
  const calendar = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: until })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  const employee = await employeeTasks().expect(200)
  const busy = await availability(startAt, until).expect(200)
  for (const tasks of [
    calendar.body.events,
    employee.body.tasks,
    busy.body.busy[0].events,
  ])
    assert.deepEqual(
      tasks.map((task) => task.maintenanceType),
      types,
    )
})

test('maintenance types reject unknown values and work only with Fixing', async () => {
  for (const invalid of [
    { type: 'Fixing', maintenanceType: 'unknown' },
    { type: 'Fixing', maintenanceType: ['periodic'] },
    { type: 'Fixing', maintenanceType: null },
    { type: 'Installation', maintenanceType: 'periodic' },
    { title: 'Central', type: 'custom', maintenanceType: 'contract' },
  ])
    await eventRequest(invalid).expect(400)
  assert.equal(schedules.size, 0)
})

test('Central task types and optional custom text survive all job read paths', async () => {
  const description = 'افحص الوحدة في السطح\nBring a long ladder.'
  const cases = Object.keys(TASK_TYPES_BY_JOB_TITLE.Central).map((type) => ({
    type,
    customJobDescription: type === 'custom' ? `  ${description}  ` : undefined,
  }))
  cases.push({ type: 'custom' })
  const fields = (task) => [task.title, task.type, task.customJobDescription]
  const expected = []
  for (const [index, { type, customJobDescription }] of cases.entries()) {
    const response = await eventRequest({
      title: 'Central',
      type,
      customJobDescription,
      startAt: `2026-10-27T${10 + index}:00:00.000Z`,
      endAt: `2026-10-27T${11 + index}:00:00.000Z`,
    }).expect(201)
    expected.push(['Central', type, customJobDescription?.trim()])
    assert.deepEqual(fields(response.body.event), expected.at(-1))
  }
  const until = '2026-10-27T15:00:00.000Z'
  const calendar = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: until })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  const busy = await availability(startAt, until).expect(200)
  const assigned = await employeeTasks().expect(200)
  assert.deepEqual(calendar.body.events.map(fields), expected)
  assert.deepEqual(busy.body.busy[0].events.map(fields), expected)
  assert.deepEqual(assigned.body.tasks.map(fields), expected)
  const custom = assigned.body.tasks.find((task) => task.customJobDescription)
  await jobAction(custom._id, 'start').expect(200)
  const response = await jobAction(custom._id, 'finish', 1).expect(200)
  const finished = response.body.tasks.find((task) => task._id === custom._id)
  assert.equal(finished.status, 'completed')
  assert.equal(finished.completionReport, null)
  assert.deepEqual(fields(finished), ['Central', 'custom', description])
})

test('mismatched titles and task types and invalid custom descriptions are rejected', async () => {
  for (const invalid of [
    { type: 'Internal' },
    { type: 'air_jobs' },
    { title: 'Central', type: 'Installation' },
    { title: 'Central', type: 'Internal' },
    { title: 'Central', type: '__proto__' },
    { title: ['Central'], type: 'air_jobs' },
    { internalSubtype: 'air_jobs' },
    { customJobDescription: 'Use a spare bracket' },
    {
      title: 'Central',
      type: 'air_jobs',
      customJobDescription: 'Use a spare bracket',
    },
    { title: 'Central', type: 'custom', customJobDescription: 15 },
    {
      title: 'Central',
      type: 'custom',
      customJobDescription: 'a'.repeat(MAX_CUSTOM_JOB_DESCRIPTION_LENGTH + 1),
    },
  ]) {
    await eventRequest(invalid).expect(400)
  }
  assert.equal(schedules.size, 0)
})

test('missing title, task type, or address is rejected before a schedule is written', async () => {
  for (const field of ['title', 'type', 'address']) {
    await eventRequest({ [field]: undefined }).expect(400)
  }
  assert.equal(schedules.size, 0)
})

test('legacy jobs without task type or address remain readable and cancellable', async () => {
  const response = await eventRequest().expect(201)
  const event = schedules.get(alice._id.toString()).events[0]
  event.title = 'Legacy installation'
  delete event.type
  delete event.address
  const calendar = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.equal(calendar.body.events[0].type, '')
  assert.equal(calendar.body.events[0].title, 'Legacy installation')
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
    title: 'Internal',
    type: 'Overlook',
    address: '10 El Tahrir Street, Cairo',
    startAt,
    endAt,
    createdBy: moderator._id,
  }
  for (const invalid of [
    { title: 'Site visit' },
    { title: 'Central' },
    { type: 'air_jobs' },
    { type: undefined },
    { type: 'Repair' },
    { maintenanceType: 'contract' },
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
  const legacy = EmployeeSchedule.hydrate({
    _id: new mongoose.Types.ObjectId(),
    employee: alice._id,
    employeeName: 'Alice',
    events: [
      {
        ...base,
        _id: new mongoose.Types.ObjectId(),
        title: 'Saved custom job',
        type: 'Internal',
        internalSubtype: 'custom',
      },
    ],
  })
  await legacy.validate()
  legacy.events[0].status = 'in_progress'
  await legacy.validate()
})

test('employees receive only their own assigned job summaries in schedule order', async () => {
  await eventRequest({
    notes: 'Bring tools.\nCall on arrival.',
    startAt: endAt,
    endAt: '2026-10-27T11:00:00Z',
  }).expect(201)
  await eventRequest({ type: 'Fixing' }).expect(201)
  await eventRequest({
    type: 'Overlook',
    employeeId: bob._id.toString(),
  }).expect(201)

  const { body, headers } = await request(app)
    .get('/api/employee/tasks')
    .set('Cookie', sessionCookie(alice))
    .expect(200)
  assert.equal(headers['cache-control'], 'no-store')
  assert.deepEqual(
    body.tasks.map((task) => task.type),
    ['Fixing', 'Installation'],
  )
  const [earlier, later] = body.tasks
  assert.equal(earlier.type, 'Fixing')
  assert.equal(earlier.address, '10 El Tahrir Street, Cairo')
  assert.equal(earlier.startAt, startAt)
  assert.equal(earlier.endAt, endAt)
  assert.equal(earlier.expiresAt, expiresAt)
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
      'expiresAt',
      'finishedAt',
      'lastAction',
      'notes',
      'reportSummary',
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
  const alicesJob = (await eventRequest().expect(201)).body.event
  const bobsJob = (
    await eventRequest({ employeeId: bob._id.toString() }).expect(201)
  ).body.event
  const response = await request(app)
    .get('/api/employee/tasks')
    .query({ employeeId: bob._id.toString(), role: 'Admin' })
    .set('X-User-Id', bob._id.toString())
    .set('X-User-Role', 'Admin')
    .set('Cookie', sessionCookie(alice))
    .expect(200)
  assert.deepEqual(
    response.body.tasks.map((task) => task._id),
    [alicesJob._id],
  )
  const own = await request(app)
    .get('/api/employee/tasks')
    .set('Cookie', sessionCookie(bob))
    .expect(200)
  assert.deepEqual(
    own.body.tasks.map((task) => task._id),
    [bobsJob._id],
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
  assert.equal(response.body.tasks[0].title, 'Internal')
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

test('an active job expires at the deadline and releases the single-job lock', async (t) => {
  const { event } = (await eventRequest().expect(201)).body
  assert.equal(event.expiresAt, expiresAt)
  const next = (
    await eventRequest({
      startAt: endAt,
      endAt: '2026-10-27T11:00:00Z',
    }).expect(201)
  ).body.event
  t.mock.timers.setTime(Date.parse(expiresAt) - 1)
  await jobAction(event._id, 'start').expect(200)
  await jobAction(next._id, 'start').expect(409)

  t.mock.timers.setTime(Date.parse(expiresAt))
  const active = await request(app)
    .get('/api/employee/tasks/active')
    .set('Cookie', sessionCookie(alice))
    .expect(200)
  assert.deepEqual(active.body.tasks, [])
  for (const action of ['finish', 'stop', 'cancel']) {
    const response = await jobAction(event._id, action, 1).expect(409)
    assert.equal(response.body.message, 'This job has expired.')
  }
  const { tasks } = (await jobAction(next._id, 'start').expect(200)).body
  assert.equal(tasks[0].status, 'expired')
  assert.equal(tasks[0].statusChangedAt, expiresAt)
  assert.equal(tasks[0].version, 2)
  assert.equal(tasks[0].finishedAt, null)
  assert.equal(tasks[1].status, 'in_progress')

  await request(app)
    .delete(`/api/mod/events/${event._id}`)
    .set('Cookie', sessionCookie(moderator))
    .expect(204)
  const [trackingFilter] =
    TrackingSession.collection.updateMany.mock.calls.at(-1).arguments
  assert.equal(String(trackingFilter.jobId), event._id)
  assert.equal(trackingFilter.active, true)
})

test('an overdue legacy waiting job cannot start and appears expired in both portals', async (t) => {
  const { event } = (await eventRequest().expect(201)).body
  const stored = schedules.get(String(alice._id)).events[0]
  delete stored.status
  delete stored.version

  t.mock.timers.setTime(Date.parse(expiresAt))
  const response = await jobAction(event._id, 'start').expect(409)
  assert.equal(response.body.message, 'This job has expired.')
  const { tasks } = (await employeeTasks().expect(200)).body
  assert.equal(tasks[0].status, 'expired')
  assert.equal(tasks[0].expiresAt, expiresAt)
  assert.equal(tasks[0].version, 1)
  const calendar = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.equal(calendar.body.events[0].status, 'expired')
  assert.equal(calendar.body.events[0].expiresAt, expiresAt)
  const { busy } = (await availability().expect(200)).body
  assert.equal(busy[0].events[0].status, 'expired')
  assert.equal(busy[0].events[0].expiresAt, expiresAt)
})

test('end time changes move the active deadline and revive expired work as waiting', async (t) => {
  const { event } = (await eventRequest().expect(201)).body
  await jobAction(event._id, 'start').expect(200)
  t.mock.timers.setTime(Date.parse(expiresAt) - 1)

  const longerEnd = '2026-10-27T11:00:00Z'
  const extended = (
    await editEndTime(event._id, { endAt: longerEnd }).expect(200)
  ).body.event
  assert.equal(extended.status, 'in_progress')
  assert.equal(extended.version, 1)
  t.mock.timers.setTime(Date.parse(expiresAt))
  const shorter = (await editEndTime(event._id, { endAt }).expect(200)).body
    .event
  assert.equal(shorter.status, 'expired')
  assert.equal(shorter.expiresAt, expiresAt)
  await jobAction(event._id, 'finish', 1).expect(409)

  const revived = (
    await editEndTime(event._id, { endAt: longerEnd }).expect(200)
  ).body.event
  assert.equal(revived.status, 'waiting')
  assert.equal(revived.startedAt, null)
  assert.equal(revived.version, 3)
  assert.equal(
    TrackingSession.collection.updateMany.mock.calls.at(-1).arguments[0]
      .jobVersion,
    1,
  )
  await jobAction(event._id, 'start', revived.version).expect(200)
})

function fixingReport() {
  return {
    customerName: 'Customer Name',
    address: 'Corrected customer address, Cairo',
    deviceType: 'Air conditioner',
    horsepower: '1.5 HP',
    model: 'AC-100',
    parts: [{ name: 'Capacitor', price: '125.50' }],
    amountPaid: '250.00',
    deviceStatus: 'Working normally after testing.',
    notes: 'Filter cleaned.',
  }
}

async function activeFixing() {
  const task = (await eventRequest({ type: 'Fixing' }).expect(201)).body.event
  await jobAction(task._id, 'start').expect(200)
  return task
}

function finishFixing(task, report = fixingReport(), user = alice) {
  return request(app)
    .post(`/api/employee/tasks/${task._id}/action`)
    .set('Cookie', sessionCookie(user))
    .field('action', 'finish')
    .field('version', '1')
    .field('report', JSON.stringify(report))
}

function installationReport() {
  return {
    space: ' Living room ',
    brand: 'Installation brand',
    model: 'AC-200',
    installationPlace: 'Wall above the living room window',
    deviceStatus: 'Cooling normally. Installation tested.',
    customerNotes: 'Please explain how to clean the filter.',
  }
}

async function activeInstallation() {
  const task = (await eventRequest({ type: 'Installation' }).expect(201)).body
    .event
  await jobAction(task._id, 'start').expect(200)
  return task
}

async function activeSmallHorsepowerJob() {
  const { body } = await eventRequest({
    title: 'Central',
    type: SMALL_HORSEPOWER_SUBTYPE,
  }).expect(201)
  await jobAction(body.event._id, 'start').expect(200)
  return body.event
}

const smallHorsepowerReport = {
  requiredDevices: 3,
  horsepower: '1.5 HP لكل جهاز',
  installationWay: 'Wall-mounted',
  model: 'AC-100',
  make: 'Example manufacturer',
  wayOfInstallation: 'Install on separate brackets.',
}

function finishSmallHorsepowerJob(task, report = smallHorsepowerReport) {
  return request(app)
    .post(`/api/employee/tasks/${task._id}/action`)
    .set('Cookie', sessionCookie(alice))
    .field('action', 'finish')
    .field('version', '1')
    .field('report', JSON.stringify(report))
}

test('small horsepower jobs stay in progress until a valid report is submitted', async () => {
  const task = await activeSmallHorsepowerJob()
  const finish = (report) =>
    request(app)
      .post(`/api/employee/tasks/${task._id}/action`)
      .set('Cookie', sessionCookie(alice))
      .send({ action: 'finish', version: 1, report })

  await jobAction(task._id, 'finish', 1).expect(400)
  for (const requiredDevices of [
    0,
    -1,
    1.5,
    '3',
    null,
    Number.MAX_SAFE_INTEGER + 1,
  ])
    await finish({ ...smallHorsepowerReport, requiredDevices }).expect(400)
  for (const { key, type, maxLength } of SMALL_HORSEPOWER_FIELDS) {
    if (type === 'number') continue
    await finish({ ...smallHorsepowerReport, [key]: ' ' }).expect(400)
    await finish({ ...smallHorsepowerReport, [key]: 123 }).expect(400)
    await finish({
      ...smallHorsepowerReport,
      [key]: 'x'.repeat(maxLength + 1),
    }).expect(400)
  }
  await finish({ ...smallHorsepowerReport, type: 'Installation' }).expect(400)
  await finishSmallHorsepowerJob(task)
    .attach('beforePhotos', photoBytes, 'before.png')
    .expect(400)

  const stored = schedules.get(String(alice._id)).events[0]
  assert.equal(stored.status, 'in_progress')
  assert.equal(stored.version, 1)
  assert.equal(stored.completionReport, null)
  assert.equal(photoRecords.size, 0)
})

test('small horsepower reports appear in both portals and support customer confirmation', async () => {
  const task = await activeSmallHorsepowerJob()
  const response = await finishSmallHorsepowerJob(task, {
    ...smallHorsepowerReport,
    make: ' Example manufacturer ',
  }).expect(200)
  const [completed] = response.body.tasks
  assert.equal(completed.status, 'completed')
  assert.equal(completed.title, 'Central')
  assert.equal(completed.type, SMALL_HORSEPOWER_SUBTYPE)
  assert.equal(completed.version, 2)
  assert.deepEqual(completed.customerConfirmation, pendingConfirmation)
  assert.deepEqual(completed.completionReport, {
    ...smallHorsepowerReport,
    type: SMALL_HORSEPOWER_SUBTYPE,
    photos: [],
    submittedAt: completed.finishedAt,
  })
  const stored = schedules.get(String(alice._id)).events[0]
  assert.ok(stored.customerReviewKey)
  const employee = await employeeTasks().expect(200)
  assertReportSummary(employee.body.tasks[0], completed.completionReport)
  assert.deepEqual(
    (await employeeReport(task._id).expect(200)).body.report,
    completed.completionReport,
  )
  const calendar = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assertReportSummary(calendar.body.events[0], completed.completionReport)
  assert.deepEqual(
    (await eventReport(task._id).expect(200)).body.report,
    completed.completionReport,
  )
  await finishSmallHorsepowerJob(task).expect(409)
  await request(app)
    .post(`/api/employee/tasks/${task._id}/customer-link`)
    .set('Cookie', sessionCookie(bob))
    .expect(404)
  const link = await customerLink(task)
  const reviewPath = `/api/customer-reviews/${task._id}`
  await request(app).get(reviewPath).expect(404)
  const review = await request(app)
    .get(reviewPath)
    .set('Authorization', `Bearer ${link.token}`)
    .expect(200)
  assert.deepEqual(review.body.report, completed.completionReport)
  assert.deepEqual(review.body.confirmation, pendingConfirmation)

  const { confirmed, ...ratings } = customerAnswers()
  const saved = await request(app)
    .post(`${reviewPath}/confirm`)
    .set('Authorization', `Bearer ${link.token}`)
    .send({ confirmed, ...ratings })
    .expect(200)
  assert.ok(saved.body.confirmation.confirmedAt)
  assert.deepEqual(saved.body.confirmation, {
    confirmedAt: saved.body.confirmation.confirmedAt,
    ...ratings,
  })
  assert.deepEqual(
    (await customerLink(task)).confirmation,
    saved.body.confirmation,
  )
})

test('existing small horsepower reports get a customer link on demand', async () => {
  const task = await activeSmallHorsepowerJob()
  const stored = schedules.get(String(alice._id)).events[0]
  stored.title = 'Legacy device installation'
  stored.type = 'Internal'
  stored.internalSubtype = SMALL_HORSEPOWER_SUBTYPE
  await finishSmallHorsepowerJob(task).expect(200)
  stored.customerReviewKey = null
  stored.customerConfirmation = null
  const link = await customerLink(task)
  assert.ok(stored.customerReviewKey)
  assert.equal((await customerLink(task)).path, link.path)
  assert.deepEqual(link.confirmation, pendingConfirmation)

  stored.internalSubtype = 'air_jobs'
  await request(app)
    .post(`/api/employee/tasks/${task._id}/customer-link`)
    .set('Cookie', sessionCookie(alice))
    .expect(404)
  await request(app)
    .get(`/api/customer-reviews/${task._id}`)
    .set('Authorization', `Bearer ${link.token}`)
    .expect(404)
})

function finishInstallation(task, report = installationReport(), user = alice) {
  return request(app)
    .post(`/api/employee/tasks/${task._id}/action`)
    .set('Cookie', sessionCookie(user))
    .field('action', 'finish')
    .field('version', '1')
    .field('report', JSON.stringify(report))
}

test('Installation jobs stay in progress until all six text fields are valid', async () => {
  const task = await activeInstallation()
  await jobAction(task._id, 'finish', 1).expect(400)
  for (const key of Object.keys(installationReport()))
    await finishInstallation(task, {
      ...installationReport(),
      [key]: '',
    }).expect(400)
  await finishInstallation(task, fixingReport()).expect(400)
  await finishInstallation(task)
    .attach('beforePhotos', photoBytes, 'before.png')
    .expect(400)
  const stored = schedules.get(String(alice._id)).events[0]
  assert.equal(stored.status, 'in_progress')
  assert.equal(stored.version, 1)
  assert.equal(stored.completionReport, null)
  assert.equal(stored.customerReviewKey, null)
  assert.equal(photoRecords.size, 0)
  assert.equal(
    activityEntries.filter((entry) => entry.action === 'task.finished').length,
    0,
  )
})

for (const format of ['JSON', 'multipart']) {
  test(`Installation reports submitted as ${format} complete the job and appear in both portals`, async () => {
    const task = await activeInstallation()
    const response = await (
      format === 'JSON'
        ? request(app)
            .post(`/api/employee/tasks/${task._id}/action`)
            .set('Cookie', sessionCookie(alice))
            .send({
              action: 'finish',
              version: 1,
              report: installationReport(),
            })
        : finishInstallation(task)
    ).expect(200)
    const finished = response.body.tasks[0]
    assert.equal(finished.status, 'completed')
    assert.equal(finished.version, 2)
    assert.equal(finished.address, task.address)
    assert.ok(finished.finishedAt)
    assert.deepEqual(finished.completionReport, {
      ...installationReport(),
      space: 'Living room',
      type: 'Installation',
      photos: [],
      submittedAt: finished.finishedAt,
    })
    assert.deepEqual(finished.customerConfirmation, pendingConfirmation)
    const restored = await employeeTasks().expect(200)
    assertReportSummary(restored.body.tasks[0], finished.completionReport)
    assert.deepEqual(
      (await employeeReport(task._id).expect(200)).body.report,
      finished.completionReport,
    )
    for (const user of [moderator, upperEmployee, admin]) {
      assert.deepEqual(
        (await eventReport(task._id, user).expect(200)).body.report,
        finished.completionReport,
      )
    }
    await finishInstallation(task, {
      ...installationReport(),
      brand: 'Changed',
    }).expect(409)
    assert.equal(
      schedules.get(String(alice._id)).events[0].completionReport.brand,
      installationReport().brand,
    )
    const trackingEnd =
      TrackingSession.collection.updateMany.mock.calls.at(-1).arguments
    assert.equal(trackingEnd[1].$set.endReason, 'job_ended')
  })
}

test('Installation reports enforce ownership, action and task versions before saving', async () => {
  const task = await activeInstallation()
  await finishInstallation(task, installationReport(), bob).expect(404)
  await finishInstallation(task, installationReport(), moderator).expect(403)
  for (const action of ['start', 'stop', 'cancel'])
    await request(app)
      .post(`/api/employee/tasks/${task._id}/action`)
      .set('Cookie', sessionCookie(alice))
      .send({ action, version: 1, report: installationReport() })
      .expect(400)
  await jobAction(task._id, 'stop', 1).expect(200)
  await jobAction(task._id, 'start', 2).expect(200)
  await finishInstallation(task).expect(409)
  assert.equal(
    schedules.get(String(alice._id)).events[0].completionReport,
    null,
  )
})

test('Installation customers use the same private review link and save confirmation and ratings once', async () => {
  const task = await activeInstallation()
  await request(app)
    .post(`/api/employee/tasks/${task._id}/customer-link`)
    .set('Cookie', sessionCookie(alice))
    .expect(404)
  const finished = await finishInstallation(task).expect(200)
  const link = await customerLink(task)
  assert.match(link.token, /^[A-Za-z0-9_-]{43}$/)
  assert.equal((await customerLink(task)).path, link.path)
  assert.deepEqual(link.confirmation, pendingConfirmation)
  await request(app)
    .post(`/api/employee/tasks/${task._id}/customer-link`)
    .set('Cookie', sessionCookie(bob))
    .expect(404)
  const path = `/api/customer-reviews/${task._id}`
  const review = await request(app)
    .get(path)
    .set('Authorization', `Bearer ${link.token}`)
    .expect(200)
  assert.deepEqual(Object.keys(review.body).sort(), [
    'confirmation',
    'report',
    'title',
  ])
  assert.deepEqual(review.body.report, finished.body.tasks[0].completionReport)
  assert.equal(review.headers['cache-control'], 'private, no-store')
  await request(app).get(path).expect(404)
  await request(app).get(path).set('Cookie', sessionCookie(alice)).expect(404)
  await request(app)
    .get(path)
    .set('Authorization', `Bearer ${'a'.repeat(43)}`)
    .expect(404)
  await request(app)
    .post(`${path}/confirm`)
    .set('Authorization', `Bearer ${link.token}`)
    .send({ confirmed: true })
    .expect(400)
  const confirmed = await request(app)
    .post(`${path}/confirm`)
    .set('Authorization', `Bearer ${link.token}`)
    .send(customerAnswers())
    .expect(200)
  assert.deepEqual(confirmed.body.confirmation, {
    confirmedAt: confirmed.body.confirmation.confirmedAt,
    arrivalRating: 5,
    efficiencyRating: 3,
    rating: 4,
    priceFairness: 'fair',
  })
  assert.ok(confirmed.body.confirmation.confirmedAt)
  const retry = await request(app)
    .post(`${path}/confirm`)
    .set('Authorization', `Bearer ${link.token}`)
    .send(customerAnswers({ rating: 1, priceFairness: 'not_fair' }))
    .expect(200)
  assert.deepEqual(retry.body.confirmation, confirmed.body.confirmation)
  const tasks = await employeeTasks().expect(200)
  assert.equal(
    tasks.body.tasks[0].reportSummary.confirmedAt,
    confirmed.body.confirmation.confirmedAt,
  )
  assert.deepEqual(
    (await employeeReport(task._id).expect(200)).body.confirmation,
    confirmed.body.confirmation,
  )
  assert.equal(JSON.stringify(tasks.body).includes(link.token), false)
  assert.equal(JSON.stringify(tasks.body).includes('customerReviewKey'), false)
})

test('reopening an Installation report can provision a link and rejects mismatched report types', async () => {
  const task = await activeInstallation()
  await finishInstallation(task).expect(200)
  const stored = schedules.get(String(alice._id)).events[0]
  stored.customerReviewKey = null
  stored.customerConfirmation = null
  const link = await customerLink(task)
  assert.deepEqual(link.confirmation, pendingConfirmation)
  assert.ok(stored.customerReviewKey)
  stored.type = 'Fixing'
  await request(app)
    .get(`/api/customer-reviews/${task._id}`)
    .set('Authorization', `Bearer ${link.token}`)
    .expect(404)
  await request(app)
    .post(`/api/employee/tasks/${task._id}/customer-link`)
    .set('Cookie', sessionCookie(alice))
    .expect(404)
})

test('Fixing jobs cannot finish without a valid report, including direct JSON requests', async () => {
  const task = await activeFixing()
  await jobAction(task._id, 'finish', 1).expect(400)
  await finishFixing(task, { ...fixingReport(), customerName: '' }).expect(400)
  const stored = schedules.get(String(alice._id)).events[0]
  assert.equal(stored.status, 'in_progress')
  assert.equal(stored.version, 1)
  assert.equal(stored.completionReport, null)
  assert.equal(photoRecords.size, 0)
  assert.equal(
    activityEntries.filter((entry) => entry.action === 'task.finished').length,
    0,
  )
})

test('finishing a Fixing job saves all report details and exposes them in both portals after the deadline', async (t) => {
  const task = await activeFixing()
  const { body } = await request(app)
    .post(`/api/employee/tasks/${task._id}/action`)
    .set('Cookie', sessionCookie(alice))
    .send({ action: 'finish', version: 1, report: fixingReport() })
    .expect(200)
  const finished = body.tasks[0]
  assert.equal(finished.status, 'completed')
  assert.equal(finished.version, 2)
  assert.equal(finished.address, task.address)
  assert.equal(finished.completionReport.address, fixingReport().address)
  assert.equal(finished.completionReport.customerName, 'Customer Name')
  assert.equal(finished.completionReport.type, 'Fixing')
  assert.deepEqual(finished.completionReport.parts, [
    { name: 'Capacitor', price: 125.5 },
  ])
  assert.equal(finished.completionReport.amountPaid, 250)
  assert.ok(finished.completionReport.submittedAt)
  assert.deepEqual(finished.completionReport.photos, [])
  t.mock.timers.setTime(Date.parse(expiresAt))
  const restored = await employeeTasks().expect(200)
  assert.equal(restored.body.tasks[0].status, 'completed')
  assertReportSummary(restored.body.tasks[0], finished.completionReport)
  assert.deepEqual(
    (await employeeReport(task._id).expect(200)).body.report,
    finished.completionReport,
  )
  assert.deepEqual(
    (await eventReport(task._id, upperEmployee).expect(200)).body.report,
    finished.completionReport,
  )
  await finishFixing(task, { ...fixingReport(), amountPaid: '0' }).expect(409)
  assert.equal(
    schedules.get(String(alice._id)).events[0].completionReport.amountPaid,
    250,
  )
})

test('before and after photos are saved, re-encoded, and readable only by their owner and supervisors', async () => {
  const task = await activeFixing()
  const { body } = await finishFixing(task)
    .attach('beforePhotos', photoBytes, {
      filename: '../../before.png',
      contentType: 'image/png',
    })
    .attach('afterPhotos', photoBytes, {
      filename: 'after.png',
      contentType: 'image/png',
    })
    .expect(200)
  const report = body.tasks[0].completionReport
  assert.equal(photoRecords.size, 2)
  assert.deepEqual(
    report.photos.map((photo) => photo.stage),
    ['before', 'after'],
  )
  const path = `/api/task-photos/${report.photos[0].photoId}`
  await request(app).get(path).expect(401)
  await request(app).get(path).set('Cookie', sessionCookie(bob)).expect(404)
  for (const user of [alice, moderator, upperEmployee, admin]) {
    const response = await request(app)
      .get(path)
      .set('Cookie', sessionCookie(user))
      .expect(200)
    assert.match(response.headers['content-type'], /image\/webp/)
    assert.match(response.headers['cache-control'], /no-store/)
    const metadata = await sharp(response.body).metadata()
    assert.equal(metadata.format, 'webp')
    assert.equal(metadata.width, 4)
    assert.equal(metadata.exif, undefined)
  }
  // An unlinked image cannot be retrieved even if its ID is known.
  schedules.get(String(alice._id)).events[0].completionReport.photos = []
  await request(app).get(path).set('Cookie', sessionCookie(admin)).expect(404)
})

test('invalid photos and excess uploads do not complete the job or leave saved images', async () => {
  const task = await activeFixing()
  await finishFixing(task)
    .attach('beforePhotos', photoBytes, {
      filename: 'valid.png',
      contentType: 'image/png',
    })
    .attach(
      'afterPhotos',
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"></svg>',
      ),
      { filename: 'fake.png', contentType: 'image/png' },
    )
    .expect(400)
  assert.equal(photoRecords.size, 0)
  await finishFixing(task)
    .attach('beforePhotos', Buffer.from('not an image'), {
      filename: 'fake.png',
      contentType: 'image/png',
    })
    .expect(400)
  await finishFixing(task)
    .attach('beforePhotos', photoBytes, {
      filename: 'image.svg',
      contentType: 'image/svg+xml',
    })
    .expect(400)
  await finishFixing(task)
    .attach('beforePhotos', Buffer.alloc(8 * 1024 * 1024 + 1), {
      filename: 'huge.png',
      contentType: 'image/png',
    })
    .expect(413)
  let excess = finishFixing(task)
  for (let index = 0; index < 4; index++)
    excess = excess.attach('beforePhotos', photoBytes, `photo-${index}.png`)
  await excess.expect(400)
  assert.equal(schedules.get(String(alice._id)).events[0].status, 'in_progress')
  assert.equal(photoRecords.size, 0)
})

test('report uploads enforce task ownership, role, action, and the current work version', async () => {
  const task = await activeFixing()
  await finishFixing(task, fixingReport(), bob)
    .attach('beforePhotos', photoBytes, 'photo.png')
    .expect(404)
  await finishFixing(task, fixingReport(), moderator).expect(403)
  await request(app)
    .post(`/api/employee/tasks/${task._id}/action`)
    .set('Cookie', sessionCookie(alice))
    .send({ action: 'stop', version: 1, report: fixingReport() })
    .expect(400)
  await jobAction(task._id, 'stop', 1).expect(200)
  await jobAction(task._id, 'start', 2).expect(200)
  await finishFixing(task)
    .attach('beforePhotos', photoBytes, 'photo.png')
    .expect(409)
  assert.equal(schedules.get(String(alice._id)).events[0].status, 'in_progress')
  assert.equal(photoRecords.size, 0)
})

test('a concurrent work change cleans up staged photos without attaching the report', async (t) => {
  const task = await activeFixing()
  t.mock.method(EmployeeSchedule.collection, 'updateOne', async () => ({
    acknowledged: true,
    matchedCount: 0,
    modifiedCount: 0,
  }))
  await finishFixing(task)
    .attach('beforePhotos', photoBytes, 'photo.png')
    .expect(409)
  assert.equal(photoRecords.size, 0)
  assert.equal(
    schedules.get(String(alice._id)).events[0].completionReport,
    null,
  )
})

test('a report upload that reaches the expiry deadline leaves no staged photos', async (t) => {
  const task = await activeFixing()
  t.mock.timers.setTime(Date.parse(expiresAt) - 1)
  t.mock.method(TaskPhoto.collection, 'insertOne', async (document) => {
    photoRecords.set(String(document._id), document)
    t.mock.timers.setTime(Date.parse(expiresAt))
    return { acknowledged: true, insertedId: document._id }
  })
  const response = await finishFixing(task)
    .attach('beforePhotos', photoBytes, 'photo.png')
    .expect(409)
  assert.equal(response.body.message, 'This job has expired.')
  assert.equal(photoRecords.size, 0)
  assert.equal(
    schedules.get(String(alice._id)).events[0].completionReport,
    null,
  )
})

test('other task types reject Fixing reports and malformed multipart fields are rejected', async () => {
  const task = (
    await eventRequest({
      title: 'Central',
      type: 'air_jobs',
    }).expect(201)
  ).body.event
  await jobAction(task._id, 'start').expect(200)
  await finishFixing(task).expect(400)
  await request(app)
    .post(`/api/employee/tasks/${task._id}/action`)
    .set('Cookie', sessionCookie(alice))
    .field('action', 'finish')
    .field('version', '1')
    .field('report', '{invalid')
    .expect(400)
  await request(app)
    .post(`/api/employee/tasks/${task._id}/action`)
    .set('Cookie', sessionCookie(alice))
    .field('action', 'finish')
    .field('version', '01')
    .field('report', JSON.stringify(fixingReport()))
    .expect(400)
  await jobAction(task._id, 'finish', 1).expect(200)
})

test('removing a completed Fixing task also removes its photos', async () => {
  const task = await activeFixing()
  await finishFixing(task)
    .attach('afterPhotos', photoBytes, 'after.png')
    .expect(200)
  assert.equal(photoRecords.size, 1)
  await request(app)
    .delete(`/api/mod/events/${task._id}`)
    .set('Cookie', sessionCookie(moderator))
    .expect(204)
  assert.equal(photoRecords.size, 0)
})

async function customerLink(task, user = alice) {
  const response = await request(app)
    .post(`/api/employee/tasks/${task._id}/customer-link`)
    .set('Cookie', sessionCookie(user))
    .expect(200)
  const url = new URL(response.body.path, 'https://tj.example')
  return {
    path: response.body.path,
    token: url.hash.slice(1),
    confirmation: response.body.confirmation,
  }
}

function customerAnswers(overrides = {}) {
  return {
    confirmed: true,
    arrivalRating: 5,
    efficiencyRating: 3,
    rating: 4,
    priceFairness: 'fair',
    ...overrides,
  }
}

const pendingConfirmation = {
  confirmedAt: null,
  arrivalRating: null,
  efficiencyRating: null,
  rating: null,
  priceFairness: null,
}

test('single-job report reads enforce ownership and leave report bodies out of bulk views', async () => {
  const first = await activeFixing()
  const firstClosed = await finishFixing(first)
    .attach('afterPhotos', photoBytes, 'after.png')
    .expect(200)
  const saved = firstClosed.body.tasks[0].completionReport
  const second = (
    await eventRequest({
      startAt: endAt,
      endAt: '2026-10-27T11:00:00Z',
    }).expect(201)
  ).body.event
  const changed = (await jobAction(second._id, 'start', 0).expect(200)).body
    .tasks
  assertReportSummary(
    changed.find(({ _id }) => _id === first._id),
    saved,
  )
  assert.equal(
    changed.find(({ _id }) => _id === second._id).completionReport,
    null,
  )

  const calendar = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.deepEqual(
    calendar.body.events.map(({ _id }) => _id),
    [first._id],
  )
  assertReportSummary(calendar.body.events[0], saved)
  const overlapping = await availability(startAt, endAt).expect(200)
  assert.deepEqual(
    overlapping.body.busy[0].events.map(({ _id }) => _id),
    [first._id],
  )
  assertReportSummary(overlapping.body.busy[0].events[0], saved)

  const active = await request(app)
    .get('/api/employee/tasks/active')
    .set('Cookie', sessionCookie(alice))
    .expect(200)
  assert.deepEqual(
    active.body.tasks.map(({ _id }) => _id),
    [second._id],
  )
  assert.equal(active.body.tasks[0].reportSummary, null)

  await request(app).get(`/api/employee/tasks/${first._id}/report`).expect(401)
  await employeeReport(first._id, bob)
    .query({ employeeId: String(alice._id) })
    .expect(404)
  await eventReport(first._id, alice).expect(403)
  await employeeReport('invalid-id').expect(400)
  await eventReport(new mongoose.Types.ObjectId()).expect(404)
  const response = await employeeReport(first._id).expect(200)
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.deepEqual(response.body, {
    report: saved,
    confirmation: pendingConfirmation,
  })
  assert.deepEqual(
    (await eventReport(first._id).expect(200)).body,
    response.body,
  )
  assert.deepEqual((await employeeReport(second._id).expect(200)).body, {
    report: null,
    confirmation: null,
  })
})

test('changing a completed job to waiting keeps its report, photos, and customer confirmation', async () => {
  const task = await activeFixing()
  const finished = await finishFixing(task)
    .attach('afterPhotos', photoBytes, 'photo.png')
    .expect(200)
  const { token } = await customerLink(task)
  const path = `/api/customer-reviews/${task._id}`
  const confirmed = await request(app)
    .post(`${path}/confirm`)
    .set('Authorization', `Bearer ${token}`)
    .send(customerAnswers())
    .expect(200)

  const { event } = (
    await editStatus(task._id, { status: 'waiting' }).expect(200)
  ).body
  assert.equal(event.status, 'waiting')
  assert.equal(event.startedAt, null)
  assert.equal(event.finishedAt, null)
  assert.deepEqual(
    event.completionReport,
    finished.body.tasks[0].completionReport,
  )
  assert.deepEqual(event.customerConfirmation, confirmed.body.confirmation)
  assert.equal(photoRecords.size, 1)
  await request(app)
    .get(path)
    .set('Authorization', `Bearer ${token}`)
    .expect(404)

  await editStatus(task._id, { status: 'completed' }).expect(200)
  const restored = await request(app)
    .get(path)
    .set('Authorization', `Bearer ${token}`)
    .expect(200)
  assert.deepEqual(restored.body.confirmation, confirmed.body.confirmation)
})

test('completed Fixing reports get private, durable customer links scoped to their owner', async () => {
  const task = await activeFixing()
  await request(app)
    .post(`/api/employee/tasks/${task._id}/customer-link`)
    .set('Cookie', sessionCookie(alice))
    .expect(404)
  await finishFixing(task).expect(200)
  const link = await customerLink(task)
  assert.match(link.token, /^[A-Za-z0-9_-]{43}$/)
  assert.deepEqual(link.confirmation, pendingConfirmation)
  assert.equal((await customerLink(task)).path, link.path)
  const stored = schedules.get(String(alice._id)).events[0]
  assert.notEqual(link.token, stored.customerReviewKey)
  const tasks = await employeeTasks().expect(200)
  assert.equal(tasks.body.tasks[0].reportSummary.confirmedAt, null)
  assert.equal(JSON.stringify(tasks.body).includes('customerReviewKey'), false)
  assert.equal(JSON.stringify(tasks.body).includes(link.token), false)
  for (const [user, status] of [
    [bob, 404],
    [moderator, 403],
    [upperEmployee, 403],
  ])
    await request(app)
      .post(`/api/employee/tasks/${task._id}/customer-link`)
      .set('Cookie', sessionCookie(user))
      .expect(status)
  await request(app)
    .post(`/api/employee/tasks/${task._id}/customer-link`)
    .expect(401)
})

test('a customer can read only the linked report and its photos without signing in', async () => {
  const task = await activeFixing()
  const finished = await finishFixing(task)
    .attach('beforePhotos', photoBytes, 'before.png')
    .expect(200)
  const link = await customerLink(task)
  const path = `/api/customer-reviews/${task._id}`
  const response = await request(app)
    .get(path)
    .set('Authorization', `Bearer ${link.token}`)
    .expect(200)
  assert.deepEqual(Object.keys(response.body).sort(), [
    'confirmation',
    'report',
    'title',
  ])
  assert.equal(response.body.report.customerName, fixingReport().customerName)
  assert.equal(response.headers['cache-control'], 'private, no-store')
  assert.equal(response.headers['referrer-policy'], 'no-referrer')
  assert.equal(
    JSON.stringify(response.body).includes('customerReviewKey'),
    false,
  )
  assert.equal(response.body.employee, undefined)
  await request(app).get(path).expect(404)
  await request(app).get(path).set('Cookie', sessionCookie(alice)).expect(404)
  await request(app)
    .get(path)
    .set('Authorization', `Bearer ${'a'.repeat(43)}`)
    .expect(404)
  await request(app)
    .get(`/api/customer-reviews/${new mongoose.Types.ObjectId()}`)
    .set('Authorization', `Bearer ${link.token}`)
    .expect(404)
  const photoId = finished.body.tasks[0].completionReport.photos[0].photoId
  const image = await request(app)
    .get(`${path}/photos/${photoId}`)
    .set('Authorization', `Bearer ${link.token}`)
    .expect(200)
  assert.match(image.headers['content-type'], /image\/webp/)
  assert.equal((await sharp(image.body).metadata()).format, 'webp')
  await request(app).get(`${path}/photos/${photoId}`).expect(404)
  await request(app)
    .get(`${path}/photos/${new mongoose.Types.ObjectId()}`)
    .set('Authorization', `Bearer ${link.token}`)
    .expect(404)
})

test('customer confirmation requires all three ratings, price fairness, and acknowledgement and saves all answers once', async () => {
  const task = await activeFixing()
  await finishFixing(task).expect(200)
  const { token } = await customerLink(task)
  const path = `/api/customer-reviews/${task._id}/confirm`
  for (const body of [
    {},
    { rating: 5 },
    customerAnswers({ confirmed: undefined }),
    customerAnswers({ confirmed: false }),
    customerAnswers({ confirmed: 'true' }),
    customerAnswers({ confirmedAt: 'forged' }),
    ...['rating', 'arrivalRating', 'efficiencyRating'].flatMap((key) =>
      [undefined, null, 0, 6, 2.5, '5', true, {}].map((value) =>
        customerAnswers({ [key]: value }),
      ),
    ),
    ...[undefined, null, '', 'unknown', 'Fair', 'not fair', true, 1, {}].map(
      (priceFairness) => customerAnswers({ priceFairness }),
    ),
  ]) {
    await request(app)
      .post(path)
      .set('Authorization', `Bearer ${token}`)
      .send(body)
      .expect(400)
  }
  assert.equal(
    schedules.get(String(alice._id)).events[0].customerConfirmation.confirmedAt,
    null,
  )
  await request(app).post(path).send(customerAnswers()).expect(404)
  await request(app)
    .post(path)
    .set('Authorization', `Bearer ${token}`)
    .set('Origin', 'https://evil.example')
    .send(customerAnswers())
    .expect(403)
  const first = await request(app)
    .post(path)
    .set('Authorization', `Bearer ${token}`)
    .send(customerAnswers())
    .expect(200)
  assert.equal(first.body.confirmation.rating, 4)
  assert.equal(first.body.confirmation.arrivalRating, 5)
  assert.equal(first.body.confirmation.efficiencyRating, 3)
  assert.equal(first.body.confirmation.priceFairness, 'fair')
  assert.ok(first.body.confirmation.confirmedAt)
  const second = await request(app)
    .post(path)
    .set('Authorization', `Bearer ${token}`)
    .send(
      customerAnswers({
        rating: 1,
        arrivalRating: 1,
        efficiencyRating: 1,
        priceFairness: 'not_fair',
      }),
    )
    .expect(200)
  assert.deepEqual(second.body.confirmation, first.body.confirmation)
  const restored = await employeeTasks().expect(200)
  assert.equal(restored.body.tasks[0].status, 'completed')
  assert.equal(restored.body.tasks[0].version, 2)
  assert.equal(
    restored.body.tasks[0].reportSummary.confirmedAt,
    first.body.confirmation.confirmedAt,
  )
  assert.deepEqual(
    (await employeeReport(task._id).expect(200)).body.confirmation,
    first.body.confirmation,
  )
  const calendar = await request(app)
    .get('/api/mod/events')
    .query({ from: startAt, to: endAt })
    .set('Cookie', sessionCookie(moderator))
    .expect(200)
  assert.equal(
    calendar.body.events[0].reportSummary.confirmedAt,
    first.body.confirmation.confirmedAt,
  )
  assert.deepEqual(
    (await eventReport(task._id).expect(200)).body.confirmation,
    first.body.confirmation,
  )
})

test('competing customer confirmations preserve one complete set of feedback without mixing answers', async () => {
  const task = await activeFixing()
  await finishFixing(task).expect(200)
  const { token } = await customerLink(task)
  const answers = [
    customerAnswers({
      rating: 2,
      arrivalRating: 3,
      efficiencyRating: 1,
      priceFairness: 'not_fair',
    }),
    customerAnswers({ rating: 5, arrivalRating: 4, efficiencyRating: 5 }),
  ]
  const replies = await Promise.all(
    answers.map((answer) =>
      request(app)
        .post(`/api/customer-reviews/${task._id}/confirm`)
        .set('Authorization', `Bearer ${token}`)
        .send(answer)
        .expect(200),
    ),
  )
  assert.deepEqual(replies[0].body.confirmation, replies[1].body.confirmation)
  const { confirmedAt, ...saved } = replies[0].body.confirmation
  assert.ok(confirmedAt)
  assert.ok(
    answers.some(({ confirmed: _confirmed, ...answer }) =>
      Object.keys(answer).every((key) => saved[key] === answer[key]),
    ),
  )
})

test('Not fair is saved with distinct arrival, efficiency, and overall ratings', async () => {
  const task = await activeFixing()
  await finishFixing(task).expect(200)
  const { token } = await customerLink(task)
  const response = await request(app)
    .post(`/api/customer-reviews/${task._id}/confirm`)
    .set('Authorization', `Bearer ${token}`)
    .send(
      customerAnswers({
        arrivalRating: 1,
        efficiencyRating: 2,
        rating: 5,
        priceFairness: 'not_fair',
      }),
    )
    .expect(200)
  const { confirmedAt, ...saved } = response.body.confirmation
  assert.ok(confirmedAt)
  assert.deepEqual(saved, {
    arrivalRating: 1,
    efficiencyRating: 2,
    rating: 5,
    priceFairness: 'not_fair',
  })
})

test('older confirmed reviews retain their original rating without inventing new feedback', async () => {
  const task = await activeFixing()
  await finishFixing(task).expect(200)
  const { token } = await customerLink(task)
  const confirmedAt = new Date('2026-10-27T10:00:00.000Z')
  schedules.get(String(alice._id)).events[0].customerConfirmation = {
    confirmedAt,
    rating: 3,
  }
  const expected = {
    confirmedAt: confirmedAt.toISOString(),
    rating: 3,
    arrivalRating: null,
    efficiencyRating: null,
    priceFairness: null,
  }
  const read = await request(app)
    .get(`/api/customer-reviews/${task._id}`)
    .set('Authorization', `Bearer ${token}`)
    .expect(200)
  assert.deepEqual(read.body.confirmation, expected)
  assert.deepEqual((await customerLink(task)).confirmation, expected)
  const retry = await request(app)
    .post(`/api/customer-reviews/${task._id}/confirm`)
    .set('Authorization', `Bearer ${token}`)
    .send(customerAnswers())
    .expect(200)
  assert.deepEqual(retry.body.confirmation, expected)
})

test('customer links and photos cannot be reused for another job and stop working after deletion', async () => {
  const first = await activeFixing()
  await finishFixing(first).expect(200)
  const firstLink = await customerLink(first)
  const second = (
    await eventRequest({ type: 'Fixing', employeeId: String(bob._id) }).expect(
      201,
    )
  ).body.event
  await jobAction(second._id, 'start', 0, bob).expect(200)
  const finished = await finishFixing(second, fixingReport(), bob)
    .attach('afterPhotos', photoBytes, 'after.png')
    .expect(200)
  const secondLink = await customerLink(second, bob)
  const photoId = finished.body.tasks[0].completionReport.photos[0].photoId
  assert.notEqual(firstLink.token, secondLink.token)
  await request(app)
    .get(`/api/customer-reviews/${second._id}`)
    .set('Authorization', `Bearer ${firstLink.token}`)
    .expect(404)
  await request(app)
    .get(`/api/customer-reviews/${first._id}/photos/${photoId}`)
    .set('Authorization', `Bearer ${firstLink.token}`)
    .expect(404)
  await request(app)
    .delete(`/api/mod/events/${second._id}`)
    .set('Cookie', sessionCookie(moderator))
    .expect(204)
  await request(app)
    .get(`/api/customer-reviews/${second._id}`)
    .set('Authorization', `Bearer ${secondLink.token}`)
    .expect(404)
  await request(app)
    .get(`/api/customer-reviews/${second._id}/photos/${photoId}`)
    .set('Authorization', `Bearer ${secondLink.token}`)
    .expect(404)
})

test('older completed Fixing reports can receive a customer link when reopened', async () => {
  const task = await activeFixing()
  await finishFixing(task).expect(200)
  const stored = schedules.get(String(alice._id)).events[0]
  delete stored.customerReviewKey
  delete stored.customerConfirmation
  const link = await customerLink(task)
  assert.ok(stored.customerReviewKey)
  assert.deepEqual(link.confirmation, pendingConfirmation)
  assert.equal((await customerLink(task)).path, link.path)
  const response = await request(app)
    .get(`/api/customer-reviews/${task._id}`)
    .set('Authorization', `Bearer ${link.token}`)
    .expect(200)
  assert.equal(response.body.report.customerName, fixingReport().customerName)
})

test('finishing a legacy Internal job without a subtype prevents it from being started again', async () => {
  const created = (
    await eventRequest({
      title: 'Central',
      type: 'air_jobs',
    }).expect(201)
  ).body.event
  const legacy = schedules.get(alice._id.toString()).events[0]
  legacy.title = 'Legacy Internal job'
  legacy.type = 'Internal'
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
  const created = (
    await eventRequest({
      title: 'Central',
      type: 'air_jobs',
    }).expect(201)
  ).body.event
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

function overlookReport(overrides = {}) {
  return {
    price: 15000,
    recommendedHorsepower: ' 2.25 HP ',
    roomSpace: 'Living room, 25 m²',
    recommendedModel: 'AC-200',
    futureInstallationPlace: 'Wall above the window',
    customerAcceptance: 'Yes',
    ...overrides,
  }
}

async function activeOverlook() {
  const task = (await eventRequest({ type: 'Overlook' }).expect(201)).body.event
  await jobAction(task._id, 'start').expect(200)
  return task
}

function finishOverlook(
  task,
  report = overlookReport(),
  user = alice,
  version = 1,
) {
  return request(app)
    .post(`/api/employee/tasks/${task._id}/action`)
    .set('Cookie', sessionCookie(user))
    .send({ action: 'finish', version, report })
}

test('Overlook jobs cannot finish without a valid report and an explanation for a decline', async () => {
  const task = await activeOverlook()
  await jobAction(task._id, 'finish', 1).expect(400)
  for (const report of [
    overlookReport({ price: 10.5 }),
    overlookReport({ price: '15000' }),
    overlookReport({ customerAcceptance: 'No' }),
    overlookReport({ customerAcceptance: 'No', rejectionNotes: '  ' }),
    overlookReport({ customerAcceptance: 'Maybe' }),
    overlookReport({ roomSpace: '' }),
    fixingReport(),
    installationReport(),
  ])
    await finishOverlook(task, report).expect(400)
  await request(app)
    .post(`/api/employee/tasks/${task._id}/action`)
    .set('Cookie', sessionCookie(alice))
    .field('action', 'finish')
    .field('version', '1')
    .field('report', JSON.stringify(overlookReport()))
    .attach('beforePhotos', photoBytes, 'before.png')
    .expect(400)
  const stored = schedules.get(String(alice._id)).events[0]
  assert.equal(stored.status, 'in_progress')
  assert.equal(stored.version, 1)
  assert.equal(stored.completionReport, null)
  assert.equal(stored.customerReviewKey, null)
  assert.equal(photoRecords.size, 0)
})

for (const [format, customerAcceptance] of [
  ['JSON', 'Yes'],
  ['multipart', 'No'],
]) {
  test(`Overlook ${format} reports preserve the ${customerAcceptance} answer and appear in employee and supervisor details`, async () => {
    const task = await activeOverlook()
    const report = overlookReport({
      customerAcceptance,
      rejectionNotes: customerAcceptance === 'No' ? ' Above budget. ' : '',
    })
    const response = await (
      format === 'JSON'
        ? finishOverlook(task, report)
        : request(app)
            .post(`/api/employee/tasks/${task._id}/action`)
            .set('Cookie', sessionCookie(alice))
            .field('action', 'finish')
            .field('version', '1')
            .field('report', JSON.stringify(report))
    ).expect(200)
    const finished = response.body.tasks[0]
    assert.equal(finished.status, 'completed')
    assert.equal(finished.version, 2)
    assert.deepEqual(finished.completionReport, {
      ...report,
      recommendedHorsepower: '2.25 HP',
      rejectionNotes: customerAcceptance === 'No' ? 'Above budget.' : '',
      type: 'Overlook',
      photos: [],
      submittedAt: finished.finishedAt,
    })
    assert.equal(Number.isInteger(finished.completionReport.price), true)
    assert.deepEqual(finished.customerConfirmation, pendingConfirmation)
    assert.deepEqual(
      (await employeeReport(task._id).expect(200)).body.report,
      finished.completionReport,
    )
    for (const user of [moderator, upperEmployee, admin]) {
      assert.deepEqual(
        (await eventReport(task._id, user).expect(200)).body.report,
        finished.completionReport,
      )
    }
    await finishOverlook(task, overlookReport({ price: 1 })).expect(409)
    assert.equal(
      schedules.get(String(alice._id)).events[0].completionReport.price,
      report.price,
    )
    const trackingEnd =
      TrackingSession.collection.updateMany.mock.calls.at(-1).arguments
    assert.equal(trackingEnd[1].$set.endReason, 'job_ended')
  })
}

test('Overlook report submission enforces ownership, allowed actions and the active version', async () => {
  const task = await activeOverlook()
  await finishOverlook(task, overlookReport(), bob).expect(404)
  await finishOverlook(task, overlookReport(), moderator).expect(403)
  for (const action of ['start', 'stop', 'cancel'])
    await request(app)
      .post(`/api/employee/tasks/${task._id}/action`)
      .set('Cookie', sessionCookie(alice))
      .send({ action, version: 1, report: overlookReport() })
      .expect(400)
  await jobAction(task._id, 'stop', 1).expect(200)
  await jobAction(task._id, 'start', 2).expect(200)
  await finishOverlook(task).expect(409)
  await finishOverlook(task, overlookReport(), alice, 3).expect(200)
})

for (const customerAcceptance of ['Yes', 'No']) {
  test(`Overlook QR review and confirmation preserve the customer's ${customerAcceptance} decision`, async () => {
    const task = await activeOverlook()
    await request(app)
      .post(`/api/employee/tasks/${task._id}/customer-link`)
      .set('Cookie', sessionCookie(alice))
      .expect(404)
    const finished = await finishOverlook(
      task,
      overlookReport({
        customerAcceptance,
        rejectionNotes: 'Above budget',
      }),
    ).expect(200)
    const link = await customerLink(task)
    assert.match(link.token, /^[A-Za-z0-9_-]{43}$/)
    assert.equal((await customerLink(task)).path, link.path)
    assert.deepEqual(link.confirmation, pendingConfirmation)
    await request(app)
      .post(`/api/employee/tasks/${task._id}/customer-link`)
      .set('Cookie', sessionCookie(bob))
      .expect(404)
    const path = `/api/customer-reviews/${task._id}`
    const review = await request(app)
      .get(path)
      .set('Authorization', `Bearer ${link.token}`)
      .expect(200)
    assert.deepEqual(
      review.body.report,
      finished.body.tasks[0].completionReport,
    )
    assert.equal(review.headers['cache-control'], 'private, no-store')
    await request(app).get(path).expect(404)
    await request(app).get(path).set('Cookie', sessionCookie(alice)).expect(404)
    await request(app)
      .get(path)
      .set('Authorization', `Bearer ${'a'.repeat(43)}`)
      .expect(404)
    await request(app)
      .post(`${path}/confirm`)
      .set('Authorization', `Bearer ${link.token}`)
      .send({ confirmed: true })
      .expect(400)
    const confirmed = await request(app)
      .post(`${path}/confirm`)
      .set('Authorization', `Bearer ${link.token}`)
      .send(customerAnswers())
      .expect(200)
    assert.ok(confirmed.body.confirmation.confirmedAt)
    assert.equal(confirmed.body.confirmation.rating, 4)
    assert.equal(confirmed.body.confirmation.arrivalRating, 5)
    assert.equal(confirmed.body.confirmation.efficiencyRating, 3)
    assert.equal(confirmed.body.confirmation.priceFairness, 'fair')
    assert.equal(confirmed.body.report.customerAcceptance, customerAcceptance)
    assert.equal(
      confirmed.body.report.rejectionNotes,
      customerAcceptance === 'No' ? 'Above budget' : '',
    )
    const retry = await request(app)
      .post(`${path}/confirm`)
      .set('Authorization', `Bearer ${link.token}`)
      .send(customerAnswers({ rating: 1, priceFairness: 'not_fair' }))
      .expect(200)
    assert.deepEqual(retry.body.confirmation, confirmed.body.confirmation)
    const tasks = await employeeTasks().expect(200)
    assert.equal(
      tasks.body.tasks[0].reportSummary.confirmedAt,
      confirmed.body.confirmation.confirmedAt,
    )
    assert.deepEqual(
      (await employeeReport(task._id).expect(200)).body.confirmation,
      confirmed.body.confirmation,
    )
    assert.equal(JSON.stringify(tasks.body).includes(link.token), false)
    assert.equal(
      JSON.stringify(tasks.body).includes('customerReviewKey'),
      false,
    )
  })
}

test('Overlook reports can provision a missing customer key and reject mismatched task types', async () => {
  const task = await activeOverlook()
  await finishOverlook(task).expect(200)
  const stored = schedules.get(String(alice._id)).events[0]
  stored.customerReviewKey = null
  stored.customerConfirmation = null
  const link = await customerLink(task)
  assert.deepEqual(link.confirmation, pendingConfirmation)
  assert.ok(stored.customerReviewKey)
  stored.type = 'Installation'
  await request(app)
    .get(`/api/customer-reviews/${task._id}`)
    .set('Authorization', `Bearer ${link.token}`)
    .expect(404)
  await request(app)
    .post(`/api/employee/tasks/${task._id}/customer-link`)
    .set('Cookie', sessionCookie(alice))
    .expect(404)
})

test('the model validates job statuses and nonnegative integer versions', async () => {
  const base = {
    title: 'Internal',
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
