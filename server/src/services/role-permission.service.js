import {
  canSeeAssignedJobs,
  defaultRolePermissions,
  JOB_VISIBILITY,
  MANAGED_ROLES,
  ROLE_ACTION,
} from '../../../shared/role-permissions.js'
import {
  accountRole,
  normalizeRole,
  USER_ROLES,
} from '../../../shared/roles.js'
import RolePermission from '../models/role-permission.model.js'

const booleanActions = [
  ROLE_ACTION.START_JOBS,
  ROLE_ACTION.SEE_STATISTICS,
  ROLE_ACTION.SEE_AVAILABILITY,
]
const fields = Object.values(ROLE_ACTION)

function pickPermissions(policy) {
  const permissions = Object.fromEntries(
    fields.map((field) => [field, policy[field]]),
  )
  permissions.visibleRoles = [
    ...new Set(policy.visibleRoles.map(normalizeRole)),
  ]
  return permissions
}

export async function getRolePermissions(role) {
  if (!MANAGED_ROLES.includes(role)) return defaultRolePermissions(role)
  const policy = await RolePermission.findById(role).lean()
  return policy ? pickPermissions(policy) : defaultRolePermissions(role)
}

export async function listRolePermissions() {
  const policies = await RolePermission.find().lean()
  return Object.fromEntries(
    MANAGED_ROLES.map((role) => {
      const policy = policies.find(({ _id }) => _id === role)
      return [
        role,
        policy ? pickPermissions(policy) : defaultRolePermissions(role),
      ]
    }),
  )
}

export async function saveRolePermissions(role, policy) {
  if (!MANAGED_ROLES.includes(role))
    throw Object.assign(
      new Error('Choose a role whose permissions can be edited.'),
      {
        status: 400,
      },
    )
  const visibleRoles = Array.isArray(policy?.visibleRoles)
    ? policy.visibleRoles.map(normalizeRole)
    : null
  if (
    !policy ||
    typeof policy !== 'object' ||
    Array.isArray(policy) ||
    Object.keys(policy).length !== fields.length ||
    fields.some((field) => !Object.hasOwn(policy, field)) ||
    !Object.values(JOB_VISIBILITY).includes(policy.jobs) ||
    booleanActions.some((action) => typeof policy[action] !== 'boolean') ||
    !visibleRoles ||
    visibleRoles.some((role) => !USER_ROLES.includes(role)) ||
    new Set(visibleRoles).size !== visibleRoles.length ||
    (policy.startJobs && !canSeeAssignedJobs(policy))
  )
    throw Object.assign(new Error('Provide valid role permissions.'), {
      status: 400,
    })

  const permissions = pickPermissions(policy)
  permissions.visibleRoles = USER_ROLES.filter((role) =>
    visibleRoles.includes(role),
  )
  await RolePermission.updateOne(
    { _id: role },
    { $set: permissions },
    { upsert: true, runValidators: true },
  )
  return permissions
}

export async function sessionProfile(user, permissions) {
  return {
    ...user.toJSON(),
    permissions: permissions ?? (await getRolePermissions(accountRole(user))),
  }
}

export async function assignableRoleFilter() {
  const policies = await listRolePermissions()
  const roles = MANAGED_ROLES.filter((role) =>
    canSeeAssignedJobs(policies[role]),
  )
  return roles.length === 1 ? { roles } : { roles: { $in: roles, $size: 1 } }
}
