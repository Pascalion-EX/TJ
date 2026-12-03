import mongoose from 'mongoose'
import { DateTime } from 'luxon'
import Activity, { ACTIVITY_ACTIONS } from '../models/activity.model.js'
import {
  DIRECTOR_ROLE,
  LEGACY_ADMIN_ROLE,
  normalizeRole,
  storedRoleValues,
  USER_ROLES,
} from '../../../shared/roles.js'

const ZONE = 'Africa/Cairo'
const PAGE_SIZE = 20

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 })
}

export async function clearActivityStatistics(body, query = {}) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    body.confirmed !== true ||
    Object.keys(body).some((key) => key !== 'confirmed') ||
    Object.keys(query).length
  )
    throw badRequest(
      'Confirm clearing all activity statistics without filters.',
    )

  const result = await Activity.deleteMany({})
  return { deletedCount: result.deletedCount }
}

export function statisticsFilters(query, now = DateTime.now().setZone(ZONE)) {
  if (
    Object.keys(query).some(
      (key) => !['from', 'to', 'role', 'page', 'userId'].includes(key),
    )
  )
    throw badRequest('Provide only from, to, role, page, and userId filters.')
  const from = query.from ?? now.minus({ days: 29 }).toISODate()
  const to = query.to ?? now.toISODate()
  const role = normalizeRole(query.role ?? 'all')
  const page = query.page ?? '1'
  for (const value of [from, to]) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
      throw badRequest('Use YYYY-MM-DD dates for the statistics period.')
  }
  const start = DateTime.fromISO(from, { zone: ZONE }).startOf('day')
  const end = DateTime.fromISO(to, { zone: ZONE })
    .plus({ days: 1 })
    .startOf('day')
  const days =
    DateTime.fromISO(to, { zone: 'UTC' }).diff(
      DateTime.fromISO(from, { zone: 'UTC' }),
      'days',
    ).days + 1
  if (!start.isValid || !end.isValid || days <= 0 || days > 366)
    throw badRequest('Choose a valid period of 1 to 366 days.')
  if (role !== 'all' && !USER_ROLES.includes(role))
    throw badRequest('Choose a valid account role.')
  if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page))
    throw badRequest('Choose a valid activity page.')
  if (
    query.userId !== undefined &&
    query.userId !== '' &&
    (typeof query.userId !== 'string' ||
      !mongoose.isObjectIdOrHexString(query.userId))
  )
    throw badRequest('Choose a valid user.')

  return {
    from,
    to,
    role,
    page: Number(page),
    userId: query.userId,
    start,
    end,
  }
}

export async function getActivityStatistics(query, includePeople = true) {
  const filters = statisticsFilters(query)
  if (!includePeople && filters.userId)
    throw Object.assign(new Error('Your role does not have this permission.'), {
      status: 403,
    })
  const { from, to, role, page, userId, start, end } = filters
  const roleFilter =
    role === DIRECTOR_ROLE ? { $in: storedRoleValues([role]) } : role
  const match = {
    createdAt: { $gte: start.toJSDate(), $lt: end.toJSDate() },
    ...(role === 'all' ? {} : { actorRole: roleFilter }),
    ...(userId ? { actorId: new mongoose.Types.ObjectId(userId) } : {}),
  }
  const countAction = (action) => ({
    $sum: { $cond: [{ $eq: ['$action', action] }, 1, 0] },
  })
  const actorRole = {
    $cond: [
      { $eq: ['$actorRole', LEGACY_ADMIN_ROLE] },
      DIRECTOR_ROLE,
      '$actorRole',
    ],
  }
  const [result] = await Activity.aggregate([
    { $match: match },
    {
      $facet: {
        summary: [
          {
            $group: {
              _id: null,
              totalActions: { $sum: 1 },
              people: { $addToSet: '$actorId' },
              signIns: countAction('auth.login'),
              eventsCreated: countAction('event.created'),
              eventsCancelled: countAction('event.cancelled'),
            },
          },
          { $set: { activePeople: { $size: '$people' } } },
          { $unset: ['_id', 'people'] },
        ],
        byRole: [
          {
            $group: {
              _id: actorRole,
              count: { $sum: 1 },
              people: { $addToSet: '$actorId' },
            },
          },
          {
            $project: {
              _id: 0,
              role: '$_id',
              count: 1,
              activePeople: { $size: '$people' },
            },
          },
        ],
        byAction: [{ $group: { _id: '$action', count: { $sum: 1 } } }],
        daily: [
          {
            $group: {
              _id: {
                $dateToString: {
                  format: '%Y-%m-%d',
                  date: '$createdAt',
                  timezone: ZONE,
                },
              },
              count: { $sum: 1 },
            },
          },
        ],
        ...(includePeople && {
          people: [
            { $sort: { createdAt: -1, _id: -1 } },
            {
              $group: {
                _id: '$actorId',
                name: { $first: '$actorName' },
                username: { $first: '$actorUsername' },
                role: { $first: actorRole },
                lastActive: { $first: '$createdAt' },
                count: { $sum: 1 },
                signIns: countAction('auth.login'),
                eventsCreated: countAction('event.created'),
                eventsCancelled: countAction('event.cancelled'),
              },
            },
            { $sort: { count: -1, lastActive: -1, _id: 1 } },
            { $limit: 50 },
          ],
          recent: [
            { $sort: { createdAt: -1, _id: -1 } },
            { $skip: (page - 1) * PAGE_SIZE },
            { $limit: PAGE_SIZE },
          ],
        }),
      },
    },
  ])
  const summary = result?.summary[0] || {
    totalActions: 0,
    activePeople: 0,
    signIns: 0,
    eventsCreated: 0,
    eventsCancelled: 0,
  }
  const dailyCounts = new Map(result.daily.map((day) => [day._id, day.count]))
  const daily = []
  for (let day = start; day < end; day = day.plus({ days: 1 }).startOf('day')) {
    const date = day.toISODate()
    daily.push({ date, count: dailyCounts.get(date) || 0 })
  }
  return {
    filters: { from, to, role, userId: userId || '' },
    timezone: ZONE,
    summary,
    byRole: USER_ROLES.map((role) => ({
      role,
      count: 0,
      activePeople: 0,
      ...result.byRole.find((item) => item.role === role),
    })),
    byAction: Object.entries(ACTIVITY_ACTIONS).map(([action, label]) => ({
      action,
      label,
      count: result.byAction.find((item) => item._id === action)?.count || 0,
    })),
    daily,
    people: includePeople ? result.people : [],
    recent: (includePeople ? result.recent : []).map((item) => ({
      ...item,
      actorRole: normalizeRole(item.actorRole),
      ...(item.action === 'portal.viewed' &&
        item.subjectName === 'Admin portal' && {
          subjectName: 'Director portal',
        }),
      label: ACTIVITY_ACTIONS[item.action] || item.action,
    })),
    pagination: {
      page,
      pageSize: PAGE_SIZE,
      total: summary.totalActions,
      pages: Math.max(1, Math.ceil(summary.totalActions / PAGE_SIZE)),
    },
  }
}
