import mongoose from 'mongoose'
import app from './app.js'
import { createServer } from 'node:http'
import { attachTrackingSocket } from './services/tracking-socket.service.js'
import { expireJobs } from './services/job-expiry.service.js'
import { connectDatabase } from './config/db.js'
import { env } from './config/env.js'

try {
  await connectDatabase()
} catch {
  if (env.nodeEnv === 'production') {
    console.error(
      'MongoDB connection failed. Check MONGODB_URI and database access.',
    )
    process.exit(1)
  }

  console.warn(
    'MongoDB is unavailable. The development API will run without a database.',
  )
  console.warn(
    'Start MongoDB or update server/.env, then restart the API to connect.',
  )
}

const server = createServer(app)
const closeTracking = await attachTrackingSocket(server, app)
let expiringJobs = false
async function updateExpiredJobs() {
  if (expiringJobs || mongoose.connection.readyState !== 1) return
  expiringJobs = true
  try {
    if (await expireJobs())
      app.get('trackingIO')?.to('tracking-supervisors').emit('tracking:changed')
  } catch (error) {
    console.error('Unable to mark expired jobs.', error.message)
  } finally {
    expiringJobs = false
  }
}
const jobExpiryTimer = setInterval(updateExpiredJobs, 60000)
jobExpiryTimer.unref()
void updateExpiredJobs()

server.listen(env.port, () => {
  console.log(`API listening at http://localhost:${env.port}`)
})

server.on('error', (error) => {
  clearInterval(jobExpiryTimer)
  console.error(`API failed to start: ${error.message}`)
  void mongoose.disconnect().finally(() => process.exit(1))
})

let shuttingDown = false

function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  clearInterval(jobExpiryTimer)

  const timeout = setTimeout(() => process.exit(1), 10000)
  timeout.unref()

  void closeTracking().then(() =>
    server.close(() => {
      void mongoose.disconnect().then(
        () => process.exit(0),
        () => process.exit(1),
      )
    }),
  )
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
