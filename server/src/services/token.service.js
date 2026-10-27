import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'

export const SESSION_COOKIE_NAME = 'tj_session'
const issuer = 'tj-api'
const audience = 'tj-web'

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/',
  }
}

export function setSessionCookie(res, user) {
  const token = jwt.sign({ sv: user.sessionVersion || '0' }, env.jwtSecret, {
    algorithm: 'HS256',
    issuer,
    audience,
    subject: user.id,
    expiresIn: env.jwtTtlSeconds,
  })
  res.cookie(SESSION_COOKIE_NAME, token, {
    ...cookieOptions(),
    maxAge: env.jwtTtlSeconds * 1000,
  })
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, cookieOptions())
}

export function verifySessionToken(token) {
  return jwt.verify(token, env.jwtSecret, {
    algorithms: ['HS256'],
    issuer,
    audience,
    maxAge: env.jwtTtlSeconds,
  })
}
