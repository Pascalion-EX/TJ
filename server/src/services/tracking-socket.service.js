import { Server } from 'socket.io'
import { createAdapter } from '@socket.io/redis-adapter'
import Redis from 'ioredis'
import cookieParser from 'cookie-parser'
import { sessionUser } from '../middleware/auth.middleware.js'
import { isTrustedOrigin } from '../middleware/origin.middleware.js'
import { env } from '../config/env.js'
import { canSeeTracking } from '../../../shared/role-permissions.js'
import { accountRole } from '../../../shared/roles.js'
import { getRolePermissions } from './role-permission.service.js'

export async function attachTrackingSocket(server, app) {
  const io = new Server(server, {
    transports: ['websocket'],
    serveClient: false,
    cors: { origin: env.clientOrigins, credentials: true },
    allowRequest: (req, done) =>
      done(null, isTrustedOrigin(req.headers.origin)),
  })
  const redis = []
  if (env.redisUrl) {
    const publisher = new Redis(env.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    })
    const subscriber = publisher.duplicate()
    redis.push(publisher, subscriber)
    for (const client of redis)
      client.on('error', () =>
        console.error('Tracking Redis connection unavailable.'),
      )
    try {
      await Promise.all(redis.map((client) => client.connect()))
    } catch (error) {
      redis.forEach((client) => client.disconnect())
      await new Promise((resolve) => io.close(resolve))
      throw error
    }
    io.adapter(createAdapter(publisher, subscriber, { key: 'tj-tracking' }))
  }
  async function authorized(socket) {
    const request = { headers: socket.request.headers }
    await new Promise((resolve, reject) =>
      cookieParser()(request, {}, (error) =>
        error ? reject(error) : resolve(),
      ),
    )
    const user = await sessionUser(request)
    const role = accountRole(user)
    return Boolean(role && canSeeTracking(user, await getRolePermissions(role)))
  }
  io.use(async (socket, next) => {
    try {
      next(
        (await authorized(socket))
          ? undefined
          : new Error('Supervisor access required.'),
      )
    } catch {
      next(new Error('Tracking connection unavailable.'))
    }
  })
  io.on('connection', (socket) => {
    void socket.join('tracking-supervisors')
    // Broadcast invalidation only. Coordinates always require a fresh HTTP
    // authorization check, including immediately after account revocation.
    const timer = setInterval(async () => {
      try {
        if (!(await authorized(socket))) socket.disconnect(true)
      } catch {
        socket.disconnect(true)
      }
    }, 60000)
    timer.unref()
    socket.on('disconnect', () => clearInterval(timer))
  })
  app.set('trackingIO', io)
  return async () => {
    await new Promise((resolve) => io.close(resolve))
    for (const client of redis) client.disconnect()
  }
}
