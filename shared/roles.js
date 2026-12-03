export const DIRECTOR_ROLE = 'Director'
export const LEGACY_ADMIN_ROLE = 'Admin'

export const USER_ROLES = Object.freeze([
  DIRECTOR_ROLE,
  'Deputy Director',
  'First Employee',
  'Employess',
  'Technical',
  'Technical Helper',
  'Moderator',
  'upperEmployee',
  'User',
])

export function normalizeRole(role) {
  return role === LEGACY_ADMIN_ROLE ? DIRECTOR_ROLE : role
}

export function accountRole(user) {
  if (user?.roles?.length !== 1) return undefined
  const role = normalizeRole(user.roles[0])
  return USER_ROLES.includes(role) ? role : undefined
}

export function storedRoleValues(roles) {
  return roles.includes(DIRECTOR_ROLE) ? [...roles, LEGACY_ADMIN_ROLE] : roles
}

export function hasRole(user, ...roles) {
  const role = accountRole(user)
  return Boolean(role && (role === DIRECTOR_ROLE || roles.includes(role)))
}

export function roleLabel(role) {
  return (
    { Employess: 'Employee', upperEmployee: 'Upper employee' }[role] ||
    normalizeRole(role)
  )
}
