import { Router } from 'express'
import { getSession, login, logout } from '../controllers/auth.controller.js'
import { authenticate } from '../middleware/auth.middleware.js'

const router = Router()
router.post('/login', login)
router.post('/logout', logout)
router.get('/me', authenticate, getSession)

export default router
