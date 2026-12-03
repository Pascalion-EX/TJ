import User from '../models/user.model.js'
import { accountRole } from '../../../shared/roles.js'
import { sessionProfile } from '../services/role-permission.service.js'
import {
  clearSessionCookie,
  setSessionCookie,
} from '../services/token.service.js'

export async function login(req, res) {
  res.set('Cache-Control', 'no-store')
  const body = req.body
  if (
    !body ||
    Array.isArray(body) ||
    typeof body !== 'object' ||
    Object.keys(body).some((key) => !['username', 'password'].includes(key)) ||
    typeof body.username !== 'string' ||
    !body.username.trim() ||
    body.username.trim().length > 100 ||
    typeof body.password !== 'string' ||
    body.password.length < 8 ||
    body.password.length > 128
  ) {
    return res
      .status(400)
      .json({ message: 'Provide a valid username and password.' })
  }

  const user = await User.findOne({ username: body.username.trim() }).select(
    '+password +sessionVersion',
  )
  if (!user || !(await user.verifyPassword(body.password))) {
    return res
      .status(401)
      .json({ message: 'The username or password is incorrect.' })
  }
  if (!accountRole(user)) {
    return res.status(403).json({
      message:
        'Your account must have exactly one role. Contact your Director.',
    })
  }
  const profile = await sessionProfile(user)
  setSessionCookie(res, user)
  req.user = user
  res.json({ user: profile })
}

export function logout(_req, res) {
  res.set('Cache-Control', 'no-store')
  clearSessionCookie(res)
  res.status(204).end()
}

export async function getSession(req, res) {
  res.json({ user: await sessionProfile(req.user) })
}
