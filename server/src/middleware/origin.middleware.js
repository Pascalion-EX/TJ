import { env } from '../config/env.js'

export function isTrustedOrigin(origin) {
  return env.clientOrigins.includes(origin)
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
