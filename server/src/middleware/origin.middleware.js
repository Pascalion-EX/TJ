
import { env } from '../config/env.js'

const trustedOrigins = new Set([
  env.clientOrigin,
  ...(process.env.CLIENT_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
])

export function isTrustedOrigin(origin) {
  if (!origin) return false
  return trustedOrigins.has(origin)
}

export function requireTrustedOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next()
  }

  const origin = req.get('Origin')

  if (
    (origin && !isTrustedOrigin(origin)) ||
    (!origin && req.get('Sec-Fetch-Site') === 'cross-site')
  ) {
    return res.status(403).json({
      message: 'Request origin is not allowed.',
    })
  }

  next()
}
