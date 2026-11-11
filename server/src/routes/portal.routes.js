import { Router } from 'express'
import { authenticate, requireRole } from '../middleware/auth.middleware.js'
import { getPortalProfile } from '../controllers/portal.controller.js'
import {
  createEvent,
  deleteEvent,
  getEmployeeAvailability,
  getEvents,
  getAssignedTasks,
  updateAssignedTask,
} from '../controllers/calendar.controller.js'

export const portalRoutes = Router()
portalRoutes.get('/me', authenticate, getPortalProfile)

export const modRoutes = Router()
modRoutes.use(authenticate, requireRole('Moderator'))
modRoutes.get('/me', getPortalProfile)
modRoutes.get('/events', getEvents)
modRoutes.post('/events', createEvent)
modRoutes.delete('/events/:id', deleteEvent)
modRoutes.get('/availability', getEmployeeAvailability)

export const employeeRoutes = Router()
employeeRoutes.use(authenticate, requireRole('Employess'))
employeeRoutes.get('/me', getPortalProfile)
employeeRoutes.get('/tasks', getAssignedTasks)
employeeRoutes.post('/tasks/:id/action', updateAssignedTask)
