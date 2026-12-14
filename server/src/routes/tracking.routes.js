import { Router } from 'express'
import {
  authenticate,
  loadPermissions,
  permissionDenied,
  requirePermission,
} from '../middleware/auth.middleware.js'
import {
  canSeeAssignedJobs,
  canSeeTracking,
} from '../../../shared/role-permissions.js'
import { hasRole } from '../../../shared/roles.js'
import * as tracking from '../services/tracking.service.js'
import { hasActiveTask } from '../services/calendar.service.js'

const router = Router()
router.use(authenticate, loadPermissions)
async function employee(req, res, next) {
  if (
    !hasRole(req.user, 'Employess') &&
    !canSeeAssignedJobs(req.permissions) &&
    !(await hasActiveTask(req.user))
  )
    return permissionDenied(res)
  next()
}
const supervisor = requirePermission((permissions, user) =>
  canSeeTracking(user, permissions),
)
const changed = (req, sessionsChanged = false) =>
  req.app
    .get('trackingIO')
    ?.to('tracking-supervisors')
    .emit('tracking:changed', { sessionsChanged })
router.get('/current', employee, async (req, res) => {
  res.json({ session: await tracking.currentSession(req.user) })
})
router.post('/start', employee, async (req, res) => {
  const session = await tracking.startSession(req.user, req.body)
  changed(req, true)
  res.status(201).json({ session })
})
router.post('/location', employee, async (req, res) => {
  const session = await tracking.saveLocation(req.user, req.body)
  changed(req)
  res.json({ session })
})
router.post('/stop', employee, async (req, res) => {
  const session = await tracking.stopSession(req.user, req.body)
  changed(req, true)
  res.json({ session })
})
router.get('/live', supervisor, async (_req, res) => {
  res.json({
    employees: await tracking.liveLocations(),
    serverTime: new Date(),
  })
})
router.get('/history/:id', supervisor, async (req, res) => {
  res.json(await tracking.employeeSessions(req.params.id, req.query.before))
})
router.get('/sessions/:id', supervisor, async (req, res) => {
  res.json(await tracking.sessionHistory(req.params.id, req.query.after))
})
export default router
