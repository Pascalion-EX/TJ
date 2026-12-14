import mongoose from 'mongoose'
import EmployeeSchedule from '../models/employee-schedule.model.js'
import User from '../models/user.model.js'
import { assignableRoleFilter } from './role-permission.service.js'
import { jobEndCutoff, jobExpiresAt } from './job-expiry.service.js'
import {
  EmployeeLocation,
  LocationPoint,
  TrackingSession,
} from '../models/tracking.model.js'
import {
  TRACKING_INTERVAL_MS,
  TRACKING_MAX_ACCURACY_METRES,
  TRACKING_MAX_SESSION_MS,
  TRACKING_RETENTION_DAYS,
  locationState,
} from '../../../shared/tracking.js'

const fail = (status, message) => Object.assign(new Error(message), { status })
const retentionMs = TRACKING_RETENTION_DAYS * 86400000
export function validId(id) {
  if (!mongoose.isObjectIdOrHexString(id))
    throw fail(400, 'Invalid tracking ID.')
  return id
}
export function fields(body, allowed) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !allowed.includes(key))
  )
    throw fail(400, `Provide only ${allowed.join(', ')}.`)
}
export function sessionDetails(session) {
  const expired = session?.active && session.validUntil <= new Date()
  return session
    ? {
        _id: session._id,
        employeeId: session.employee,
        employeeName: session.employeeName,
        jobId: session.jobId,
        jobTitle: session.jobTitle,
        active: session.active && !expired,
        startedAt: session.startedAt,
        endedAt: session.endedAt || (expired ? session.validUntil : null),
        validUntil: session.validUntil,
        expiresAt: session.expiresAt,
        endReason: expired
          ? 'expired'
          : session.active
            ? null
            : session.endReason,
        lastPoint: session.lastPoint,
        state: locationState(session),
      }
    : null
}
export async function expireSessions(employeeId) {
  const now = new Date()
  await TrackingSession.updateMany(
    { employee: employeeId, active: true, validUntil: { $lte: now } },
    { $set: { active: false, endedAt: now, endReason: 'expired' } },
  )
}
async function activeJob(employeeId, jobId, version) {
  return EmployeeSchedule.findOne({
    employee: employeeId,
    events: {
      $elemMatch: {
        _id: jobId,
        status: 'in_progress',
        endAt: { $gt: jobEndCutoff() },
        ...(version === undefined ? {} : { version }),
      },
    },
  })
    .select('events')
    .lean()
}
export async function currentSession(user) {
  await expireSessions(user._id)
  const session = await TrackingSession.findOne({
    employee: user._id,
    active: true,
  }).lean()
  if (
    session &&
    !(await activeJob(user._id, session.jobId, session.jobVersion))
  ) {
    await endJobTracking(session.jobId, user._id, session.jobVersion)
    return null
  }
  return sessionDetails(session)
}
export async function startSession(user, body) {
  fields(body, ['jobId', 'consent'])
  validId(body.jobId)
  if (body.consent !== true)
    throw fail(400, 'Confirm location sharing before starting tracking.')
  const schedule = await activeJob(user._id, body.jobId)
  const job = schedule?.events.find(
    (event) => event._id.toString() === body.jobId,
  )
  if (!job)
    throw fail(409, 'Start this assigned job before sharing its location.')
  await currentSession(user)
  const now = new Date()
  const validUntil = new Date(
    Math.min(
      now.getTime() + TRACKING_MAX_SESSION_MS,
      jobExpiresAt(job.endAt).getTime(),
    ),
  )
  let session
  try {
    session = await TrackingSession.create({
      employee: user._id,
      employeeName: user.publicName || user.username,
      jobId: job._id,
      jobVersion: job.version,
      jobTitle: job.title,
      active: true,
      startedAt: now,
      validUntil,
      expiresAt: new Date(now.getTime() + retentionMs),
    })
  } catch (error) {
    if (error.code !== 11000) throw error
    session = await TrackingSession.findOne({
      employee: user._id,
      active: true,
    }).lean()
    if (
      session?.jobId.toString() !== body.jobId ||
      session.jobVersion !== job.version
    )
      throw fail(409, 'End your previous tracking session first.')
  }
  // An employee may end the job from another tab while consent is being saved.
  if (!(await activeJob(user._id, body.jobId, job.version))) {
    await endJobTracking(body.jobId, user._id, job.version)
    throw fail(409, 'This job has ended. Tracking was stopped.')
  }
  return sessionDetails(session)
}
export function validateLocation(body, now = Date.now()) {
  fields(body, ['sessionId', 'latitude', 'longitude', 'accuracy', 'recordedAt'])
  validId(body.sessionId)
  const { latitude, longitude, accuracy, recordedAt } = body
  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  )
    throw fail(400, 'Provide valid numeric latitude and longitude.')
  if (
    !Number.isFinite(accuracy) ||
    accuracy < 0 ||
    accuracy > TRACKING_MAX_ACCURACY_METRES
  )
    throw fail(
      400,
      `Wait for a GPS fix accurate to ${TRACKING_MAX_ACCURACY_METRES} metres or better.`,
    )
  const time =
    typeof recordedAt === 'string' &&
    /T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(recordedAt)
      ? new Date(recordedAt)
      : new Date(NaN)
  if (
    !Number.isFinite(time.getTime()) ||
    time.getTime() > now + 10000 ||
    time.getTime() < now - 120000
  )
    throw fail(
      400,
      'Location time must be within the last two minutes and not in the future.',
    )
  return {
    location: { type: 'Point', coordinates: [longitude, latitude] },
    accuracy,
    recordedAt: time,
    receivedAt: new Date(now),
  }
}
export async function saveLocation(user, body) {
  const point = validateLocation(body)
  const now = point.receivedAt
  const session = await TrackingSession.findOne({
    _id: body.sessionId,
    employee: user._id,
    active: true,
    validUntil: { $gt: now },
  }).lean()
  if (!session)
    throw fail(409, 'Tracking session ended. Start location sharing again.')
  if (!(await activeJob(user._id, session.jobId, session.jobVersion))) {
    await endJobTracking(session.jobId, user._id, session.jobVersion)
    throw fail(409, 'This job has ended. Tracking was stopped.')
  }
  if (point.recordedAt < session.startedAt)
    throw fail(400, 'Wait for a location captured after tracking started.')
  // The persisted gate limits submissions across every API replica and tab.
  const accepted = await TrackingSession.findOneAndUpdate(
    {
      _id: session._id,
      employee: user._id,
      active: true,
      validUntil: { $gt: now },
      $or: [
        { lastPoint: null },
        {
          'lastPoint.receivedAt': {
            $lte: new Date(now.getTime() - TRACKING_INTERVAL_MS),
          },
          'lastPoint.recordedAt': { $lt: point.recordedAt },
        },
      ],
    },
    { $set: { lastPoint: point } },
    { returnDocument: 'after' },
  ).lean()
  if (!accepted)
    throw fail(
      429,
      'Wait 15 seconds between location updates, using a newer GPS fix.',
    )
  const expiresAt = new Date(now.getTime() + retentionMs)
  await LocationPoint.create({
    employee: user._id,
    session: session._id,
    ...point,
    expiresAt,
  })
  // This cache is advisory; dashboard reads the session as the source of truth.
  try {
    await EmployeeLocation.updateOne(
      {
        employee: user._id,
        $or: [
          { recordedAt: { $lt: point.recordedAt } },
          { recordedAt: { $exists: false } },
        ],
      },
      { $set: { session: session._id, ...point, expiresAt } },
      { upsert: true, runValidators: true },
    )
  } catch (error) {
    if (error.code !== 11000) throw error
  }
  return sessionDetails(accepted)
}
export async function stopSession(user, body) {
  fields(body, ['sessionId'])
  validId(body.sessionId)
  const session = await TrackingSession.findOneAndUpdate(
    { _id: body.sessionId, employee: user._id, active: true },
    { $set: { active: false, endedAt: new Date(), endReason: 'employee' } },
    { returnDocument: 'after' },
  ).lean()
  const result =
    session ||
    (await TrackingSession.findOne({
      _id: body.sessionId,
      employee: user._id,
      expiresAt: { $gt: new Date() },
    }).lean())
  if (!result) throw fail(404, 'Tracking session not found.')
  return sessionDetails(result)
}
export async function endJobTracking(jobId, employeeId, jobVersion) {
  const { modifiedCount } = await TrackingSession.updateMany(
    {
      jobId,
      active: true,
      ...(employeeId && { employee: employeeId }),
      ...(jobVersion !== undefined && { jobVersion }),
    },
    { $set: { active: false, endedAt: new Date(), endReason: 'job_ended' } },
  )
  return modifiedCount
}
export async function liveLocations() {
  const now = new Date()
  const sessions = await TrackingSession.find({
    active: true,
    validUntil: { $gt: now },
    expiresAt: { $gt: now },
  })
    .sort({ startedAt: -1 })
    .lean()
  const employees = await User.find({
    $or: [
      await assignableRoleFilter(),
      { _id: { $in: sessions.map((session) => session.employee) } },
    ],
  })
    .select('publicName username')
    .sort({ publicName: 1 })
    .lean()
  const byEmployee = new Map(
    sessions.map((session) => [session.employee.toString(), session]),
  )
  return employees.map((user) => ({
    employeeId: user._id,
    employeeName: user.publicName || user.username,
    session: sessionDetails(byEmployee.get(user._id.toString())),
  }))
}
export async function employeeSessions(employeeId, before) {
  validId(employeeId)
  if (before !== undefined) validId(before)
  const sessions = await TrackingSession.find({
    employee: employeeId,
    expiresAt: { $gt: new Date() },
    ...(before ? { _id: { $lt: before } } : {}),
  })
    .sort({ _id: -1 })
    .limit(51)
    .lean()
  return {
    sessions: sessions.slice(0, 50).map(sessionDetails),
    next: sessions.length > 50 ? sessions[49]._id : null,
  }
}
export async function sessionHistory(id, after) {
  validId(id)
  if (after !== undefined) validId(after)
  const now = new Date()
  const session = await TrackingSession.findOne({
    _id: id,
    expiresAt: { $gt: now },
  }).lean()
  if (!session) throw fail(404, 'Tracking session not found.')
  const points = await LocationPoint.find({
    session: id,
    expiresAt: { $gt: now },
    ...(after ? { _id: { $gt: after } } : {}),
  })
    .sort({ _id: 1 })
    .limit(1001)
    .lean()
  return {
    session: sessionDetails(session),
    points: points.slice(0, 1000).map((p) => ({
      _id: p._id,
      location: p.location,
      accuracy: p.accuracy,
      recordedAt: p.recordedAt,
      receivedAt: p.receivedAt,
    })),
    next: points.length > 1000 ? points[999]._id : null,
  }
}
