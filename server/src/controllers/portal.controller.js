import User from '../models/user.model.js'
import { normalizeRole, storedRoleValues } from '../../../shared/roles.js'
import { sessionProfile } from '../services/role-permission.service.js'

export async function getPortalProfile(req, res) {
  res.json({ user: await sessionProfile(req.user, req.permissions) })
}

export async function getDirectory(req, res) {
  const users = await User.find({
    _id: { $ne: req.user._id },
    roles: { $in: storedRoleValues(req.permissions.visibleRoles), $size: 1 },
  })
    .select('publicName username roles')
    .sort({ publicName: 1, _id: 1 })
    .lean()
  res.json({
    users: users.map(({ _id, publicName, username, roles }) => ({
      _id,
      publicName: publicName || username,
      role: normalizeRole(roles[0]),
    })),
  })
}
