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
  if (user.roles.length !== 1) return undefined
  return portals.find((portal) => user.roles[0] === portal.role)?.path
}

export function canAccessPortal(user, portal) {
  return (
    user.roles.length === 1 && ['Admin', portal.role].includes(user.roles[0])
  )
}
