import {
  createCalendarEvent,
  deleteCalendarEvent,
  getAvailability,
  getJobReport,
  hasActiveTask,
  listActiveTasks,
  listCalendarEvents,
  listEmployeeTasks,
  performTaskAction,
  updateCalendarEventEnd,
  updateCalendarEventStatus,
  validateRange,
} from '../services/calendar.service.js'
import {
  canSeeAssignedJobs,
  canSeeTeamJobs,
  canStartJobs,
} from '../../../shared/role-permissions.js'
import { permissionDenied } from '../middleware/auth.middleware.js'
import { hasRole } from '../../../shared/roles.js'
import { endJobTracking } from '../services/tracking.service.js'
import { prepareCustomerLink } from '../services/customer-review.service.js'

export async function getCustomerLink(req, res) {
  res.json(await prepareCustomerLink(req.params.id, req.user))
}

export async function getEvents(req, res) {
  const range = validateRange(req.query.from, req.query.to)
  res.json({ events: await listCalendarEvents(range) })
}

export async function getAssignedTasks(req, res) {
  res.json({ tasks: await listEmployeeTasks(req.user) })
}

export async function getActiveTasks(req, res) {
  res.json({ tasks: await listActiveTasks(req.user) })
}

export async function getEventReport(req, res) {
  const report = await getJobReport(req.params.id)
  if (!report) return res.status(404).json({ message: 'Event not found.' })
  res.json(report)
}

export async function getAssignedTaskReport(req, res) {
  const activeOnly = !canSeeAssignedJobs(req.permissions)
  const report = await getJobReport(req.params.id, {
    employeeId: req.user._id,
    activeOnly,
  })
  if (!report) {
    if (activeOnly) return permissionDenied(res)
    return res.status(404).json({ message: 'Task not found.' })
  }
  res.json(report)
}

function notifyTracking(app) {
  app.get('trackingIO')?.to('tracking-supervisors').emit('tracking:changed')
}

export async function updateAssignedTask(req, res) {
  if (req.body?.action === 'start' && !canStartJobs(req.permissions))
    return permissionDenied(res)
  const seeAssignedJobs = canSeeAssignedJobs(req.permissions)
  if (!seeAssignedJobs && !(await hasActiveTask(req.user, req.params.id)))
    return permissionDenied(res)
  const tasks = await performTaskAction(
    req.params.id,
    req.body,
    req.user,
    req.files,
    seeAssignedJobs,
  )
  if (req.body.action !== 'start') {
    await endJobTracking(req.params.id, req.user._id, req.body.version)
    notifyTracking(req.app)
  }
  res.locals.activityAction = {
    start: 'task.started',
    finish: 'task.finished',
    stop: 'task.stopped',
    cancel: 'task.cancelled',
  }[req.body.action]
  res.locals.activitySubject = {
    id: req.params.id,
    name: tasks.find((task) => task._id.toString() === req.params.id)?.title,
  }
  res.json({ tasks, assignedJobsVisible: seeAssignedJobs })
}

export async function getEmployeeAvailability(req, res) {
  const range = validateRange(req.query.startAt, req.query.endAt)
  const includeJobs = canSeeTeamJobs(req.permissions)
  const includeJobPayment =
    req.query.jobPayment === 'true' &&
    includeJobs &&
    hasRole(req.user, 'Moderator')
  res.json(await getAvailability(range, includeJobs, includeJobPayment))
}

export async function createEvent(req, res) {
  const event = await createCalendarEvent(req.body, req.user._id)
  res.locals.activitySubject = { id: event._id.toString(), name: event.title }
  res.status(201).json({ event })
}

export async function updateEventEnd(req, res) {
  const event = await updateCalendarEventEnd(req.params.id, req.body)
  res.locals.activitySubject = { id: event._id.toString(), name: event.title }
  notifyTracking(req.app)
  res.json({ event })
}

export async function updateEventStatus(req, res) {
  const event = await updateCalendarEventStatus(req.params.id, req.body)
  res.locals.activitySubject = { id: event._id.toString(), name: event.title }
  notifyTracking(req.app)
  res.json({ event })
}

export async function deleteEvent(req, res) {
  if (!(await deleteCalendarEvent(req.params.id)))
    return res.status(404).json({ message: 'Event not found.' })
  if (await endJobTracking(req.params.id)) notifyTracking(req.app)
  res.status(204).end()
}
