import mongoose from 'mongoose'
import { TRACKING_MAX_ACCURACY_METRES } from '../../../shared/tracking.js'

const { Schema } = mongoose
const geoPoint = new Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point', required: true },
    coordinates: {
      type: [Number],
      required: true,
      validate: (v) =>
        v.length === 2 &&
        v.every(Number.isFinite) &&
        v[0] >= -180 &&
        v[0] <= 180 &&
        v[1] >= -90 &&
        v[1] <= 90,
    },
  },
  { _id: false },
)
const point = new Schema(
  {
    location: { type: geoPoint, required: true },
    accuracy: {
      type: Number,
      required: true,
      min: 0,
      max: TRACKING_MAX_ACCURACY_METRES,
    },
    recordedAt: { type: Date, required: true },
    receivedAt: { type: Date, required: true },
  },
  { _id: false },
)
const employee = { type: Schema.Types.ObjectId, ref: 'User', required: true }
const sessionSchema = new Schema(
  {
    employee,
    employeeName: { type: String, required: true, maxlength: 100 },
    jobId: { type: Schema.Types.ObjectId, required: true },
    jobVersion: { type: Number, required: true },
    jobTitle: { type: String, required: true, maxlength: 140 },
    active: { type: Boolean, default: true, required: true },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
    validUntil: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    endReason: {
      type: String,
      enum: ['employee', 'job_ended', 'expired'],
      default: 'employee',
    },
    lastPoint: { type: point, default: null },
  },
  { bufferCommands: false },
)
sessionSchema.index(
  { employee: 1 },
  { unique: true, partialFilterExpression: { active: true } },
)
sessionSchema.index({ employee: 1, startedAt: -1, _id: -1 })
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const locationSchema = new Schema(
  {
    employee,
    session: {
      type: Schema.Types.ObjectId,
      ref: 'TrackingSession',
      required: true,
    },
    ...point.obj,
    expiresAt: { type: Date, required: true },
  },
  { bufferCommands: false },
)
locationSchema.index({ location: '2dsphere' })
locationSchema.index({ session: 1, recordedAt: 1, _id: 1 })
locationSchema.index({ employee: 1, recordedAt: -1 })
locationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const latestSchema = new Schema(
  {
    employee: { ...employee, unique: true },
    session: {
      type: Schema.Types.ObjectId,
      ref: 'TrackingSession',
      required: true,
    },
    ...point.obj,
    expiresAt: { type: Date, required: true },
  },
  { bufferCommands: false },
)
latestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const TrackingSession = mongoose.model('TrackingSession', sessionSchema)
export const LocationPoint = mongoose.model('LocationPoint', locationSchema)
export const EmployeeLocation = mongoose.model('EmployeeLocation', latestSchema)
