import assert from 'node:assert/strict'
import { scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { before, beforeEach, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import User from '../src/models/user.model.js'
import RolePermission from '../src/models/role-permission.model.js'
import { normalizeRole } from '../../shared/roles.js'
import {
  defaultRolePermissions,
  JOB_VISIBILITY,
} from '../../shared/role-permissions.js'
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
    ['deputy', ['Deputy Director']],
    ['mod', ['Moderator']],
    ['upper', ['upperEmployee']],
    ['employee', ['Employess']],
    ['user', ['User']],
    ['another-mod', ['Moderator']],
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
  ['deputy', []],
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
    assert.deepEqual(
      response.body.user.roles,
      accounts.get(username).roles.map(normalizeRole),
    )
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
    ['Director', 'Admin'],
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

test('Admins can grant and revoke a role policy for sessions already signed in', async (t) => {
  const policies = new Map()
  t.mock.method(RolePermission.collection, 'find', async () => ({
    toArray: async () => [...policies.values()],
  }))
  t.mock.method(
    RolePermission.collection,
    'findOne',
    async ({ _id }) => policies.get(_id) || null,
  )
  const save = t.mock.method(
    RolePermission.collection,
    'updateOne',
    async ({ _id }, { $set }, options) => {
      assert.equal(options.upsert, true)
      policies.set(_id, { _id, ...$set })
      return { acknowledged: true }
    },
  )
  t.mock.method(User.collection, 'find', async (filter) => ({
    toArray: async () => {
      assert.equal(filter.roles.$size, 1)
      return [...accounts.values()].filter(
        (user) =>
          !user._id.equals(filter._id.$ne) &&
          filter.roles.$in.includes(user.roles[0]),
      )
    },
  }))

  const admin = sessionCookie(accounts.get('admin'))
  const moderator = sessionCookie(accounts.get('mod'))
  const path = '/api/admin/role-permissions'
  const put = (role, policy, cookie = admin) =>
    request(app)
      .put(`${path}/${encodeURIComponent(role)}`)
      .set('Cookie', cookie)
      .send(policy)
  const directory = () =>
    request(app).get('/api/portal/users?role=Admin').set('Cookie', moderator)
  const defaults = defaultRolePermissions('Moderator')

  await request(app).get(path).expect(401)
  await request(app).get(path).set('Cookie', moderator).expect(403)
  const initial = await request(app).get(path).set('Cookie', admin).expect(200)
  assert.deepEqual(initial.body.policies.Moderator, defaults)
  assert.deepEqual(initial.body.policies.User, defaultRolePermissions('User'))
  assert.equal(initial.body.policies.Admin, undefined)
  assert.equal(initial.body.policies.Director, undefined)
  assert.deepEqual(
    initial.body.policies['Deputy Director'],
    defaultRolePermissions('Deputy Director'),
  )
  await directory().expect(403)

  await put('Moderator', defaults, moderator).expect(403)
  for (const [role, policy] of [
    ['Admin', defaults],
    ['Director', defaults],
    ['Unknown', defaults],
    ['Moderator', { ...defaults, seeStatistics: 'true' }],
    ['Moderator', { ...defaults, jobs: 'all' }],
    ['Moderator', { ...defaults, visibleRoles: ['Moderator', 'Moderator'] }],
    ['Moderator', { ...defaults, visibleRoles: ['unknown'] }],
    ['Moderator', { ...defaults, startJobs: true }],
  ])
    await put(role, policy).expect(400)
  assert.equal(save.mock.callCount(), 0)

  const policy = {
    ...defaults,
    visibleRoles: ['Employess', 'Moderator', 'User'],
    jobs: JOB_VISIBILITY.NONE,
  }
  const saved = await put('Moderator', policy).expect(200)
  assert.deepEqual(saved.body.permissions, policy)
  const deputyPolicy = {
    ...defaultRolePermissions('Deputy Director'),
    seeStatistics: true,
  }
  await put('Deputy Director', deputyPolicy).expect(200)
  const deputy = sessionCookie(accounts.get('deputy'))
  const deputySession = await request(app)
    .get('/api/auth/me')
    .set('Cookie', deputy)
    .expect(200)
  assert.deepEqual(deputySession.body.user.permissions, deputyPolicy)
  await request(app).get(path).set('Cookie', deputy).expect(403)
  await request(app).get('/api/mod/me').set('Cookie', moderator).expect(403)
  const {
    body: { user },
  } = await request(app)
    .get('/api/auth/me')
    .set('Cookie', moderator)
    .expect(200)
  assert.deepEqual(user.permissions, policy)
  const {
    body: { users },
  } = await directory().expect(200)
  assert.deepEqual(users, [
    {
      _id: String(accounts.get('employee')._id),
      publicName: 'employee user',
      role: 'Employess',
    },
    {
      _id: String(accounts.get('user')._id),
      publicName: 'user user',
      role: 'User',
    },
    {
      _id: String(accounts.get('another-mod')._id),
      publicName: 'another-mod user',
      role: 'Moderator',
    },
  ])
  const upper = await request(app)
    .get('/api/mod/me')
    .set('Cookie', sessionCookie(accounts.get('upper')))
    .expect(200)
  assert.deepEqual(
    upper.body.user.permissions,
    defaultRolePermissions('upperEmployee'),
  )
  policies.set('Moderator', {
    ...policy,
    _id: 'Moderator',
    visibleRoles: ['Admin'],
  })
  const legacyDirectory = await directory().expect(200)
  assert.deepEqual(legacyDirectory.body.users, [
    {
      _id: String(accounts.get('admin')._id),
      publicName: 'admin user',
      role: 'Director',
    },
  ])
  const legacyPolicy = await request(app)
    .get(path)
    .set('Cookie', admin)
    .expect(200)
  assert.deepEqual(legacyPolicy.body.policies.Moderator.visibleRoles, [
    'Director',
  ])
  await put('Moderator', defaults).expect(200)
  await directory().expect(403)
  await request(app).get('/api/mod/me').set('Cookie', moderator).expect(200)
})
