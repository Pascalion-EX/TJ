import { Router } from 'express'
import { authenticate, loadPermissions } from '../middleware/auth.middleware.js'
import { getTaskPhoto } from '../services/task-photo.service.js'

const router = Router()
router.use(authenticate, loadPermissions)
router.get('/:id', async (req, res) => {
  const data = await getTaskPhoto(req.params.id, req.user, req.permissions)
  if (!data) return res.status(404).json({ message: 'Photo not found.' })
  res.set('Cache-Control', 'private, no-store')
  res.set('Content-Disposition', `inline; filename="${req.params.id}.webp"`)
  res.type('image/webp').send(data)
})
export default router
