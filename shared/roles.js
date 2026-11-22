export const USER_ROLES = ['Admin', 'Employess', 'Moderator', 'upperEmployee']

export function hasRole(user, ...roles) {
  return (
    user?.roles?.length === 1 && ['Admin', ...roles].includes(user.roles[0])
  )
}

export function roleLabel(role) {
  return (
    { Employess: 'Employee', upperEmployee: 'Upper employee' }[role] || role
  )
}
