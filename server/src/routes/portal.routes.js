import { Router } from 'express'
import { authenticate, requireRole } from '../middleware/auth.middleware.js'
import { getPortalProfile } from '../controllers/portal.controller.js'
import { parseTaskAction } from '../middleware/task-upload.middleware.js'
import {
  createEvent,
  deleteEvent,
  getEmployeeAvailability,
  getEvents,
  getAssignedTasks,
  updateAssignedTask,
  getCustomerLink,
} from '../controllers/calendar.controller.js'

export const portalRoutes = Router()
portalRoutes.get('/me', authenticate, getPortalProfile)

export const modRoutes = Router()
modRoutes.use(authenticate, requireRole('Moderator', 'upperEmployee'))
modRoutes.get('/me', getPortalProfile)
modRoutes.get('/events', getEvents)
modRoutes.post('/events', requireRole('Moderator'), createEvent)
modRoutes.delete('/events/:id', deleteEvent)
modRoutes.get('/availability', getEmployeeAvailability)

export const employeeRoutes = Router()
employeeRoutes.use(authenticate, requireRole('Employess'))
employeeRoutes.get('/me', getPortalProfile)
employeeRoutes.get('/tasks', getAssignedTasks)
employeeRoutes.post('/tasks/:id/action', parseTaskAction, updateAssignedTask)
employeeRoutes.post('/tasks/:id/customer-link', getCustomerLink)
