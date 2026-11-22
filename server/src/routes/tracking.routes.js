import { Router } from 'express'
import { authenticate, requireRole } from '../middleware/auth.middleware.js'
import * as tracking from '../services/tracking.service.js'

const router = Router()
router.use(authenticate)
const employee = requireRole('Employess')
const supervisor = requireRole('Moderator', 'upperEmployee')
const changed = (req) =>
  req.app.get('trackingIO')?.to('tracking-supervisors').emit('tracking:changed')
router.get('/current', employee, async (req, res) => {
  res.json({ session: await tracking.currentSession(req.user) })
})
router.post('/start', employee, async (req, res) => {
  const session = await tracking.startSession(req.user, req.body)
  changed(req)
  res.status(201).json({ session })
})
router.post('/location', employee, async (req, res) => {
  const session = await tracking.saveLocation(req.user, req.body)
  changed(req)
  res.json({ session })
})
router.post('/stop', employee, async (req, res) => {
  const session = await tracking.stopSession(req.user, req.body)
  changed(req)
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
