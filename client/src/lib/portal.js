import { accountRole, hasRole } from '../../../shared/roles.js'
import {
  canSeeAssignedJobs,
  canSeeTeamJobs,
  canSeeTracking,
  canSeeUsers,
  JOB_VISIBILITY,
  permissionsFor,
} from '../../../shared/role-permissions.js'

const isDirector = (user) => hasRole(user)

export const portals = [
  {
    path: '/admin',
    label: 'Director portal',
    endpoint: '/admin/me',
    access: isDirector,
  },
  {
    path: '/mod',
    label: 'Moderator portal',
    endpoint: '/mod/me',
    access: (_user, permissions) => canSeeTeamJobs(permissions),
  },
  {
    path: '/employee',
    label: 'Employee portal',
    endpoint: '/employee/me',
    access: (_user, permissions) => canSeeAssignedJobs(permissions),
  },
  {
    path: '/mod/tracking',
    label: 'Live tracking',
    endpoint: '/mod/me',
    access: canSeeTracking,
  },
  {
    path: '/admin/statistics',
    label: 'Statistics',
    endpoint: '/admin/me',
    access: isDirector,
  },
  {
    path: '/statistics',
    label: 'Statistics',
    endpoint: '/portal/me',
    access: (user, permissions) =>
      !isDirector(user) && permissions.seeStatistics,
  },
  {
    path: '/directory',
    label: 'User directory',
    endpoint: '/portal/me',
    access: (user, permissions) =>
      !isDirector(user) && canSeeUsers(permissions),
  },
  {
    path: '/availability',
    label: 'Team availability',
    endpoint: '/portal/me',
    access: (_user, permissions) =>
      permissions.seeAvailability && !canSeeTeamJobs(permissions),
  },
  {
    path: '/workspace',
    label: 'Workspace',
    endpoint: '/portal/me',
    access: (user, permissions) =>
      !isDirector(user) &&
      permissions.jobs === JOB_VISIBILITY.NONE &&
      !permissions.seeStatistics &&
      !permissions.seeAvailability &&
      !canSeeUsers(permissions),
  },
]

export function homePortal(user) {
  if (
    accountRole(user) === 'Employess' &&
    canAccessPortal(
      user,
      portals.find(({ path }) => path === '/employee'),
    )
  )
    return '/employee'
  return portals.find((portal) => canAccessPortal(user, portal))?.path
}

export function canAccessPortal(user, portal) {
  return Boolean(accountRole(user) && portal.access(user, permissionsFor(user)))
}
