import assert from 'node:assert/strict'
import { scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { before, beforeEach, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import User from '../src/models/user.model.js'
import { configureTestAuth, sessionCookie } from '../test-support/auth.js'

configureTestAuth()

const password = 'portal-test-password'
const accounts = new Map()
let app

before(async () => {
  app = (await import('../src/app.js')).default
  const salt = 'portal-test-salt'
  const key = await promisify(scrypt)(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
  for (const [username, roles] of [
    ['admin', ['Admin']],
    ['mod', ['Moderator']],
    ['upper', ['upperEmployee']],
    ['employee', ['Employess']],
  ]) {
    accounts.set(username, {
      _id: new mongoose.Types.ObjectId(),
      username,
      publicName: `${username} user`,
      roles,
      password: `scrypt$${salt}$${key.toString('base64url')}`,
    })
  }
})

beforeEach((t) => {
  t.mock.method(User.collection, 'findOne', async ({ username, _id }) =>
    username
      ? accounts.get(username) || null
      : [...accounts.values()].find((user) => user._id.equals(_id)) || null,
  )
})

for (const [username, allowed] of [
  ['admin', ['/api/admin/me', '/api/mod/me', '/api/employee/me']],
  ['mod', ['/api/mod/me']],
  ['upper', ['/api/mod/me']],
  ['employee', ['/api/employee/me']],
]) {
  test(`${username} can access exactly their assigned portals, with Admin access to every portal`, async () => {
    for (const path of ['/api/admin/me', '/api/mod/me', '/api/employee/me']) {
      const response = await request(app)
        .get(path)
        .set('Cookie', sessionCookie(accounts.get(username)))
        .expect(allowed.includes(path) ? 200 : 403)
      if (allowed.includes(path)) {
        assert.equal(response.body.user.username, username)
        assert.equal(response.body.user.password, undefined)
      }
    }
  })
}

test('shared Portal session accepts all supported roles and returns a sanitized profile', async () => {
  for (const username of accounts.keys()) {
    const response = await request(app)
      .get('/api/portal/me')
      .set('Cookie', sessionCookie(accounts.get(username)))
      .expect(200)
    assert.equal(response.body.user.username, username)
    assert.equal(response.body.user.publicName, `${username} user`)
    assert.deepEqual(response.body.user.roles, accounts.get(username).roles)
    assert.equal(response.body.user.password, undefined)
    assert.equal(response.body.user.__v, undefined)
    assert.equal(response.headers['cache-control'], 'no-store')
  }
})

test('every portal requires valid credentials', async () => {
  for (const path of [
    '/api/portal/me',
    '/api/admin/me',
    '/api/mod/me',
    '/api/employee/me',
  ]) {
    await request(app).get(path).expect(401)
    await request(app)
      .get(path)
      .set('Cookie', 'tj_session=invalid-token')
      .expect(401)
  }
})

test('client-supplied roles cannot authorize another portal', async () => {
  await request(app)
    .get('/api/mod/me?role=Moderator')
    .set('X-User-Role', 'Moderator')
    .set('Cookie', sessionCookie(accounts.get('employee')))
    .expect(403)
  await request(app)
    .get('/api/employee/me?role=Employess')
    .set('X-User-Role', 'Employess')
    .set('Cookie', sessionCookie(accounts.get('mod')))
    .expect(403)
  await request(app)
    .post('/api/admin/users')
    .set('Cookie', sessionCookie(accounts.get('mod')))
    .send({ roles: ['Admin'] })
    .expect(403)
})

test('permissions are read from the database again on every request', async (t) => {
  let roles = ['Moderator']
  t.mock.method(User.collection, 'findOne', async () => ({
    ...accounts.get('mod'),
    roles,
  }))
  await request(app)
    .get('/api/mod/me')
    .set('Cookie', sessionCookie(accounts.get('mod')))
    .expect(200)
  roles = ['Employess']
  await request(app)
    .get('/api/mod/me')
    .set('Cookie', sessionCookie(accounts.get('mod')))
    .expect(403)
  await request(app)
    .get('/api/employee/me')
    .set('Cookie', sessionCookie(accounts.get('mod')))
    .expect(200)
})

test('deleted accounts cannot keep accessing a portal', async (t) => {
  t.mock.method(User.collection, 'findOne', async () => null)
  await request(app)
    .get('/api/portal/me')
    .set('Cookie', sessionCookie(accounts.get('admin')))
    .expect(401)
  await request(app)
    .get('/api/mod/me')
    .set('Cookie', sessionCookie(accounts.get('mod')))
    .expect(401)
})

test('an invalid stored account with multiple roles cannot authenticate to any portal', async (t) => {
  for (const roles of [
    ['Moderator', 'Employess'],
    ['Admin', 'Moderator'],
    ['Moderator', 'upperEmployee'],
  ]) {
    t.mock.method(User.collection, 'findOne', async () => ({
      ...accounts.get('mod'),
      roles,
    }))
    for (const path of [
      '/api/portal/me',
      '/api/admin/me',
      '/api/mod/me',
      '/api/employee/me',
    ]) {
      const response = await request(app)
        .get(path)
        .set('Cookie', sessionCookie(accounts.get('mod')))
        .expect(403)
      assert.match(response.body.message, /exactly one role/)
    }
  }
})
