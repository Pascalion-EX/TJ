import { normalizeRole, USER_ROLES } from '../../../shared/roles.js'
import { MAX_EXTRA_PAYMENT_PERCENTAGE } from '../../../shared/job-payment.js'

const allowedFields = new Set([
  'publicName',
  'username',
  'password',
  'roles',
  'jobsPerMonth',
  'extraPaymentPercentage',
])

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 })
}

export function validateUserInput(body, creating = false) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  const fields = Object.keys(body)
  if (
    fields.length === 0 ||
    fields.some((field) => !allowedFields.has(field))
  ) {
    throw badRequest(
      'Provide only publicName, username, password, roles, jobsPerMonth, and extraPaymentPercentage fields.',
    )
  }

  const data = {}
  if (creating || Object.hasOwn(body, 'publicName')) {
    if (
      typeof body.publicName !== 'string' ||
      !body.publicName.trim() ||
      body.publicName.trim().length > 100
    ) {
      throw badRequest('Public name must contain between 1 and 100 characters.')
    }
    data.publicName = body.publicName.trim()
  }

  if (creating || Object.hasOwn(body, 'username')) {
    if (
      typeof body.username !== 'string' ||
      !body.username.trim() ||
      body.username.includes(':') ||
      body.username.trim().length > 100
    ) {
      throw badRequest(
        'Username must contain between 1 and 100 characters and no colon.',
      )
    }
    data.username = body.username.trim()
  }

  if (creating || Object.hasOwn(body, 'password')) {
    if (
      typeof body.password !== 'string' ||
      body.password.length < 8 ||
      body.password.length > 128
    ) {
      throw badRequest('Password must contain between 8 and 128 characters.')
    }
    data.password = body.password
  }

  if (Object.hasOwn(body, 'roles')) {
    const role =
      Array.isArray(body.roles) && body.roles.length === 1
        ? normalizeRole(body.roles[0])
        : undefined
    if (!USER_ROLES.includes(role)) {
      throw badRequest(`Choose exactly one role: ${USER_ROLES.join(', ')}.`)
    }
    data.roles = [role]
  }

  if (Object.hasOwn(body, 'jobsPerMonth')) {
    if (!Number.isSafeInteger(body.jobsPerMonth) || body.jobsPerMonth < 0)
      throw badRequest('Jobs per month must be a nonnegative whole number.')
    data.jobsPerMonth = body.jobsPerMonth
  }

  if (Object.hasOwn(body, 'extraPaymentPercentage')) {
    const percentage = body.extraPaymentPercentage
    if (
      !Number.isSafeInteger(percentage) ||
      percentage < 0 ||
      percentage > MAX_EXTRA_PAYMENT_PERCENTAGE
    )
      throw badRequest(
        'Extra payment must be a whole percentage from 0 to 100.',
      )
    data.extraPaymentPercentage = percentage
  }

  return data
}

export async function saveUser(user) {
  try {
    return await user.save()
  } catch (error) {
    if (error.code === 11000) {
      throw Object.assign(new Error('Username already exists.'), {
        status: 409,
      })
    }
    throw error
  }
}
