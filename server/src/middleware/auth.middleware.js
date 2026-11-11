import User, { USER_ROLES } from '../models/user.model.js'
import mongoose from 'mongoose'
import {
  clearSessionCookie,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '../services/token.service.js'

function unauthorized(res) {
  clearSessionCookie(res)
  return res.status(401).json({ message: 'Please sign in to continue.' })
}

export async function sessionUser(req) {
  const token = req.cookies?.[SESSION_COOKIE_NAME]
  if (typeof token !== 'string' || !token) return null
  let payload
  try {
    payload = verifySessionToken(token)
  } catch {
    return null
  }
  if (
    typeof payload !== 'object' ||
    !mongoose.isObjectIdOrHexString(payload.sub) ||
    typeof payload.sv !== 'string'
  ) {
    return null
  }
  const user = await User.findById(payload.sub).select('+sessionVersion')
  if (!user || payload.sv !== user.sessionVersion) return null
  return user
}

export async function identifyOptionalUser(req, _res, next) {
  // Logout must still clear the cookie for expired or unavailable sessions.
  try {
    const user = await sessionUser(req)
    if (user?.roles.length === 1 && USER_ROLES.includes(user.roles[0]))
      req.user = user
  } catch {
    // A database outage must not prevent signing out.
  }
  next()
}

export async function authenticate(req, res, next) {
  res.set('Cache-Control', 'no-store')
  const user = await sessionUser(req)
  if (!user) return unauthorized(res)
  if (user.roles?.length !== 1 || !USER_ROLES.includes(user.roles[0])) {
    return res.status(403).json({
      message: 'Your account must have exactly one role. Contact your Admin.',
    })
  }

  req.user = user
  next()
}

export function requireAdmin(req, res, next) {
  if (req.user?.roles.length !== 1 || req.user.roles[0] !== 'Admin') {
    return res.status(403).json({ message: 'Admin access is required.' })
  }
  next()
}

export function requireRole(role) {
  return function authorizePortal(req, res, next) {
    if (
      req.user?.roles.length !== 1 ||
      !['Admin', role].includes(req.user.roles[0])
    ) {
      return res
        .status(403)
        .json({ message: 'You do not have access to this portal.' })
    }
    next()
  }
}
