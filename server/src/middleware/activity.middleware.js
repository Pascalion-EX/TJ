import Activity from '../models/activity.model.js'
import { accountRole, DIRECTOR_ROLE } from '../../../shared/roles.js'

const routes = new Map([
  ['POST /api/auth/login', 'auth.login'],
  ['POST /api/auth/logout', 'auth.logout'],
  ['GET /api/admin/me', 'portal.viewed'],
  ['GET /api/mod/me', 'portal.viewed'],
  ['GET /api/employee/me', 'portal.viewed'],
  ['GET /api/admin/users', 'users.viewed'],
  ['GET /api/portal/users', 'users.viewed'],
  ['POST /api/admin/users', 'user.created'],
  ['PATCH /api/admin/users/:id', 'user.updated'],
  ['DELETE /api/admin/users/:id', 'user.deleted'],
  ['PATCH /api/users/:id', 'user.updated'],
  ['DELETE /api/users/:id', 'user.deleted'],
  ['GET /api/mod/events', 'calendar.viewed'],
  ['GET /api/employee/tasks', 'tasks.viewed'],
  ['POST /api/employee/tasks/:id/action', 'task.updated'],
  ['GET /api/mod/availability', 'availability.checked'],
  ['POST /api/mod/events', 'event.created'],
  ['PATCH /api/mod/events/:id', 'event.updated'],
  ['PATCH /api/mod/events/:id/status', 'task.updated'],
  ['DELETE /api/mod/events/:id', 'event.cancelled'],
  ['POST /api/tracking/start', 'tracking.started'],
  ['POST /api/tracking/stop', 'tracking.stopped'],
  ['GET /api/tracking/live', 'tracking.viewed'],
  ['GET /api/tracking/history/:id', 'tracking.history'],
  ['GET /api/tracking/sessions/:id', 'tracking.history'],
])

async function saveActivity(entry) {
  // Development can serve the UI while MongoDB is disconnected.
  if (Activity.db.readyState !== 1) return
  await Activity.create(entry)
}

export function trackActivity(save = saveActivity) {
  return (req, res, next) => {
    res.once('finish', () => {
      const trackedAction = routes.get(
        `${req.method} ${req.baseUrl}${req.route?.path || ''}`,
      )
      if (!trackedAction || !req.user || res.statusCode >= 400) return
      const action = res.locals.activityAction || trackedAction

      // Build an explicit allowlist; never persist request bodies or cookies.
      const entry = {
        actorId: req.user._id,
        actorName: req.user.publicName || req.user.username,
        actorUsername: req.user.username,
        actorRole: accountRole(req.user),
        action,
        subjectId: res.locals.activitySubject?.id || req.params.id,
        subjectName:
          res.locals.activitySubject?.name ||
          (action === 'portal.viewed'
            ? `${{ '/api/admin': DIRECTOR_ROLE, '/api/mod': 'Moderator', '/api/employee': 'Employee' }[req.baseUrl]} portal`
            : undefined),
      }
      void Promise.resolve()
        .then(() => save(entry))
        .catch(() => console.error('Could not save a site activity record.'))
    })
    next()
  }
}
