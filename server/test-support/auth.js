import jwt from 'jsonwebtoken'

export const TEST_JWT_SECRET =
  'test-only-jwt-signing-secret-with-more-than-32-bytes'

export function configureTestAuth() {
  process.env.NODE_ENV = 'test'
  process.env.JWT_SECRET = TEST_JWT_SECRET
  process.env.JWT_TTL_SECONDS = '604800'
  process.env.COOKIE_SECURE = 'false'
  process.env.COOKIE_SAME_SITE = 'lax'
  process.env.CLIENT_ORIGIN = 'http://localhost:5173'
}

export function sessionCookie(
  user,
  { secret = TEST_JWT_SECRET, algorithm = 'HS256', ...options } = {},
) {
  const token = jwt.sign({ sv: user.sessionVersion || '0' }, secret, {
    algorithm,
    issuer: 'tj-api',
    audience: 'tj-web',
    subject: user._id.toString(),
    expiresIn: 604800,
    ...options,
  })
  return `tj_session=${token}`
}
