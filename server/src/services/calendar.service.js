import mongoose from 'mongoose'
import { randomBytes } from 'node:crypto'
import { DateTime } from 'luxon'
import { calculateJobPayment, isJobCost } from '../../../shared/job-payment.js'
import EmployeeSchedule from '../models/employee-schedule.model.js'
import User from '../models/user.model.js'
import {
  completionReportType,
  FIXING_MAINTENANCE_TYPES,
  isTaskTypeForTitle,
  JOB_TITLES,
  MAX_CUSTOM_JOB_DESCRIPTION_LENGTH,
  SMALL_HORSEPOWER_SUBTYPE,
  TASK_ACTIONS,
  TASK_STATUS_LABELS,
} from '../../../shared/tasks.js'
import { validateFixingReport } from './fixing-report.service.js'
import { validateInstallationReport } from './installation-report.service.js'
import { validateOverlookReport } from './overlook-report.service.js'
import { validateSmallHorsepowerReport } from './small-horsepower-report.service.js'
import { saveTaskPhotos, removeTaskPhotos } from './task-photo.service.js'
import TaskPhoto from '../models/task-photo.model.js'
import { assignableRoleFilter } from './role-permission.service.js'
import { jobEndCutoff, jobExpiresAt, jobIsDue } from './job-expiry.service.js'
import { endJobTracking } from './tracking.service.js'

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 })
}

function parseTime(value) {
  if (typeof value !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    throw badRequest('Provide an ISO date and time with a timezone.')
  }
  const time = DateTime.fromISO(value, { setZone: true })
  if (!time.isValid) throw badRequest('Provide a valid date and time.')
  return time.toJSDate()
}

function timeRange(startAt, endAt) {
  if (startAt >= endAt)
    throw badRequest('The end time must be after the start time.')
  return { startAt, endAt }
}

export function validateRange(start, end) {
  return timeRange(parseTime(start), parseTime(end))
}

export function overlapFilter({ startAt, endAt }) {
  // Endpoints may touch: a 10:00–11:00 job can follow a 09:00–10:00 job.
  return { startAt: { $lt: endAt }, endAt: { $gt: startAt } }
}

function activeJobMatch(cutoff) {
  return { status: 'in_progress', endAt: { $gt: cutoff } }
}

function bookingConflict() {
  return Object.assign(
    new Error(
      'This employee already has a job during that time. Choose an available employee or change the time.',
    ),
    { status: 409 },
  )
}

const storedJobs = { $ifNull: ['$events', []] }
const jobFields = [
  '_id',
  'title',
  'type',
  'maintenanceType',
  'internalSubtype',
  'customJobDescription',
  'address',
  'status',
  'version',
  'startedAt',
  'finishedAt',
  'statusChangedAt',
  'lastAction',
  'startAt',
  'endAt',
  'notes',
  'createdBy',
  'createdAt',
]

function filterJobs(...conditions) {
  return {
    $filter: { input: storedJobs, as: 'job', cond: { $and: conditions } },
  }
}

function overlappingJobs({ startAt, endAt }) {
  return filterJobs(
    { $lt: ['$$job.startAt', endAt] },
    { $gt: ['$$job.endAt', startAt] },
  )
}

function projectJobs(input, { includePayment = true, reportId } = {}) {
  const summary = {
    ...Object.fromEntries(jobFields.map((field) => [field, `$$job.${field}`])),
    ...(includePayment && { payment: '$$job.payment' }),
    reportSummary: {
      $cond: [
        { $ne: [{ $ifNull: ['$$job.completionReport', null] }, null] },
        {
          type: { $ifNull: ['$$job.completionReport.type', null] },
          submittedAt: {
            $ifNull: ['$$job.completionReport.submittedAt', null],
          },
          confirmedAt: {
            $ifNull: ['$$job.customerConfirmation.confirmedAt', null],
          },
        },
        null,
      ],
    },
  }
  // An action can return the report for the job it just changed.
  const projected = reportId
    ? {
        $mergeObjects: [
          summary,
          {
            $cond: [
              { $eq: ['$$job._id', reportId] },
              {
                completionReport: '$$job.completionReport',
                customerConfirmation: '$$job.customerConfirmation',
              },
              {},
            ],
          },
        ],
      }
    : summary
  return { $map: { input, as: 'job', in: projected } }
}

function scheduledMonth(startAt) {
  const start = DateTime.fromJSDate(startAt, { zone: 'Africa/Cairo' }).startOf(
    'month',
  )
  return {
    $gte: start.toJSDate(),
    $lt: start.plus({ months: 1 }).startOf('month').toJSDate(),
  }
}

function employeeDetails(user, schedule) {
  return user
    ? {
        _id: user._id,
        publicName: user.publicName || user.username,
        username: user.username,
      }
    : {
        _id: schedule.employee,
        publicName: schedule.employeeName,
        username: '',
        removed: true,
      }
}

function eventDetails(
  event,
  employee,
  now,
  { includePayment = true, includeReport = false } = {},
) {
  const expiresAt = jobExpiresAt(event.endAt)
  const due = jobIsDue(event, now)
  return {
    _id: event._id,
    title: event.title,
    type: event.type || '',
    ...(event.maintenanceType && { maintenanceType: event.maintenanceType }),
    ...(event.internalSubtype && { internalSubtype: event.internalSubtype }),
    ...(event.customJobDescription && {
      customJobDescription: event.customJobDescription,
    }),
    address: event.address || '',
    ...(includePayment && event.payment && { payment: event.payment }),
    status: due ? 'expired' : event.status || 'waiting',
    version: (event.version || 0) + (due ? 1 : 0),
    startedAt: event.startedAt || null,
    finishedAt: event.finishedAt || null,
    reportSummary:
      event.reportSummary ??
      (event.completionReport
        ? {
            type: event.completionReport.type ?? null,
            submittedAt: event.completionReport.submittedAt ?? null,
            confirmedAt: event.customerConfirmation?.confirmedAt ?? null,
          }
        : null),
    ...(includeReport && {
      completionReport: event.completionReport || null,
      customerConfirmation: event.customerConfirmation || null,
    }),
    statusChangedAt: due ? expiresAt : event.statusChangedAt || null,
    lastAction: event.lastAction || '',
    startAt: event.startAt,
    endAt: event.endAt,
    expiresAt,
    notes: event.notes,
    createdAt: event.createdAt,
    employee,
  }
}

export async function listCalendarEvents(range) {
  const schedules = await EmployeeSchedule.find(
    { events: { $elemMatch: overlapFilter(range) } },
    {
      employee: 1,
      employeeName: 1,
      events: projectJobs(overlappingJobs(range)),
    },
  ).lean()
  if (!schedules.length) return []
  const users = await User.find({
    _id: { $in: schedules.map((schedule) => schedule.employee) },
  })
    .select('publicName username')
    .lean()
  const usersById = new Map(users.map((user) => [user._id.toString(), user]))
  const now = new Date()
  return schedules
    .flatMap((schedule) => {
      const employee = employeeDetails(
        usersById.get(schedule.employee.toString()),
        schedule,
      )
      return schedule.events.map((event) => eventDetails(event, employee, now))
    })
    .sort(
      (first, second) =>
        first.startAt - second.startAt ||
        first.title.localeCompare(second.title),
    )
}

async function scheduledTasks(employee, { activeOnly = false, reportId } = {}) {
  const now = new Date()
  const active = activeJobMatch(jobEndCutoff(now))
  // Always scope assignments to the authenticated account, never a client ID.
  const schedule = await EmployeeSchedule.findOne(
    {
      employee: employee._id,
      ...(activeOnly && { events: { $elemMatch: active } }),
    },
    {
      events: projectJobs(
        activeOnly
          ? filterJobs(
              { $eq: ['$$job.status', active.status] },
              { $gt: ['$$job.endAt', active.endAt.$gt] },
            )
          : storedJobs,
        { includePayment: false, reportId },
      ),
    },
  ).lean()
  const events = schedule?.events || []
  if (!events.length) return []
  const authorIds = [
    ...new Set(
      events.map((event) => event.createdBy?.toString()).filter(Boolean),
    ),
  ]
  const authors = authorIds.length
    ? await User.find({ _id: { $in: authorIds } })
        .select('publicName username')
        .lean()
    : []
  const authorsById = new Map(
    authors.map((author) => [author._id.toString(), author]),
  )
  return events
    .sort(
      (first, second) =>
        first.startAt - second.startAt ||
        first.title.localeCompare(second.title),
    )
    .map((event) => {
      const author = authorsById.get(event.createdBy?.toString())
      return {
        ...eventDetails(event, employeeDetails(employee), now, {
          includePayment: false,
          includeReport: reportId && event._id.equals(reportId),
        }),
        assignedBy: author ? author.publicName || author.username : '',
      }
    })
}

export function listEmployeeTasks(employee) {
  return scheduledTasks(employee)
}

export async function hasActiveTask(employee, taskId) {
  if (taskId !== undefined && !mongoose.isObjectIdOrHexString(taskId))
    return false
  return Boolean(
    await EmployeeSchedule.exists({
      employee: employee._id,
      events: {
        $elemMatch: {
          ...activeJobMatch(jobEndCutoff()),
          ...(taskId !== undefined && { _id: taskId }),
        },
      },
    }),
  )
}

export function listActiveTasks(employee) {
  return scheduledTasks(employee, { activeOnly: true })
}

export async function getAvailability(range, includeJobs, includeJobPayment) {
  const employees = await User.find(await assignableRoleFilter())
    .select(
      includeJobPayment
        ? 'publicName username jobsPerMonth extraPaymentPercentage'
        : 'publicName username',
    )
    .sort({ publicName: 1, username: 1 })
    .lean()
  if (!employees.length) return { available: [], busy: [] }
  const overlap = { events: { $elemMatch: overlapFilter(range) } }
  const month = includeJobPayment ? scheduledMonth(range.startAt) : null
  const matching = overlappingJobs(range)
  const schedules = await EmployeeSchedule.find(
    {
      employee: { $in: employees.map((employee) => employee._id) },
      ...(month
        ? { $or: [overlap, { events: { $elemMatch: { startAt: month } } }] }
        : overlap),
    },
    {
      employee: 1,
      ...(includeJobs
        ? { events: projectJobs(matching) }
        : { busy: { $gt: [{ $size: matching }, 0] } }),
      ...(month && {
        monthlyJobCount: {
          $size: filterJobs(
            { $gte: ['$$job.startAt', month.$gte] },
            { $lt: ['$$job.startAt', month.$lt] },
          ),
        },
      }),
    },
  ).lean()
  const schedulesById = new Map(
    schedules.map((schedule) => [schedule.employee.toString(), schedule]),
  )
  const available = []
  const busy = []
  const now = new Date()
  for (const employee of employees) {
    const details = includeJobs
      ? employeeDetails(employee)
      : {
          _id: employee._id,
          publicName: employee.publicName || employee.username,
        }
    const schedule = schedulesById.get(employee._id.toString())
    const events = schedule?.events || []
    if (events.length || schedule?.busy)
      busy.push({
        employee: details,
        events: events
          .sort((first, second) => first.startAt - second.startAt)
          .map((event) => eventDetails(event, details, now)),
      })
    else {
      if (month) {
        details.jobsPerMonth = employee.jobsPerMonth ?? 0
        details.extraPaymentPercentage = employee.extraPaymentPercentage ?? 0
        details.monthlyJobCount = schedule?.monthlyJobCount ?? 0
      }
      available.push(details)
    }
  }
  return { available, busy }
}

export async function createCalendarEvent(body, createdBy) {
  const allowed = new Set([
    'title',
    'type',
    'maintenanceType',
    'customJobDescription',
    'address',
    'baseCost',
    'employeeId',
    'startAt',
    'endAt',
    'notes',
  ])
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !allowed.has(key))
  ) {
    throw badRequest(
      'Provide title, type, address, employeeId, startAt, endAt, and supported job options.',
    )
  }
  const { title, type, maintenanceType, customJobDescription, baseCost } = body
  if (!JOB_TITLES.includes(title))
    throw badRequest('Choose Central or Internal as the job title.')
  if (!isTaskTypeForTitle(title, type))
    throw badRequest('Choose a task type available for this job title.')
  if (
    maintenanceType !== undefined &&
    (type !== 'Fixing' ||
      typeof maintenanceType !== 'string' ||
      !Object.hasOwn(FIXING_MAINTENANCE_TYPES, maintenanceType))
  )
    throw badRequest('Choose a valid maintenance type for a Fixing job.')
  if (customJobDescription !== undefined) {
    if (type !== 'custom') {
      throw badRequest('Only Custom jobs can have a custom job description.')
    }
    if (
      typeof customJobDescription !== 'string' ||
      customJobDescription.trim().length > MAX_CUSTOM_JOB_DESCRIPTION_LENGTH
    ) {
      throw badRequest(
        `The custom job description must be text with at most ${MAX_CUSTOM_JOB_DESCRIPTION_LENGTH} characters.`,
      )
    }
  }
  if (
    typeof body.address !== 'string' ||
    !body.address.trim() ||
    body.address.trim().length > 500
  ) {
    throw badRequest('The address must contain between 1 and 500 characters.')
  }
  if (
    body.notes !== undefined &&
    (typeof body.notes !== 'string' || body.notes.trim().length > 2000)
  ) {
    throw badRequest('Notes must contain at most 2000 characters.')
  }
  if (!mongoose.isObjectIdOrHexString(body.employeeId))
    throw badRequest('Choose a valid employee.')
  if (baseCost !== undefined && !isJobCost(baseCost))
    throw badRequest(
      'Base job cost must be between 0 and 9,999,999.99 with up to two decimal places.',
    )
  const range = validateRange(body.startAt, body.endAt)
  const employee = await User.findOne({
    _id: body.employeeId,
    ...(await assignableRoleFilter()),
  })
    .select('publicName username jobsPerMonth extraPaymentPercentage')
    .lean()
  if (!employee)
    throw badRequest('Choose an account that can be assigned jobs.')
  const { jobsPerMonth = 0, extraPaymentPercentage = 0 } = employee
  if (extraPaymentPercentage > 0 && baseCost === undefined)
    throw badRequest(
      'Enter a base job cost for an employee with extra payment configured.',
    )

  const schedule = new EmployeeSchedule({
    employee: employee._id,
    employeeName: employee.publicName || employee.username,
    events: [
      {
        title,
        type,
        maintenanceType,
        customJobDescription: customJobDescription?.trim() || undefined,
        address: body.address.trim(),
        payment:
          baseCost === undefined ? undefined : calculateJobPayment(baseCost, 0),
        ...range,
        notes: body.notes?.trim() || '',
        createdBy,
      },
    ],
  })
  await schedule.validate()
  const event = schedule.events[0].toObject()
  try {
    await EmployeeSchedule.updateOne(
      { employee: employee._id },
      {
        $setOnInsert: { employee: employee._id, events: [] },
        $set: { employeeName: schedule.employeeName },
      },
      { upsert: true, runValidators: true },
    )
  } catch (error) {
    // Simultaneous first bookings may race to create the same unique schedule.
    if (error.code !== 11000) throw error
  }
  const savedEvents = { $ifNull: ['$events', []] }
  let newEvents = { $literal: [event] }
  if (extraPaymentPercentage > 0) {
    const month = scheduledMonth(range.startAt)
    const monthJobs = {
      $filter: {
        input: savedEvents,
        as: 'job',
        cond: {
          $and: [
            { $gte: ['$$job.startAt', month.$gte] },
            { $lt: ['$$job.startAt', month.$lt] },
          ],
        },
      },
    }
    newEvents = {
      $cond: [
        { $gte: [{ $size: monthJobs }, jobsPerMonth] },
        {
          $literal: [
            {
              ...event,
              payment: calculateJobPayment(baseCost, extraPaymentPercentage),
            },
          ],
        },
        newEvents,
      ],
    }
  }
  // Count and append against the same schedule document as the overlap check.
  const updated = await EmployeeSchedule.findOneAndUpdate(
    {
      employee: employee._id,
      events: { $not: { $elemMatch: overlapFilter(range) } },
    },
    [{ $set: { events: { $concatArrays: [savedEvents, newEvents] } } }],
    {
      updatePipeline: true,
      returnDocument: 'after',
      projection: { events: { $elemMatch: { _id: event._id } } },
    },
  ).lean()
  if (!updated) throw bookingConflict()
  return eventDetails(
    updated.events[0],
    employeeDetails(employee),
    new Date(),
    {
      includeReport: true,
    },
  )
}

function findScheduleJob(match, employeeId) {
  const events = { $elemMatch: match }
  return EmployeeSchedule.findOne(
    { events, ...(employeeId && { employee: employeeId }) },
    { employee: 1, employeeName: 1, events },
  ).lean()
}

async function scheduleForEvent(eventId) {
  const schedule = await findScheduleJob({ _id: eventId })
  if (!schedule)
    throw Object.assign(new Error('Event not found.'), { status: 404 })
  return schedule
}

export async function getJobReport(
  id,
  { employeeId, activeOnly = false } = {},
) {
  if (!mongoose.isObjectIdOrHexString(id))
    throw badRequest(employeeId ? 'Invalid task ID.' : 'Invalid event ID.')
  const schedule = await findScheduleJob(
    {
      _id: new mongoose.Types.ObjectId(id),
      ...(activeOnly && activeJobMatch(jobEndCutoff())),
    },
    employeeId,
  )
  const job = schedule?.events[0]
  if (!job) return null
  return {
    report: job.completionReport || null,
    confirmation: job.customerConfirmation || null,
  }
}

async function writeCalendarEvent(schedule, fields, conflictingJob) {
  const [event] = schedule.events
  const eventId = event._id
  // Check the current job and conflicting assignments in the same write.
  const updated = await EmployeeSchedule.findOneAndUpdate(
    {
      employee: schedule.employee,
      events: {
        $elemMatch: {
          _id: eventId,
          endAt: event.endAt,
          status: event.status ?? null,
          version: event.version ?? null,
        },
        ...(conflictingJob && {
          $not: { $elemMatch: { _id: { $ne: eventId }, ...conflictingJob } },
        }),
      },
    },
    { $set: fields },
    {
      arrayFilters: [{ 'job._id': eventId }],
      returnDocument: 'after',
      projection: { events: { $elemMatch: { _id: eventId } } },
    },
  ).lean()
  if (updated) return updated.events[0]
  const [latest] = (await scheduleForEvent(eventId)).events
  if (
    !conflictingJob ||
    +latest.endAt !== +event.endAt ||
    latest.status !== event.status ||
    latest.version !== event.version
  )
    throw Object.assign(
      new Error(
        'This job changed while you were editing it. Refresh the calendar and try again.',
      ),
      { status: 409 },
    )
  return null
}

async function calendarEventDetails(event, schedule) {
  const employee = await User.findById(schedule.employee)
    .select('publicName username')
    .lean()
  return eventDetails(event, employeeDetails(employee, schedule), new Date(), {
    includeReport: true,
  })
}

export async function updateCalendarEventEnd(id, body) {
  if (!mongoose.isObjectIdOrHexString(id)) throw badRequest('Invalid event ID.')
  if (!body || !Object.hasOwn(body, 'endAt') || Object.keys(body).length !== 1)
    throw badRequest('Provide only the job end time.')
  const endAt = parseTime(body.endAt)
  const eventId = new mongoose.Types.ObjectId(id)
  const schedule = await scheduleForEvent(eventId)
  const [event] = schedule.events
  const range = timeRange(event.startAt, endAt)
  const now = new Date()
  const cutoff = jobEndCutoff(now)
  const wasDue = jobIsDue(event, now)
  const reopen =
    endAt > cutoff &&
    (wasDue || (event.status === 'expired' && event.endAt <= cutoff))
  const fields = { 'events.$[job].endAt': endAt }
  if (reopen) {
    if (event.status === 'in_progress')
      await endJobTracking(eventId, schedule.employee, event.version ?? 0)
    Object.assign(fields, {
      'events.$[job].status': 'waiting',
      'events.$[job].version': (event.version ?? 0) + (wasDue ? 2 : 1),
      'events.$[job].statusChangedAt': now,
      'events.$[job].startedAt': null,
    })
  }
  const updated = await writeCalendarEvent(
    schedule,
    fields,
    overlapFilter(range),
  )
  if (!updated) throw bookingConflict()
  return calendarEventDetails(updated, schedule)
}

export async function updateCalendarEventStatus(id, body) {
  if (!mongoose.isObjectIdOrHexString(id)) throw badRequest('Invalid event ID.')
  const status = body?.status
  if (
    typeof status !== 'string' ||
    !Object.hasOwn(TASK_STATUS_LABELS, status) ||
    Object.keys(body).length !== 1
  )
    throw badRequest('Provide a valid job status.')

  const schedule = await scheduleForEvent(new mongoose.Types.ObjectId(id))
  const [event] = schedule.events
  const now = new Date()
  const cutoff = jobEndCutoff(now)
  const inProgress = status === 'in_progress'
  if ((status === 'waiting' || inProgress) && event.endAt <= cutoff)
    throw Object.assign(
      new Error(
        'Extend the job end time to give it a future expiry before setting it to Waiting or In progress.',
      ),
      { status: 409 },
    )

  let updated = event
  if (status !== (event.status ?? 'waiting')) {
    const wasDue = jobIsDue(event, now)
    const recordingExpiry = wasDue && status === 'expired'
    const fields = {
      'events.$[job].status': status,
      'events.$[job].version':
        (event.version ?? 0) + (wasDue && !recordingExpiry ? 2 : 1),
      'events.$[job].statusChangedAt': recordingExpiry
        ? jobExpiresAt(event.endAt)
        : now,
      'events.$[job].finishedAt': status === 'completed' ? now : null,
    }
    if (inProgress) fields['events.$[job].startedAt'] = now
    else if (status === 'waiting') fields['events.$[job].startedAt'] = null
    updated = await writeCalendarEvent(
      schedule,
      fields,
      inProgress ? activeJobMatch(cutoff) : undefined,
    )
    if (!updated)
      throw Object.assign(
        new Error('This employee already has a job in progress.'),
        { status: 409 },
      )
  }

  // A retry can close an old session without stopping any work started since the edit.
  if (!inProgress && updated.version > 0)
    await endJobTracking(updated._id, schedule.employee, {
      $lt: updated.version,
    })
  return calendarEventDetails(updated, schedule)
}

export async function deleteCalendarEvent(id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw badRequest('Invalid event ID.')
  const cutoff = jobEndCutoff()
  const result = await EmployeeSchedule.updateOne(
    {
      events: {
        $elemMatch: {
          _id: id,
          $or: [
            { status: { $ne: 'in_progress' } },
            { endAt: { $lte: cutoff } },
          ],
        },
      },
    },
    { $pull: { events: { _id: id } } },
  )
  if (result.modifiedCount !== 1) {
    const active = await EmployeeSchedule.findOne({
      events: {
        $elemMatch: { _id: id, status: 'in_progress', endAt: { $gt: cutoff } },
      },
    })
      .select('_id')
      .lean()
    if (active)
      throw Object.assign(
        new Error(
          'This job is in progress. The employee must finish, stop, or cancel it before it can be removed.',
        ),
        { status: 409 },
      )
  }
  if (result.modifiedCount === 1) await TaskPhoto.deleteMany({ taskId: id })
  return result.modifiedCount === 1
}

function rejectExpiredJob(task) {
  if (task.status === 'expired' || jobIsDue(task))
    throw Object.assign(new Error('This job has expired.'), { status: 409 })
}

export async function performTaskAction(
  id,
  body,
  employee,
  files = {},
  includeTasks = true,
) {
  if (!mongoose.isObjectIdOrHexString(id)) throw badRequest('Invalid task ID.')
  const taskId = new mongoose.Types.ObjectId(id)
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some(
      (key) => !['action', 'version', 'report'].includes(key),
    ) ||
    !TASK_ACTIONS.includes(body.action) ||
    !Number.isSafeInteger(body.version) ||
    body.version < 0
  )
    throw badRequest('Provide a valid action and the current task version.')

  const { action, version } = body
  const hasFiles = Object.values(files).some((items) => items.length)
  if (action !== 'finish' && (Object.hasOwn(body, 'report') || hasFiles))
    throw badRequest(
      'Completion reports and photos can only be submitted when finishing a job.',
    )
  let completionReport = null
  if (action === 'finish') {
    const schedule = await findScheduleJob({ _id: taskId }, employee._id)
    const task = schedule?.events[0]
    if (!task)
      throw Object.assign(new Error('Task not found.'), { status: 404 })
    rejectExpiredJob(task)
    if (task.status !== 'in_progress' || (task.version || 0) !== version)
      throw Object.assign(
        new Error(
          'This job is no longer the active work session. Refresh your tasks.',
        ),
        { status: 409 },
      )
    const reportType = completionReportType(task)
    if (reportType === 'Fixing')
      completionReport = {
        ...validateFixingReport(body.report),
        type: reportType,
      }
    else if (reportType === 'Installation') {
      if (hasFiles)
        throw badRequest('Installation reports contain text fields only.')
      completionReport = {
        ...validateInstallationReport(body.report),
        type: reportType,
      }
    } else if (reportType === 'Overlook') {
      if (hasFiles)
        throw badRequest('Overlook reports contain text fields only.')
      completionReport = {
        ...validateOverlookReport(body.report),
        type: reportType,
      }
    } else if (reportType === SMALL_HORSEPOWER_SUBTYPE) {
      if (hasFiles)
        throw badRequest('Submit the device count and text fields only.')
      completionReport = {
        ...validateSmallHorsepowerReport(body.report),
        type: reportType,
      }
    } else if (Object.hasOwn(body, 'report') || hasFiles)
      throw badRequest('This task type does not use a completion report.')
  }
  const nextStatus =
    action === 'start'
      ? 'in_progress'
      : action === 'finish'
        ? 'completed'
        : 'waiting'
  let photos = []
  let result
  try {
    if (completionReport) photos = await saveTaskPhotos(files, employee._id, id)

    const now = new Date()
    const cutoff = jobEndCutoff(now)
    const filter = {
      employee: employee._id,
      events: {
        $elemMatch: {
          _id: id,
          status:
            action === 'start' ? { $in: ['waiting', null] } : 'in_progress',
          version: version === 0 ? { $in: [0, null] } : version,
          endAt: { $gt: cutoff },
        },
      },
    }
    // Keep the deadline, single active job, and version checks in the same write.
    if (action === 'start')
      filter.$nor = [{ events: { $elemMatch: activeJobMatch(cutoff) } }]
    const fields = {
      'events.$[task].status': nextStatus,
      'events.$[task].lastAction': action,
      'events.$[task].statusChangedAt': now,
      'events.$[task].finishedAt': action === 'finish' ? now : null,
    }
    if (action === 'start') fields['events.$[task].startedAt'] = now
    else if (action !== 'finish') fields['events.$[task].startedAt'] = null
    if (completionReport) {
      fields['events.$[task].completionReport'] = {
        ...completionReport,
        photos,
        submittedAt: now,
      }
      fields['events.$[task].customerReviewKey'] =
        randomBytes(32).toString('base64url')
      fields['events.$[task].customerConfirmation'] = {
        confirmedAt: null,
        rating: null,
        arrivalRating: null,
        efficiencyRating: null,
        priceFairness: null,
      }
    }
    result = await EmployeeSchedule.updateOne(
      filter,
      {
        $set: fields,
        $inc: { 'events.$[task].version': 1 },
      },
      { arrayFilters: [{ 'task._id': id }], runValidators: true },
    )
  } catch (error) {
    await removeTaskPhotos(photos.map((photo) => photo.photoId))
    throw error
  }

  if (result.matchedCount !== 1) {
    await removeTaskPhotos(photos.map((photo) => photo.photoId))
    const schedule = await findScheduleJob({ _id: taskId }, employee._id)
    const task = schedule?.events[0]
    if (!task)
      throw Object.assign(new Error('Task not found.'), { status: 404 })
    rejectExpiredJob(task)
    throw Object.assign(
      new Error(
        action === 'start'
          ? 'This task is no longer waiting, another job is already in progress, or its status has changed. Refresh your tasks.'
          : 'This job is no longer the active work session. Refresh your tasks.',
      ),
      { status: 409 },
    )
  }
  return includeTasks ? scheduledTasks(employee, { reportId: taskId }) : []
}
