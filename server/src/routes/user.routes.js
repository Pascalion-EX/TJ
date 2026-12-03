import { Router } from 'express'
import { authenticate, requireDirector } from '../middleware/auth.middleware.js'
import { deleteUser, updateUser } from '../controllers/user.controller.js'

const router = Router()

router.patch('/:id', authenticate, requireDirector, updateUser)
router.delete('/:id', authenticate, requireDirector, deleteUser)

export default router
