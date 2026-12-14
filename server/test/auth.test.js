import assert from 'node:assert/strict'
import { scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { before, beforeEach, test } from 'node:test'
import mongoose from 'mongoose'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import User from '../src/models/user.model.js'
import { normalizeRole, USER_ROLES } from '../../shared/roles.js'
import {
  configureTestAuth,
  sessionCookie,
  TEST_JWT_SECRET,
} from '../test-support/auth.js'

configureTestAuth()

const tunnelOrigin = 'https://tj-dev.trycloudflare.com'
process.env.CLIENT_ORIGINS = tunnelOrigin
const password = 'auth-test-password'
let app, passwordHash, records, admin, employee

before(async () => {
  app = (await import('../src/app.js')).default
  const salt = 'auth-test-salt'
  const key = await promisify(scrypt)(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
  passwordHash = `scrypt$${salt}$${key.toString('base64url')}`
})

beforeEach((t) => {
  admin = {
    _id: new mongoose.Types.ObjectId(),
    username: 'admin',
    publicName: 'Admin',
    password: passwordHash,
    sessionVersion: '0',
    roles: ['Admin'],
  }
  employee = {
    _id: new mongoose.Types.ObjectId(),
    username: 'employee',
    publicName: 'Employee',
    password: passwordHash,
    sessionVersion: '0',
    roles: ['Employess'],
  }
  records = [admin, employee]
  t.mock.method(User.collection, 'findOne', async (filter) => {
    const user = records.find((user) =>
      filter.username
        ? user.username === filter.username
        : user._id.equals(filter._id),
    )
    return user ? { ...user, roles: [...user.roles] } : null
  })
  t.mock.method(User.collection, 'updateOne', async (filter, update) => {
    const user = records.find((user) => user._id.equals(filter._id))
    if (!user) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 }
    Object.assign(user, update.$set)
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
  })
})

test('login issues an expiring HttpOnly JWT cookie and returns no secret fields', async () => {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password })
    .expect(200)
  const cookie = response.headers['set-cookie'][0]
  assert.match(cookie, /^tj_session=/)
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /SameSite=Lax/)
  assert.match(cookie, /Max-Age=604800/)
  assert.match(cookie, /Path=\//)
  assert.match(cookie, /Expires=/)
  const token = cookie.split(';')[0].slice('tj_session='.length)
  const claims = jwt.verify(token, TEST_JWT_SECRET, {
    algorithms: ['HS256'],
    issuer: 'tj-api',
    audience: 'tj-web',
  })
  assert.equal(claims.sub, admin._id.toString())
  assert.equal(claims.exp - claims.iat, 604800)
  assert.equal(claims.password, undefined)
  assert.equal(claims.roles, undefined)
  assert.equal(response.body.token, undefined)
  assert.equal(response.body.user.password, undefined)
  assert.equal(response.body.user.sessionVersion, undefined)
  assert.equal(response.headers['cache-control'], 'no-store')
})

test('a cookie restores the session on repeated requests, and logout clears it', async () => {
  const agent = request.agent(app)
  await agent
    .post('/api/auth/login')
    .send({ username: 'employee', password })
    .expect(200)
  for (let index = 0; index < 2; index++) {
    const response = await agent.get('/api/auth/me').expect(200)
    assert.deepEqual(response.body.user.roles, ['Employess'])
    assert.equal(response.body.user.sessionVersion, undefined)
  }
  const response = await agent.post('/api/auth/logout').expect(204)
  assert.match(response.headers['set-cookie'][0], /tj_session=;/)
  await agent.get('/api/auth/me').expect(401)
  await agent.post('/api/auth/logout').expect(204)
})

test('every supported role can log in and restore its own session', async () => {
  for (const role of ['Admin', ...USER_ROLES]) {
    employee.roles = [role]
    const agent = request.agent(app)
    await agent
      .post('/api/auth/login')
      .send({ username: 'employee', password })
      .expect(200)
    const response = await agent.get('/api/auth/me').expect(200)
    assert.deepEqual(response.body.user.roles, [normalizeRole(role)])
  }
})

test('invalid credentials and invalid login bodies do not issue a session', async () => {
  for (const body of [
    { username: 'admin', password: 'wrong-password' },
    { username: 'missing', password },
  ]) {
    const response = await request(app)
      .post('/api/auth/login')
      .send(body)
      .expect(401)
    assert.equal(response.headers['set-cookie'], undefined)
  }
  for (const body of [
    {},
    [],
    { username: { $ne: null }, password },
    { username: 'admin', password: 'short' },
    { username: 'admin', password, roles: ['Admin'] },
  ]) {
    await request(app).post('/api/auth/login').send(body).expect(400)
  }
})

test('multiple roles cannot obtain a JWT session', async () => {
  employee.roles = ['Moderator', 'Employess']
  const response = await request(app)
    .post('/api/auth/login')
    .send({ username: 'employee', password })
    .expect(403)
  assert.equal(response.headers['set-cookie'], undefined)
})

test('missing, tampered, expired, incorrectly signed, and wrong-algorithm tokens are rejected', async () => {
  const cases = [
    'tj_session=invalid-token',
    sessionCookie(admin).slice(0, -5) + 'wrong',
    sessionCookie(admin, { expiresIn: -1 }),
    sessionCookie(admin, {
      secret: 'a-different-signing-secret-with-at-least-32-bytes',
    }),
    sessionCookie(admin, { algorithm: 'HS384' }),
    sessionCookie(admin, { issuer: 'wrong-issuer' }),
    sessionCookie(admin, { audience: 'wrong-audience' }),
  ]
  await request(app).get('/api/auth/me').expect(401)
  for (const cookie of cases) {
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401)
  }
  await request(app).get('/api/auth/me').auth('admin', password).expect(401)
  await request(app)
    .get('/api/auth/me')
    .set(
      'Authorization',
      sessionCookie(admin).replace('tj_session=', 'Bearer '),
    )
    .expect(401)
})

test('unsafe cross-origin requests are blocked and configured-origin credentialed requests work', async () => {
  for (const path of [
    '/api/auth/login',
    '/api/auth/logout',
    '/api/admin/users',
  ]) {
    await request(app)
      .post(path)
      .set('Origin', 'https://other-tunnel.trycloudflare.com')
      .set('Cookie', sessionCookie(admin))
      .send({ username: 'admin', password })
      .expect((response) => {
        assert.equal(response.headers['access-control-allow-origin'], undefined)
      })
      .expect(403)
  }
  await request(app)
    .post('/api/auth/logout')
    .set('Sec-Fetch-Site', 'cross-site')
    .set('Cookie', sessionCookie(admin))
    .expect(403)
  for (const origin of ['http://localhost:5173', tunnelOrigin]) {
    await request(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ username: 'admin', password })
      .expect('Access-Control-Allow-Origin', origin)
      .expect('Access-Control-Allow-Credentials', 'true')
      .expect(200)
  }
  await request(app)
    .options('/api/auth/login')
    .set('Origin', tunnelOrigin)
    .set('Access-Control-Request-Method', 'POST')
    .expect('Access-Control-Allow-Origin', tunnelOrigin)
    .expect('Access-Control-Allow-Credentials', 'true')
    .expect(204)
})

test('changing your password rotates the cookie and invalidates previous JWTs', async () => {
  const previous = sessionCookie(admin)
  const response = await request(app)
    .patch(`/api/admin/users/${admin._id}`)
    .set('Cookie', previous)
    .send({ password: 'replacement-password' })
    .expect(200)
  const replacement = response.headers['set-cookie'][0].split(';')[0]
  assert.notEqual(replacement, previous)
  await request(app).get('/api/auth/me').set('Cookie', previous).expect(401)
  await request(app).get('/api/auth/me').set('Cookie', replacement).expect(200)
  assert.equal(response.body.user.sessionVersion, undefined)
  await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'replacement-password' })
    .expect(200)
})

test('an Admin password reset invalidates the other user’s existing JWTs', async () => {
  const previous = sessionCookie(employee)
  await request(app)
    .patch(`/api/admin/users/${employee._id}`)
    .set('Cookie', sessionCookie(admin))
    .send({ password: 'replacement-password' })
    .expect(200)
  await request(app).get('/api/auth/me').set('Cookie', previous).expect(401)
  await request(app)
    .get('/api/admin/me')
    .set('Cookie', sessionCookie(admin))
    .expect(200)
})
