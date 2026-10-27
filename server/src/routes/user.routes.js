import { Router } from 'express'
import { authenticate, requireAdmin } from '../middleware/auth.middleware.js'
import { deleteUser, updateUser } from '../controllers/user.controller.js'

const router = Router()

router.patch('/:id', authenticate, requireAdmin, updateUser)
router.delete('/:id', authenticate, requireAdmin, deleteUser)

export default router
