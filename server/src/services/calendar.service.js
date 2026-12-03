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
} from '../../../shared/tasks.js'
import { validateFixingReport } from './fixing-report.service.js'
import { validateInstallationReport } from './installation-report.service.js'
import { validateOverlookReport } from './overlook-report.service.js'
import { validateSmallHorsepowerReport } from './small-horsepower-report.service.js'
import { saveTaskPhotos, removeTaskPhotos } from './task-photo.service.js'
import TaskPhoto from '../models/task-photo.model.js'
import { assignableRoleFilter } from './role-permission.service.js'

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

export function validateRange(start, end) {
  const startAt = parseTime(start)
  const endAt = parseTime(end)
  if (startAt >= endAt)
    throw badRequest('The end time must be after the start time.')
  return { startAt, endAt }
}

export function overlapFilter({ startAt, endAt }) {
  // Endpoints may touch: a 10:00–11:00 job can follow a 09:00–10:00 job.
  return { startAt: { $lt: endAt }, endAt: { $gt: startAt } }
}

function overlaps(event, range) {
  return event.startAt < range.endAt && event.endAt > range.startAt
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

function eventDetails(event, employee, includeJobPayment = true) {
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
    ...(includeJobPayment && event.payment && { payment: event.payment }),
    status: event.status || 'waiting',
    version: event.version || 0,
    startedAt: event.startedAt || null,
    finishedAt: event.finishedAt || null,
    completionReport: event.completionReport || null,
    customerConfirmation: event.customerConfirmation || null,
    statusChangedAt: event.statusChangedAt || null,
    lastAction: event.lastAction || '',
    startAt: event.startAt,
    endAt: event.endAt,
    notes: event.notes,
    createdAt: event.createdAt,
    employee,
  }
}

export async function listCalendarEvents(range) {
  const schedules = await EmployeeSchedule.find({
    events: { $elemMatch: overlapFilter(range) },
  })
    .select('employee employeeName events')
    .lean()
  const users = await User.find({
    _id: { $in: schedules.map((schedule) => schedule.employee) },
  })
    .select('publicName username')
    .lean()
  const usersById = new Map(users.map((user) => [user._id.toString(), user]))
  return schedules
    .flatMap((schedule) => {
      const employee = employeeDetails(
        usersById.get(schedule.employee.toString()),
        schedule,
      )
      return schedule.events
        .filter((event) => overlaps(event, range))
        .map((event) => eventDetails(event, employee))
    })
    .sort(
      (first, second) =>
        first.startAt - second.startAt ||
        first.title.localeCompare(second.title),
    )
}

async function scheduledTasks(employee, activeOnly = false) {
  // Always scope assignments to the authenticated account, never a client ID.
  const schedule = await EmployeeSchedule.findOne({ employee: employee._id })
    .select('events')
    .lean()
  const events = (schedule?.events || []).filter(
    (event) => !activeOnly || event.status === 'in_progress',
  )
  if (!events.length) return []
  const authorIds = [
    ...new Set(
      events.map((event) => event.createdBy?.toString()).filter(Boolean),
    ),
  ]
  const authors = await User.find({ _id: { $in: authorIds } })
    .select('publicName username')
    .lean()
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
        ...eventDetails(event, employeeDetails(employee), false),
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
          status: 'in_progress',
          ...(taskId !== undefined && { _id: taskId }),
        },
      },
    }),
  )
}

export function listActiveTasks(employee) {
  return scheduledTasks(employee, true)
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
  const overlap = { events: { $elemMatch: overlapFilter(range) } }
  const month = includeJobPayment ? scheduledMonth(range.startAt) : null
  const schedules = await EmployeeSchedule.find({
    employee: { $in: employees.map((employee) => employee._id) },
    ...(month
      ? { $or: [overlap, { events: { $elemMatch: { startAt: month } } }] }
      : overlap),
  })
    .select('employee events')
    .lean()
  const schedulesById = new Map(
    schedules.map((schedule) => [schedule.employee.toString(), schedule]),
  )
  const available = []
  const busy = []
  for (const employee of employees) {
    const details = includeJobs
      ? employeeDetails(employee)
      : {
          _id: employee._id,
          publicName: employee.publicName || employee.username,
        }
    const scheduled = schedulesById.get(employee._id.toString())?.events || []
    const events = scheduled
      .filter((event) => overlaps(event, range))
      .sort((first, second) => first.startAt - second.startAt)
    if (events.length)
      busy.push({
        employee: details,
        events: includeJobs
          ? events.map((event) => eventDetails(event, details))
          : [],
      })
    else {
      if (month) {
        details.jobsPerMonth = employee.jobsPerMonth ?? 0
        details.extraPaymentPercentage = employee.extraPaymentPercentage ?? 0
        details.monthlyJobCount = scheduled.filter(
          (event) => event.startAt >= month.$gte && event.startAt < month.$lt,
        ).length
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
  if (!updated)
    throw Object.assign(
      new Error(
        'This employee already has a job during that time. Choose an available employee or change the time.',
      ),
      { status: 409 },
    )
  return eventDetails(updated.events[0], employeeDetails(employee))
}

export async function deleteCalendarEvent(id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw badRequest('Invalid event ID.')
  const result = await EmployeeSchedule.updateOne(
    { events: { $elemMatch: { _id: id, status: { $ne: 'in_progress' } } } },
    { $pull: { events: { _id: id } } },
  )
  if (result.modifiedCount !== 1) {
    const active = await EmployeeSchedule.findOne({
      events: { $elemMatch: { _id: id, status: 'in_progress' } },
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

export async function performTaskAction(
  id,
  body,
  employee,
  files = {},
  includeTasks = true,
) {
  if (!mongoose.isObjectIdOrHexString(id)) throw badRequest('Invalid task ID.')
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
    const schedule = await EmployeeSchedule.findOne({ employee: employee._id })
      .select('events')
      .lean()
    const task = schedule?.events.find((event) => event._id.equals(id))
    if (!task)
      throw Object.assign(new Error('Task not found.'), { status: 404 })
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
  const now = new Date()
  const nextStatus =
    action === 'start'
      ? 'in_progress'
      : action === 'finish'
        ? 'completed'
        : 'waiting'
  const filter = {
    employee: employee._id,
    events: {
      $elemMatch: {
        _id: id,
        status: action === 'start' ? { $in: ['waiting', null] } : 'in_progress',
        version: version === 0 ? { $in: [0, null] } : version,
      },
    },
  }
  // The check and update occur in one document, so simultaneous starts cannot
  // give an employee two active jobs. Versions also reject actions from old runs.
  if (action === 'start')
    filter.$nor = [{ events: { $elemMatch: { status: 'in_progress' } } }]
  const fields = {
    'events.$[task].status': nextStatus,
    'events.$[task].lastAction': action,
    'events.$[task].statusChangedAt': now,
    'events.$[task].finishedAt': action === 'finish' ? now : null,
  }
  if (action === 'start') fields['events.$[task].startedAt'] = now
  else if (action !== 'finish') fields['events.$[task].startedAt'] = null
  let photos = []
  let result
  try {
    if (completionReport) {
      photos = await saveTaskPhotos(files, employee._id, id)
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
    const schedule = await EmployeeSchedule.findOne({ employee: employee._id })
      .select('events._id')
      .lean()
    if (!schedule?.events.some((event) => event._id.equals(id)))
      throw Object.assign(new Error('Task not found.'), { status: 404 })
    throw Object.assign(
      new Error(
        action === 'start'
          ? 'This task is no longer waiting, another job is already in progress, or its status has changed. Refresh your tasks.'
          : 'This job is no longer the active work session. Refresh your tasks.',
      ),
      { status: 409 },
    )
  }
  return includeTasks ? listEmployeeTasks(employee) : []
}
