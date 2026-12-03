import { Router } from 'express'
import {
  createUserByAdmin,
  getAdminProfile,
  getRolePolicies,
  listUsers,
  updateRolePolicy,
} from '../controllers/admin.controller.js'
import { deleteUser, updateUser } from '../controllers/user.controller.js'
import { authenticate, requireDirector } from '../middleware/auth.middleware.js'
import {
  getStatistics,
  clearStatistics,
} from '../controllers/statistics.controller.js'

const router = Router()

router.use(authenticate, requireDirector)
router.get('/me', getAdminProfile)
router.get('/role-permissions', getRolePolicies)
router.put('/role-permissions/:role', updateRolePolicy)
router.get('/statistics', getStatistics)
router.delete('/statistics', clearStatistics)
router.get('/users', listUsers)
router.post('/users', createUserByAdmin)
router.patch('/users/:id', updateUser)
router.delete('/users/:id', deleteUser)

export default router
