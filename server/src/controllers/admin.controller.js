import User from '../models/user.model.js'
import { saveUser, validateUserInput } from '../services/user.service.js'
import {
  listRolePermissions,
  saveRolePermissions,
} from '../services/role-permission.service.js'

export async function createUserByAdmin(req, res) {
  const user = await saveUser(new User(validateUserInput(req.body, true)))
  res.locals.activitySubject = {
    id: user.id,
    name: user.publicName || user.username,
  }
  res.status(201).json({ user })
}

export function getAdminProfile(req, res) {
  res.json({ user: req.user })
}

export async function listUsers(_req, res) {
  const users = await User.find().sort({ createdAt: -1, _id: -1 })
  res.json({ users })
}

export async function getRolePolicies(_req, res) {
  res.json({ policies: await listRolePermissions() })
}

export async function updateRolePolicy(req, res) {
  res.json({
    permissions: await saveRolePermissions(req.params.role, req.body),
  })
}
