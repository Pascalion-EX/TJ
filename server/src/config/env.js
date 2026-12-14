import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'

dotenv.config({
  path: fileURLToPath(new URL('../../.env', import.meta.url)),
  quiet: true,
})

const port = Number(process.env.PORT || 5000)
const nodeEnv = process.env.NODE_ENV || 'development'
const jwtSecret = process.env.JWT_SECRET || ''
const jwtTtlSeconds = Number(process.env.JWT_TTL_SECONDS || 604800)
const cookieSameSite = (process.env.COOKIE_SAME_SITE || 'lax').toLowerCase()
const cookieSecure =
  process.env.COOKIE_SECURE === undefined
    ? nodeEnv === 'production'
    : process.env.COOKIE_SECURE === 'true'

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.')
}

if (Buffer.byteLength(jwtSecret) < 32) {
  throw new Error(
    'Set JWT_SECRET in server/.env to a random secret of at least 32 bytes.',
  )
}
if (!Number.isSafeInteger(jwtTtlSeconds) || jwtTtlSeconds < 60) {
  throw new Error('JWT_TTL_SECONDS must be an integer of at least 60 seconds.')
}
if (!['lax', 'strict', 'none'].includes(cookieSameSite)) {
  throw new Error('COOKIE_SAME_SITE must be lax, strict, or none.')
}
if (
  process.env.COOKIE_SECURE !== undefined &&
  !['true', 'false'].includes(process.env.COOKIE_SECURE)
) {
  throw new Error('COOKIE_SECURE must be true or false.')
}
if ((nodeEnv === 'production' || cookieSameSite === 'none') && !cookieSecure) {
  throw new Error(
    'Secure cookies are required in production and with COOKIE_SAME_SITE=none.',
  )
}

export const env = {
  nodeEnv,
  port,
  clientOrigins: [
    process.env.CLIENT_ORIGIN?.trim() || 'http://localhost:5173',
    ...(process.env.CLIENT_ORIGINS || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  ],
  mongodbUri: process.env.MONGODB_URI || '',
  jwtSecret,
  jwtTtlSeconds,
  cookieSameSite,
  cookieSecure,
  redisUrl: process.env.REDIS_URL || '',
  mapsDirectory: process.env.MAPS_DIRECTORY || '',
}
