import mongoose from 'mongoose'
import { USER_ROLES } from '../../../shared/roles.js'
import {
  JOB_VISIBILITY,
  MANAGED_ROLES,
} from '../../../shared/role-permissions.js'

const rolePermissionSchema = new mongoose.Schema(
  {
    _id: { type: String, enum: MANAGED_ROLES, required: true },
    jobs: { type: String, enum: Object.values(JOB_VISIBILITY), required: true },
    startJobs: { type: Boolean, required: true },
    seeStatistics: { type: Boolean, required: true },
    seeAvailability: { type: Boolean, required: true },
    visibleRoles: {
      type: [{ type: String, enum: USER_ROLES }],
      required: true,
    },
  },
  { bufferCommands: false, versionKey: false },
)

export default mongoose.model('RolePermission', rolePermissionSchema)
