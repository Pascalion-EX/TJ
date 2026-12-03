import User from '../models/user.model.js'
import mongoose from 'mongoose'
import { accountRole, hasRole } from '../../../shared/roles.js'
import { getRolePermissions } from '../services/role-permission.service.js'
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
    if (accountRole(user)) req.user = user
  } catch {
    // A database outage must not prevent signing out.
  }
  next()
}

export async function authenticate(req, res, next) {
  res.set('Cache-Control', 'no-store')
  const user = await sessionUser(req)
  if (!user) return unauthorized(res)
  if (!accountRole(user)) {
    return res.status(403).json({
      message:
        'Your account must have exactly one role. Contact your Director.',
    })
  }

  req.user = user
  next()
}

export function requireDirector(req, res, next) {
  if (!hasRole(req.user)) {
    return res.status(403).json({ message: 'Director access is required.' })
  }
  next()
}

export function requireRole(...roles) {
  return function authorizePortal(req, res, next) {
    if (!hasRole(req.user, ...roles)) {
      return res
        .status(403)
        .json({ message: 'You do not have access to this portal.' })
    }
    next()
  }
}

export async function loadPermissions(req, _res, next) {
  req.permissions = await getRolePermissions(accountRole(req.user))
  next()
}

export function permissionDenied(res) {
  return res
    .status(403)
    .json({ message: 'Your role does not have this permission.' })
}

export function requirePermission(check) {
  return (req, res, next) => {
    if (!check(req.permissions, req.user)) return permissionDenied(res)
    next()
  }
}
