import { Router } from 'express'
import {
  authenticate,
  loadPermissions,
  requireDirector,
  requirePermission,
  requireRole,
} from '../middleware/auth.middleware.js'
import {
  getDirectory,
  getPortalProfile,
} from '../controllers/portal.controller.js'
import { getStatistics } from '../controllers/statistics.controller.js'
import { parseTaskAction } from '../middleware/task-upload.middleware.js'
import {
  canSeeAssignedJobs,
  canSeeTeamJobs,
  canSeeUsers,
} from '../../../shared/role-permissions.js'
import {
  createEvent,
  deleteEvent,
  getEmployeeAvailability,
  getActiveTasks,
  getEvents,
  getEventReport,
  getAssignedTasks,
  getAssignedTaskReport,
  updateAssignedTask,
  getCustomerLink,
  updateEventEnd,
  updateEventStatus,
} from '../controllers/calendar.controller.js'

const seeTeamJobs = requirePermission(canSeeTeamJobs)
const seeAssignedJobs = requirePermission(canSeeAssignedJobs)
const seeAvailability = requirePermission(
  (permissions) => permissions.seeAvailability,
)

export const portalRoutes = Router()
portalRoutes.use(authenticate, loadPermissions)
portalRoutes.get('/me', getPortalProfile)
portalRoutes.get('/users', requirePermission(canSeeUsers), getDirectory)
portalRoutes.get(
  '/statistics',
  requirePermission((permissions) => permissions.seeStatistics),
  getStatistics,
)

export const modRoutes = Router()
modRoutes.use(authenticate, loadPermissions)
modRoutes.get('/me', seeTeamJobs, getPortalProfile)
modRoutes.get('/events', seeTeamJobs, getEvents)
modRoutes.get('/events/:id/report', seeTeamJobs, getEventReport)
modRoutes.post(
  '/events',
  requireRole('Moderator'),
  seeTeamJobs,
  seeAvailability,
  createEvent,
)
modRoutes.patch(
  '/events/:id',
  requireRole('Moderator'),
  seeTeamJobs,
  updateEventEnd,
)
modRoutes.patch('/events/:id/status', requireDirector, updateEventStatus)
modRoutes.delete(
  '/events/:id',
  requireRole('Moderator', 'upperEmployee'),
  seeTeamJobs,
  deleteEvent,
)
modRoutes.get('/availability', seeAvailability, getEmployeeAvailability)

export const employeeRoutes = Router()
employeeRoutes.use(authenticate, loadPermissions)
employeeRoutes.get('/me', seeAssignedJobs, getPortalProfile)
employeeRoutes.get('/tasks', seeAssignedJobs, getAssignedTasks)
employeeRoutes.get('/tasks/active', getActiveTasks)
employeeRoutes.get('/tasks/:id/report', getAssignedTaskReport)
employeeRoutes.post('/tasks/:id/action', parseTaskAction, updateAssignedTask)
employeeRoutes.post(
  '/tasks/:id/customer-link',
  seeAssignedJobs,
  getCustomerLink,
)
