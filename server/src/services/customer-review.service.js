import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import mongoose from 'mongoose'
import EmployeeSchedule from '../models/employee-schedule.model.js'
import TaskPhoto from '../models/task-photo.model.js'
import { env } from '../config/env.js'
import { COMPLETION_REPORT_TYPES } from '../../../shared/tasks.js'
import {
  CUSTOMER_RATINGS,
  PRICE_FAIRNESS_OPTIONS,
} from '../../../shared/customer-review.js'

function notFound() {
  return Object.assign(new Error('This customer review link is unavailable.'), {
    status: 404,
  })
}

function completedReport(task) {
  return (
    task?.status === 'completed' &&
    COMPLETION_REPORT_TYPES.includes(task.type) &&
    task.completionReport?.type === task.type
  )
}

function tokenFor(task) {
  return createHmac('sha256', env.jwtSecret)
    .update(`tj-customer-review:v1:${task._id}:${task.customerReviewKey}`)
    .digest('base64url')
}

function confirmationFor(task) {
  return {
    confirmedAt: task.customerConfirmation?.confirmedAt || null,
    ...Object.fromEntries(
      CUSTOMER_RATINGS.map(({ key }) => [
        key,
        task.customerConfirmation?.[key] ?? null,
      ]),
    ),
    priceFairness: task.customerConfirmation?.priceFairness ?? null,
  }
}

async function ownedTask(id, user) {
  if (!mongoose.isObjectIdOrHexString(id)) throw notFound()
  const schedule = await EmployeeSchedule.findOne({ employee: user._id })
    .select('events')
    .lean()
  const task = schedule?.events.find((event) => event._id.equals(id))
  if (!completedReport(task)) throw notFound()
  return task
}

export async function prepareCustomerLink(id, user) {
  let task = await ownedTask(id, user)
  // Existing completed reports receive a key only when their owner asks to share.
  if (!task.customerReviewKey) {
    const key = randomBytes(32).toString('base64url')
    const confirmation = confirmationFor({})
    const result = await EmployeeSchedule.updateOne(
      {
        employee: user._id,
        events: {
          $elemMatch: {
            _id: id,
            status: 'completed',
            'completionReport.type': task.type,
            customerReviewKey: null,
          },
        },
      },
      {
        $set: {
          'events.$[task].customerReviewKey': key,
          'events.$[task].customerConfirmation': confirmation,
        },
      },
      {
        arrayFilters: [{ 'task._id': id, 'task.customerReviewKey': null }],
        runValidators: true,
      },
    )
    task =
      result.matchedCount === 1
        ? {
            ...task,
            customerReviewKey: key,
            customerConfirmation: confirmation,
          }
        : await ownedTask(id, user)
  }
  if (!task.customerReviewKey) throw notFound()
  return {
    title: task.title,
    path: `/customer-review/${task._id}#${tokenFor(task)}`,
    confirmation: confirmationFor(task),
  }
}

async function authorizedReview(id, authorization) {
  const match =
    typeof authorization === 'string' &&
    /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization)
  if (!mongoose.isObjectIdOrHexString(id) || !match) throw notFound()
  const schedule = await EmployeeSchedule.findOne({
    events: { $elemMatch: { _id: id, status: 'completed' } },
  })
    .select('employee events')
    .lean()
  const task = schedule?.events.find((event) => event._id.equals(id))
  if (!completedReport(task) || !task.customerReviewKey) throw notFound()
  if (!timingSafeEqual(Buffer.from(tokenFor(task)), Buffer.from(match[1])))
    throw notFound()
  return { task, employee: schedule.employee }
}

export async function getCustomerReview(id, authorization) {
  const { task } = await authorizedReview(id, authorization)
  return {
    title: task.title,
    report: task.completionReport,
    confirmation: confirmationFor(task),
  }
}

export async function confirmCustomerReview(id, authorization, body) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some(
      (key) =>
        ![
          'confirmed',
          'priceFairness',
          ...CUSTOMER_RATINGS.map(({ key }) => key),
        ].includes(key),
    ) ||
    body.confirmed !== true ||
    CUSTOMER_RATINGS.some(
      ({ key }) =>
        !Number.isInteger(body[key]) || body[key] < 1 || body[key] > 5,
    ) ||
    !PRICE_FAIRNESS_OPTIONS.some(({ value }) => value === body.priceFairness)
  )
    throw Object.assign(
      new Error(
        'Confirm that you reviewed the report, rate arrival time, job efficiency, and overall service from 1 to 5 stars, and choose Fair or Not fair for the prices.',
      ),
      { status: 400 },
    )
  const { task, employee } = await authorizedReview(id, authorization)
  if (!task.customerConfirmation?.confirmedAt) {
    // The null check preserves the first complete set of customer feedback.
    await EmployeeSchedule.updateOne(
      {
        employee,
        events: {
          $elemMatch: {
            _id: task._id,
            status: 'completed',
            customerReviewKey: task.customerReviewKey,
            'customerConfirmation.confirmedAt': null,
          },
        },
      },
      {
        $set: {
          'events.$[task].customerConfirmation': {
            confirmedAt: new Date(),
            ...Object.fromEntries(
              CUSTOMER_RATINGS.map(({ key }) => [key, body[key]]),
            ),
            priceFairness: body.priceFairness,
          },
        },
      },
      {
        arrayFilters: [
          {
            'task._id': task._id,
            'task.customerReviewKey': task.customerReviewKey,
            'task.customerConfirmation.confirmedAt': null,
          },
        ],
        runValidators: true,
      },
    )
  }
  return getCustomerReview(id, authorization)
}

export async function getCustomerPhoto(id, photoId, authorization) {
  const { task, employee } = await authorizedReview(id, authorization)
  if (
    !mongoose.isObjectIdOrHexString(photoId) ||
    !task.completionReport.photos.some(
      (photo) => photo.photoId.toString() === photoId,
    )
  )
    throw notFound()
  const photo = await TaskPhoto.findOne({
    _id: photoId,
    taskId: task._id,
    employee,
  }).select('+data')
  if (
    !photo ||
    !photo.taskId.equals(task._id) ||
    !photo.employee.equals(employee)
  )
    throw notFound()
  return photo.data
}
