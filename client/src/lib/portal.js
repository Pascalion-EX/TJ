import { hasRole } from '../../../shared/roles.js'

export const portals = [
  {
    path: '/admin',
    role: 'Admin',
    label: 'Admin portal',
    endpoint: '/admin/me',
  },
  {
    path: '/mod',
    role: 'Moderator',
    label: 'Moderator portal',
    endpoint: '/mod/me',
  },
  {
    path: '/employee',
    role: 'Employess',
    label: 'Employee portal',
    endpoint: '/employee/me',
  },
  {
    path: '/mod/tracking',
    role: 'Moderator',
    label: 'Live tracking',
    endpoint: '/mod/me',
  },
  {
    path: '/admin/statistics',
    role: 'Admin',
    label: 'Statistics',
    endpoint: '/admin/me',
  },
]

export function homePortal(user) {
  return portals.find((portal) => canAccessPortal(user, portal))?.path
}

export function canAccessPortal(user, portal) {
  return hasRole(
    user,
    portal.role,
    ...(portal.role === 'Moderator' ? ['upperEmployee'] : []),
  )
}
