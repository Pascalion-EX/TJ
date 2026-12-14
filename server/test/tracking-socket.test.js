import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import express from 'express'
import mongoose from 'mongoose'
import { io } from 'socket.io-client'
import User from '../src/models/user.model.js'
import { configureTestAuth, sessionCookie } from '../test-support/auth.js'

configureTestAuth()
const origin = 'http://localhost:5173'
const tunnelOrigin = 'https://tj-dev.trycloudflare.com'
process.env.CLIENT_ORIGINS = tunnelOrigin
const user = (role) => ({
  _id: new mongoose.Types.ObjectId(),
  username: role,
  publicName: role,
  roles: [role],
  sessionVersion: '0',
})

test('tracking socket authorizes supervisors and sends only invalidations, not coordinates', async (t) => {
  const moderator = user('Moderator'),
    employee = user('Employess'),
    upperEmployee = user('upperEmployee'),
    admin = user('Admin')
  const users = [moderator, employee, upperEmployee, admin]
  t.mock.method(
    User.collection,
    'findOne',
    async (filter) => users.find((u) => u._id.equals(filter._id)) || null,
  )
  const app = express(),
    server = createServer(app)
  const { attachTrackingSocket } =
    await import('../src/services/tracking-socket.service.js')
  const close = await attachTrackingSocket(server, app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const clients = []
  t.after(async () => {
    clients.forEach((client) => client.disconnect())
    await close()
  })
  const connect = (account, requestOrigin) => {
    const socket = io(`http://127.0.0.1:${server.address().port}`, {
      autoConnect: false,
      reconnection: false,
      transports: ['websocket'],
      timeout: 1500,
      extraHeaders: {
        Origin: requestOrigin,
        ...(account ? { Cookie: sessionCookie(account) } : {}),
      },
    })
    clients.push(socket)
    return socket
  }
  for (const [account, requestOrigin] of [
    [moderator, origin],
    [upperEmployee, origin],
    [admin, tunnelOrigin],
  ]) {
    const allowed = connect(account, requestOrigin)
    await new Promise((resolve, reject) => {
      allowed.once('connect', resolve)
      allowed.once('connect_error', reject)
      allowed.connect()
    })
    const message = new Promise((resolve) =>
      allowed.once('tracking:changed', (...args) => resolve(args)),
    )
    // Wait until the async room join has settled on the server.
    await new Promise((resolve) => setImmediate(resolve))
    app.get('trackingIO').to('tracking-supervisors').emit('tracking:changed')
    assert.deepEqual(await message, [])
  }
  for (const [account, requestOrigin] of [
    [employee, origin],
    [null, origin],
    [moderator, 'https://other-tunnel.trycloudflare.com'],
  ]) {
    const blocked = connect(account, requestOrigin)
    await new Promise((resolve, reject) => {
      blocked.once('connect_error', resolve)
      blocked.once('connect', () =>
        reject(new Error('Unauthorized socket connected')),
      )
      blocked.connect()
    })
  }
})
