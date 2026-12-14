import EmployeeSchedule from '../models/employee-schedule.model.js'
import { TrackingSession } from '../models/tracking.model.js'

const expiryDelayMs = 6 * 60 * 60 * 1000
const expirableStatuses = ['waiting', 'in_progress']

export function jobExpiresAt(endAt) {
  return endAt ? new Date(endAt.getTime() + expiryDelayMs) : null
}

export function jobEndCutoff(now = new Date()) {
  return new Date(now.getTime() - expiryDelayMs)
}

export function jobIsDue(job, now = new Date()) {
  return (
    expirableStatuses.includes(job.status ?? 'waiting') &&
    job.endAt instanceof Date &&
    job.endAt <= jobEndCutoff(now)
  )
}

export async function expireJobs(now = new Date()) {
  const cutoff = jobEndCutoff(now)
  const due = { $lte: cutoff }
  const activeJobs = await EmployeeSchedule.aggregate([
    {
      $match: { events: { $elemMatch: { status: 'in_progress', endAt: due } } },
    },
    { $unwind: '$events' },
    { $match: { 'events.status': 'in_progress', 'events.endAt': due } },
    {
      $project: {
        _id: 0,
        jobId: '$events._id',
        jobVersion: { $ifNull: ['$events.version', 0] },
      },
    },
  ])
  if (activeJobs.length) {
    // Close existing sessions before marking the jobs so a failed sweep can retry.
    await TrackingSession.updateMany(
      { active: true, $or: activeJobs },
      { $set: { active: false, endedAt: now, endReason: 'job_ended' } },
    )
  }

  // Match and update jobs in the same document to preserve concurrent work changes.
  const { modifiedCount } = await EmployeeSchedule.updateMany(
    {
      events: {
        $elemMatch: {
          status: { $in: [...expirableStatuses, null] },
          endAt: due,
        },
      },
    },
    [
      {
        $set: {
          events: {
            $map: {
              input: '$events',
              as: 'job',
              in: {
                $cond: [
                  {
                    $and: [
                      {
                        $in: [
                          { $ifNull: ['$$job.status', 'waiting'] },
                          expirableStatuses,
                        ],
                      },
                      { $eq: [{ $type: '$$job.endAt' }, 'date'] },
                      { $lte: ['$$job.endAt', cutoff] },
                    ],
                  },
                  {
                    $mergeObjects: [
                      '$$job',
                      {
                        status: 'expired',
                        statusChangedAt: {
                          $add: ['$$job.endAt', expiryDelayMs],
                        },
                        version: {
                          $add: [{ $ifNull: ['$$job.version', 0] }, 1],
                        },
                      },
                    ],
                  },
                  '$$job',
                ],
              },
            },
          },
        },
      },
    ],
    { updatePipeline: true },
  )
  return modifiedCount
}
