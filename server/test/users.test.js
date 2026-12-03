import assert from 'node:assert/strict'
import { scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { before, beforeEach, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import User from '../src/models/user.model.js'
import { USER_ROLES } from '../../shared/roles.js'
import { configureTestAuth, sessionCookie } from '../test-support/auth.js'

configureTestAuth()

const deriveKey = promisify(scrypt)
const userId = new mongoose.Types.ObjectId()
let admin
let app

before(async () => {
  app = (await import('../src/app.js')).default
  const salt = 'test-admin-salt'
  const key = await deriveKey('admin-password', salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
  admin = {
    _id: new mongoose.Types.ObjectId(),
    publicName: 'Administrator',
    username: 'admin',
    password: `scrypt$${salt}$${key.toString('base64url')}`,
    roles: ['Admin'],
  }
})

function mockLookup(t, user = null) {
  t.mock.method(User.collection, 'findOne', async (filter) =>
    filter.username === 'admin' ||
    filter._id?.toString() === admin._id.toString()
      ? admin
      : user,
  )
}

beforeEach((t) => mockLookup(t))

function adminRequest() {
  return Object.fromEntries(
    ['get', 'post', 'patch', 'delete'].map((method) => [
      method,
      (path) => request(app)[method](path).set('Cookie', sessionCookie(admin)),
    ]),
  )
}

async function assertPasswordHash(hash, password) {
  const [algorithm, salt, storedKey] = hash.split('$')
  assert.equal(algorithm, 'scrypt')
  const expectedKey = await deriveKey(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
  assert.equal(storedKey, expectedKey.toString('base64url'))
}

test('creating users hashes passwords, trims usernames, and defaults the role', async (t) => {
  let saved
  t.mock.method(User.collection, 'insertOne', async (document) => {
    saved = document
    return { acknowledged: true, insertedId: document._id }
  })

  const response = await adminRequest()
    .post('/api/admin/users')
    .send({
      publicName: ' Alice Smith ',
      username: ' alice ',
      password: 'secret-password',
      jobsPerMonth: 12,
      extraPaymentPercentage: 15,
    })
    .expect(201)

  assert.equal(response.body.user.username, 'alice')
  assert.equal(response.body.user.publicName, 'Alice Smith')
  assert.equal(saved.publicName, 'Alice Smith')
  assert.equal(saved.jobsPerMonth, 12)
  assert.equal(saved.extraPaymentPercentage, 15)
  assert.equal(response.body.user.jobsPerMonth, 12)
  assert.equal(response.body.user.extraPaymentPercentage, 15)
  assert.deepEqual(response.body.user.roles, ['Employess'])
  assert.ok(response.body.user._id)
  assert.ok(response.body.user.createdAt)
  assert.equal(response.body.user.password, undefined)
  assert.equal(response.body.user.__v, undefined)
  await assertPasswordHash(saved.password, 'secret-password')
})

test('creating and updating users rejects multiple roles before writing to the database', async (t) => {
  const insert = t.mock.method(User.collection, 'insertOne', () =>
    assert.fail('Must not create a user with multiple roles'),
  )
  const update = t.mock.method(User.collection, 'updateOne', () =>
    assert.fail('Must not save multiple roles'),
  )
  for (const roles of [
    ['Admin', 'Moderator'],
    ['Moderator', 'Employess'],
    ['Admin', 'Moderator', 'Employess'],
    ['Admin', 'Admin'],
    ['Moderator', 'upperEmployee'],
  ]) {
    const response = await adminRequest()
      .post('/api/admin/users')
      .send({
        publicName: 'Test user',
        username: 'test-user',
        password: 'secret-password',
        roles,
      })
      .expect(400)
    assert.match(response.body.message, /exactly one role/)
    for (const path of [`/api/admin/users/${userId}`, `/api/users/${userId}`]) {
      await adminRequest().patch(path).send({ roles }).expect(400)
    }
  }
  assert.equal(insert.mock.callCount(), 0)
  assert.equal(update.mock.callCount(), 0)
})

test('the Admin controller creates a user with a public name, credentials, and role', async (t) => {
  let saved
  t.mock.method(User.collection, 'insertOne', async (document) => {
    saved = document
    return { acknowledged: true, insertedId: document._id }
  })

  const response = await adminRequest()
    .post('/api/admin/users')
    .send({
      publicName: ' Alice Smith ',
      username: 'alice',
      password: 'secret-password',
      roles: ['Moderator'],
    })
    .expect(201)

  assert.equal(response.body.user.publicName, 'Alice Smith')
  assert.equal(response.body.user.username, 'alice')
  assert.deepEqual(response.body.user.roles, ['Moderator'])
  assert.equal(response.body.user.password, undefined)
  await assertPasswordHash(saved.password, 'secret-password')
})

test('Admins can create and assign the upperEmployee role', async (t) => {
  let saved
  t.mock.method(User.collection, 'insertOne', async (document) => {
    saved = document
    return { acknowledged: true, insertedId: document._id }
  })
  const created = await adminRequest()
    .post('/api/admin/users')
    .send({
      publicName: 'Upper employee',
      username: 'upper',
      password: 'secret-password',
      roles: ['upperEmployee'],
    })
    .expect(201)
  assert.deepEqual(created.body.user.roles, ['upperEmployee'])
  assert.deepEqual(saved.roles, ['upperEmployee'])

  mockLookup(t, { ...saved, roles: ['Employess'] })
  let savedUpdate
  t.mock.method(User.collection, 'updateOne', async (_filter, update) => {
    savedUpdate = update
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
  })
  const updated = await adminRequest()
    .patch(`/api/admin/users/${saved._id}`)
    .send({ roles: ['upperEmployee'] })
    .expect(200)
  assert.deepEqual(updated.body.user.roles, ['upperEmployee'])
  assert.deepEqual(savedUpdate.$set.roles, ['upperEmployee'])
})

test('Directors can create the new roles and legacy role input is stored as Director', async (t) => {
  let saved
  t.mock.method(User.collection, 'insertOne', async (document) => {
    saved = document
    return { acknowledged: true, insertedId: document._id }
  })
  for (const role of [
    'Director',
    'Admin',
    'Deputy Director',
    'First Employee',
    'Technical',
    'Technical Helper',
  ]) {
    const { body } = await adminRequest()
      .post('/api/admin/users')
      .send({
        publicName: role,
        username: role.replaceAll(' ', '-').toLowerCase(),
        password: 'secret-password',
        roles: [role],
      })
      .expect(201)
    const expected = [role === 'Admin' ? 'Director' : role]
    assert.deepEqual(saved.roles, expected)
    assert.deepEqual(body.user.roles, expected)
  }
})

test('missing or invalid credentials cannot access Admin or existing user endpoints', async (t) => {
  const insert = t.mock.method(User.collection, 'insertOne', () => {
    assert.fail('Unauthenticated requests must not create users')
  })
  const paths = [
    ['post', '/api/admin/users'],
    ['get', '/api/admin/me'],
    ['get', '/api/admin/users'],
    ['patch', `/api/admin/users/${userId}`],
    ['patch', `/api/users/${userId}`],
    ['delete', `/api/users/${userId}`],
  ]

  for (const [method, path] of paths) {
    const response = await request(app)
      [method](path)
      .set('X-User-Role', 'Admin')
      .send({ roles: ['Admin'] })
      .expect(401)
    assert.equal(response.headers['www-authenticate'], undefined)
  }

  await request(app)
    .post('/api/admin/users')
    .auth('admin', 'wrong-password')
    .expect(401)
  await request(app)
    .post('/api/admin/users')
    .auth('unknown', 'admin-password')
    .expect(401)

  for (const authorization of [
    'Bearer fake-token',
    'Basic !!!',
    'Basic YWRtaW4=',
  ]) {
    await request(app)
      .post('/api/admin/users')
      .set('Authorization', authorization)
      .expect(401)
  }
  assert.equal(insert.mock.callCount(), 0)
})

test('authenticated non-Admins cannot manage users or promote themselves', async (t) => {
  for (const role of ['Employess', 'Moderator', 'upperEmployee']) {
    t.mock.method(User.collection, 'findOne', async () => ({
      ...admin,
      roles: [role],
    }))

    await adminRequest().get('/api/admin/me').expect(403)
    await adminRequest().get('/api/admin/users').expect(403)
    await adminRequest()
      .post('/api/admin/users')
      .send({ roles: ['Admin'] })
      .expect(403)
    await adminRequest()
      .patch(`/api/users/${admin._id}`)
      .send({ roles: ['Admin'] })
      .expect(403)
    await adminRequest().delete(`/api/users/${userId}`).expect(403)
  }
})

test('Admin create validates public names and handles duplicate usernames', async (t) => {
  const body = {
    publicName: 'Alice Smith',
    username: 'alice',
    password: 'secret-password',
    roles: ['Employess'],
  }
  for (const publicName of [undefined, '', '  ', null, 123, 'a'.repeat(101)]) {
    await adminRequest()
      .post('/api/admin/users')
      .send({ ...body, publicName })
      .expect(400)
  }
  await adminRequest()
    .post('/api/admin/users')
    .send({ ...body, roles: ['Owner'] })
    .expect(400)

  t.mock.method(User.collection, 'insertOne', async () => {
    throw Object.assign(new Error('duplicate key'), { code: 11000 })
  })
  await adminRequest().post('/api/admin/users').send(body).expect(409)
})

test('invalid user input is rejected before writing to the database', async (t) => {
  const insert = t.mock.method(User.collection, 'insertOne', () => {
    assert.fail('Invalid input must not reach the database')
  })
  const valid = {
    publicName: 'Alice Smith',
    username: 'alice',
    password: 'secret-password',
  }
  const bodies = [
    {},
    [],
    { password: valid.password },
    { username: 'alice' },
    { username: 'alice', password: valid.password },
    { ...valid, publicName: '  ' },
    { ...valid, publicName: 'a'.repeat(101) },
    { ...valid, publicName: 123 },
    { ...valid, username: '  ' },
    { ...valid, username: 'a'.repeat(101) },
    { ...valid, username: { $ne: null } },
    { ...valid, username: 'alice:admin' },
    { ...valid, password: 'short' },
    { ...valid, password: 'a'.repeat(129) },
    { ...valid, password: 12345678 },
    { ...valid, roles: ['Owner'] },
    { ...valid, roles: [] },
    { ...valid, roles: null },
    { ...valid, roles: 'Admin' },
    { ...valid, roles: ['Admin', 'Admin'] },
    { ...valid, jobsPerMonth: -1 },
    { ...valid, jobsPerMonth: 1.5 },
    { ...valid, jobsPerMonth: '5' },
    { ...valid, extraPaymentPercentage: -1 },
    { ...valid, extraPaymentPercentage: 2.5 },
    { ...valid, extraPaymentPercentage: 101 },
    { ...valid, extraPaymentPercentage: '10' },
    { ...valid, isAdmin: true },
  ]

  for (const body of bodies) {
    await adminRequest().post('/api/admin/users').send(body).expect(400)
  }
  assert.equal(insert.mock.callCount(), 0)
})

test('duplicate usernames return a conflict on create and update', async (t) => {
  const duplicate = Object.assign(new Error('duplicate key'), { code: 11000 })
  t.mock.method(User.collection, 'insertOne', async () => {
    throw duplicate
  })
  mockLookup(t, {
    _id: userId,
    username: 'alice',
    roles: ['Employess'],
  })
  t.mock.method(User.collection, 'updateOne', async () => {
    throw duplicate
  })

  const created = await adminRequest()
    .post('/api/admin/users')
    .send({
      publicName: 'Taken User',
      username: 'taken',
      password: 'secret-password',
    })
    .expect(409)
  const updated = await adminRequest()
    .patch(`/api/users/${userId}`)
    .send({ username: 'taken' })
    .expect(409)

  assert.equal(created.body.message, 'Username already exists.')
  assert.equal(updated.body.message, created.body.message)
})

test('updating username and roles preserves the password and backfills legacy public names', async (t) => {
  mockLookup(t, {
    _id: userId,
    username: 'alice',
    roles: ['Employess'],
  })
  let savedUpdate
  t.mock.method(User.collection, 'updateOne', async (_filter, update) => {
    savedUpdate = update
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
  })

  const response = await adminRequest()
    .patch(`/api/users/${userId}`)
    .send({ username: ' alice-updated ', roles: ['Moderator'] })
    .expect(200)

  assert.equal(response.body.user.username, 'alice-updated')
  assert.equal(response.body.user.publicName, 'alice')
  assert.equal(response.body.user.jobsPerMonth, 0)
  assert.equal(response.body.user.extraPaymentPercentage, 0)
  assert.deepEqual(response.body.user.roles, ['Moderator'])
  assert.equal(savedUpdate.$set.password, undefined)
  assert.equal(response.body.user.password, undefined)
})

test('updating a password hashes the new value without exposing it', async (t) => {
  mockLookup(t, {
    _id: userId,
    username: 'alice',
    roles: ['Employess'],
  })
  let savedPassword
  t.mock.method(User.collection, 'updateOne', async (_filter, update) => {
    savedPassword = update.$set.password
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
  })

  const response = await adminRequest()
    .patch(`/api/users/${userId}`)
    .send({ password: 'replacement-password' })
    .expect(200)

  assert.equal(response.body.user.password, undefined)
  await assertPasswordHash(savedPassword, 'replacement-password')
})

test('Admins can update a public name without changing username or password', async (t) => {
  mockLookup(t, {
    _id: userId,
    publicName: 'Alice Smith',
    username: 'alice',
    roles: ['Employess'],
  })
  let savedUpdate
  t.mock.method(User.collection, 'updateOne', async (_filter, update) => {
    savedUpdate = update
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
  })

  const response = await adminRequest()
    .patch(`/api/users/${userId}`)
    .send({
      publicName: ' Alice Jones ',
      jobsPerMonth: 20,
      extraPaymentPercentage: 25,
    })
    .expect(200)

  assert.equal(response.body.user.publicName, 'Alice Jones')
  assert.equal(response.body.user.username, 'alice')
  assert.equal(savedUpdate.$set.publicName, 'Alice Jones')
  assert.equal(savedUpdate.$set.jobsPerMonth, 20)
  assert.equal(savedUpdate.$set.extraPaymentPercentage, 25)
  assert.equal(savedUpdate.$set.username, undefined)
  assert.equal(savedUpdate.$set.password, undefined)
})

test('invalid IDs and invalid update bodies return client errors', async () => {
  await adminRequest()
    .patch('/api/users/invalid')
    .send({ username: 'alice' })
    .expect(400)
  await adminRequest().delete('/api/users/invalid').expect(400)

  for (const body of [
    {},
    { roles: ['Owner'] },
    { publicName: '' },
    { $set: { roles: ['Admin'] } },
  ]) {
    await adminRequest().patch(`/api/users/${userId}`).send(body).expect(400)
  }
})

test('updates and deletes of missing users return 404', async (t) => {
  mockLookup(t)
  t.mock.method(User.collection, 'findOneAndDelete', async () => null)

  await adminRequest()
    .patch(`/api/users/${userId}`)
    .send({ username: 'alice' })
    .expect(404)
  await adminRequest().delete(`/api/users/${userId}`).expect(404)
})

test('deleting a user returns an empty 204 response', async (t) => {
  t.mock.method(User.collection, 'findOneAndDelete', async (filter) => {
    assert.equal(filter._id.toString(), userId.toString())
    return { _id: userId, username: 'alice', roles: ['Employess'] }
  })

  const response = await adminRequest()
    .delete(`/api/users/${userId}`)
    .expect(204)
  assert.equal(response.text, '')
})

test('the model enforces username uniqueness and hides passwords in serialization', async () => {
  assert.ok(
    User.schema
      .indexes()
      .some(([fields, options]) => fields.username === 1 && options.unique),
  )
  assert.equal(User.schema.path('password').options.select, false)

  const user = new User({
    publicName: 'Alice Smith',
    username: 'alice',
    password: 'secret-password',
  })
  await user.validate()
  assert.equal(user.toJSON().password, undefined)
  assert.equal(user.toObject().password, undefined)

  await assert.rejects(
    new User({ username: 'alice', password: 'secret-password' }).validate(),
    (error) => Boolean(error.errors.publicName),
  )

  for (const roles of [
    [],
    ['Owner'],
    ['Admin', 'Admin'],
    ['Admin', 'Moderator'],
    ['Moderator', 'Employess'],
    ['Admin', 'Moderator', 'Employess'],
  ]) {
    await assert.rejects(
      new User({
        publicName: 'Alice Smith',
        username: 'alice',
        password: 'secret-password',
        roles,
      }).validate(),
    )
  }
  for (const role of ['Admin', ...USER_ROLES]) {
    await new User({
      publicName: 'Test user',
      username: 'test-user',
      password: 'secret-password',
      roles: [role],
    }).validate()
  }
})

test('password verification rejects incorrect or unavailable password hashes', async () => {
  const user = User.hydrate(admin)
  assert.equal(await user.verifyPassword('admin-password'), true)
  assert.equal(await user.verifyPassword('wrong-password'), false)

  for (const password of [
    undefined,
    'plaintext',
    'scrypt$salt$short',
    `${admin.password}$extra`,
  ]) {
    assert.equal(
      await User.hydrate({ ...admin, password }).verifyPassword(
        'admin-password',
      ),
      false,
    )
  }
})

test('the Director endpoint returns a legacy Admin profile as Director without its password', async () => {
  const response = await adminRequest().get('/api/admin/me').expect(200)
  assert.equal(response.body.user.username, 'admin')
  assert.deepEqual(response.body.user.roles, ['Director'])
  assert.equal(response.body.user.password, undefined)
  assert.equal(response.headers['cache-control'], 'no-store')
})

test('Admins can list users without exposing password hashes', async (t) => {
  t.mock.method(User.collection, 'find', async (_filter, options) => {
    assert.equal(options.projection.password, 0)
    return {
      toArray: async () => [
        admin,
        {
          _id: userId,
          publicName: 'Alice',
          username: 'alice',
          password: admin.password,
          roles: ['Employess'],
        },
      ],
    }
  })
  const response = await adminRequest().get('/api/admin/users').expect(200)
  assert.equal(response.body.users.length, 2)
  assert.equal(response.body.users[1].publicName, 'Alice')
  for (const user of response.body.users) assert.equal(user.password, undefined)
})

test('registration routes are removed for every caller, including Admins', async (t) => {
  const insert = t.mock.method(User.collection, 'insertOne', () => {
    assert.fail('Removed registration routes must not create users')
  })
  for (const path of ['/api/users', '/api/register', '/api/auth/register']) {
    await request(app)
      .post(path)
      .send({ roles: ['Admin'] })
      .expect(404)
    await adminRequest()
      .post(path)
      .send({ roles: ['Admin'] })
      .expect(404)
  }
  assert.equal(insert.mock.callCount(), 0)
})

test('Admins cannot delete their own account or remove their own Admin role', async (t) => {
  const deletion = t.mock.method(User.collection, 'findOneAndDelete', () => {
    assert.fail('Self-deletion must not reach the database')
  })
  for (const id of [admin._id.toString(), admin._id.toString().toUpperCase()]) {
    await adminRequest().delete(`/api/admin/users/${id}`).expect(400)
    await adminRequest()
      .patch(`/api/admin/users/${id}`)
      .send({ roles: ['Moderator'] })
      .expect(400)
  }
  assert.equal(deletion.mock.callCount(), 0)
})

test('the Admin panel endpoints can update and delete another account', async (t) => {
  mockLookup(t, {
    _id: userId,
    publicName: 'Alice',
    username: 'alice',
    roles: ['Employess'],
  })
  t.mock.method(User.collection, 'updateOne', async () => ({
    acknowledged: true,
    matchedCount: 1,
    modifiedCount: 1,
  }))
  t.mock.method(User.collection, 'findOneAndDelete', async () => ({
    _id: userId,
    username: 'alice',
  }))
  const response = await adminRequest()
    .patch(`/api/admin/users/${userId}`)
    .send({ publicName: 'Alice Updated' })
    .expect(200)
  assert.equal(response.body.user.publicName, 'Alice Updated')
  await adminRequest().delete(`/api/admin/users/${userId}`).expect(204)
})
