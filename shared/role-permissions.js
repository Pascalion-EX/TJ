import {
  accountRole,
  DIRECTOR_ROLE,
  hasRole,
  normalizeRole,
  USER_ROLES,
} from './roles.js'

export const MANAGED_ROLES = Object.freeze(
  USER_ROLES.filter((role) => role !== DIRECTOR_ROLE),
)

export const JOB_VISIBILITY = Object.freeze({
  NONE: 'none',
  ASSIGNED: 'assigned',
  TEAM: 'team',
  BOTH: 'both',
})

export const ROLE_ACTION = Object.freeze({
  SEE_JOBS: 'jobs',
  START_JOBS: 'startJobs',
  SEE_STATISTICS: 'seeStatistics',
  SEE_AVAILABILITY: 'seeAvailability',
  SEE_USERS: 'visibleRoles',
})

const defaultJobVisibility = {
  [DIRECTOR_ROLE]: JOB_VISIBILITY.BOTH,
  Moderator: JOB_VISIBILITY.TEAM,
  upperEmployee: JOB_VISIBILITY.TEAM,
  Employess: JOB_VISIBILITY.ASSIGNED,
}

export function defaultRolePermissions(role) {
  role = normalizeRole(role)
  const director = role === DIRECTOR_ROLE
  const supervisor = ['Moderator', 'upperEmployee'].includes(role)
  return {
    jobs: defaultJobVisibility[role] ?? JOB_VISIBILITY.NONE,
    startJobs: director || role === 'Employess',
    seeStatistics: director,
    seeAvailability: director || supervisor,
    visibleRoles: director ? [...USER_ROLES] : [],
  }
}

export function permissionsFor(user) {
  const role = accountRole(user)
  return role === DIRECTOR_ROLE || !role
    ? defaultRolePermissions(role)
    : (user.permissions ?? defaultRolePermissions(role))
}

export function canSeeAssignedJobs({ jobs }) {
  return [JOB_VISIBILITY.ASSIGNED, JOB_VISIBILITY.BOTH].includes(jobs)
}

export function canSeeTeamJobs({ jobs }) {
  return [JOB_VISIBILITY.TEAM, JOB_VISIBILITY.BOTH].includes(jobs)
}

export function canStartJobs(permissions) {
  return permissions.startJobs && canSeeAssignedJobs(permissions)
}

export function canSeeUsers({ visibleRoles }) {
  return visibleRoles.length > 0
}

export function canSeeTracking(user, permissions = permissionsFor(user)) {
  return (
    hasRole(user, 'Moderator', 'upperEmployee') && canSeeTeamJobs(permissions)
  )
}
