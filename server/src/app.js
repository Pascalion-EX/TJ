import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import { env } from './config/env.js'
import healthRoutes from './routes/health.routes.js'
import userRoutes from './routes/user.routes.js'
import adminRoutes from './routes/admin.routes.js'
import authRoutes from './routes/auth.routes.js'
import trackingRoutes from './routes/tracking.routes.js'
import mapsRoutes from './routes/maps.routes.js'
import taskPhotoRoutes from './routes/task-photo.routes.js'
import customerReviewRoutes from './routes/customer-review.routes.js'
import { requireTrustedOrigin } from './middleware/origin.middleware.js'
import { trackActivity } from './middleware/activity.middleware.js'
import {
  employeeRoutes,
  modRoutes,
  portalRoutes,
} from './routes/portal.routes.js'
import { errorHandler, notFound } from './middleware/error.middleware.js'

const app = express()

app.disable('x-powered-by')
app.use(helmet())
app.use(
  cors({
    origin: env.clientOrigins,
    credentials: true,
    exposedHeaders: ['ETag', 'Content-Range', 'Accept-Ranges'],
  }),
)
app.use(cookieParser())
app.use(requireTrustedOrigin)
app.use(express.json({ limit: '1mb' }))
app.use(trackActivity())

app.use('/api/health', healthRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/users', userRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api/portal', portalRoutes)
app.use('/api/mod', modRoutes)
app.use('/api/employee', employeeRoutes)
app.use('/api/tracking', trackingRoutes)
app.use('/api/maps', mapsRoutes)
app.use('/api/task-photos', taskPhotoRoutes)
app.use('/api/customer-reviews', customerReviewRoutes)

// Mount application routes above the fallback middleware.
app.use(notFound)
app.use(errorHandler)

export default app
