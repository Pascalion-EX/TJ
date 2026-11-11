import {
  createCalendarEvent,
  deleteCalendarEvent,
  getAvailability,
  listCalendarEvents,
  listEmployeeTasks,
  validateRange,
} from '../services/calendar.service.js'

export async function getEvents(req, res) {
  const range = validateRange(req.query.from, req.query.to)
  res.json({ events: await listCalendarEvents(range) })
}

export async function getAssignedTasks(req, res) {
  res.json({ tasks: await listEmployeeTasks(req.user) })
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
