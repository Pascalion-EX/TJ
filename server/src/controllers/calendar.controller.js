import {
  createCalendarEvent,
  deleteCalendarEvent,
  getAvailability,
  listCalendarEvents,
  listEmployeeTasks,
  performTaskAction,
  validateRange,
} from '../services/calendar.service.js'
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

export async function updateAssignedTask(req, res) {
  const tasks = await performTaskAction(
    req.params.id,
    req.body,
    req.user,
    req.files,
  )
  if (req.body.action !== 'start') {
    await endJobTracking(req.user._id, req.params.id)
    req.app
      .get('trackingIO')
      ?.to('tracking-supervisors')
      .emit('tracking:changed')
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
  res.json({ tasks })
}

export async function getEmployeeAvailability(req, res) {
  const range = validateRange(req.query.startAt, req.query.endAt)
  res.json(await getAvailability(range))
}

export async function createEvent(req, res) {
  const event = await createCalendarEvent(req.body, req.user._id)
  res.locals.activitySubject = { id: event._id.toString(), name: event.title }
  res.status(201).json({ event })
}

export async function deleteEvent(req, res) {
  if (!(await deleteCalendarEvent(req.params.id)))
    return res.status(404).json({ message: 'Event not found.' })
  res.status(204).end()
}
