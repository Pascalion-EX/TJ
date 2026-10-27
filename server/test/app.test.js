import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import request from 'supertest'
import { configureTestAuth } from '../test-support/auth.js'

configureTestAuth()

let app
before(async () => {
  app = (await import('../src/app.js')).default
})

test('health endpoint reports API and database status without requiring MongoDB', async () => {
  const response = await request(app).get('/api/health').expect(200)

  assert.equal(response.body.status, 'ok')
  assert.equal(response.body.database, 'disconnected')
  assert.equal(response.headers['x-powered-by'], undefined)
})

test('unknown endpoints return a JSON 404', async () => {
  const response = await request(app).get('/api/missing').expect(404)

  assert.equal(response.body.message, 'Route not found: GET /api/missing')
})

test('malformed JSON returns a client error', async () => {
  const response = await request(app)
    .post('/api/missing')
    .set('Content-Type', 'application/json')
    .send('{invalid')
    .expect(400)

  assert.equal(typeof response.body.message, 'string')
})
