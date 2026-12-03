import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import mongoose from 'mongoose'
import { MAX_EXTRA_PAYMENT_PERCENTAGE } from '../../../shared/job-payment.js'
import {
  LEGACY_ADMIN_ROLE,
  normalizeRole,
  USER_ROLES,
} from '../../../shared/roles.js'

const deriveKey = promisify(scrypt)

export { USER_ROLES }

function hidePassword(_document, result) {
  delete result.password
  delete result.__v
  delete result.sessionVersion
  if (Array.isArray(result.roles))
    result.roles = result.roles.map(normalizeRole)
  return result
}

const userSchema = new mongoose.Schema(
  {
    publicName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 100,
      match: /^[^:]+$/,
    },
    password: {
      type: String,
      required: true,
      minlength: 8,
      maxlength: 128,
      select: false,
    },
    sessionVersion: { type: String, default: '0', select: false },
    jobsPerMonth: {
      type: Number,
      default: 0,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    extraPaymentPercentage: {
      type: Number,
      default: 0,
      required: true,
      min: 0,
      max: MAX_EXTRA_PAYMENT_PERCENTAGE,
      validate: Number.isSafeInteger,
    },
    roles: {
      type: [{ type: String, enum: [...USER_ROLES, LEGACY_ADMIN_ROLE] }],
      default: ['Employess'],
      validate: {
        validator: (roles) => Array.isArray(roles) && roles.length === 1,
        message: 'Each user must have exactly one role.',
      },
      required: true,
    },
  },
  {
    bufferCommands: false,
    timestamps: true,
    toJSON: { transform: hidePassword },
    toObject: { transform: hidePassword },
  },
)

userSchema.pre('validate', function () {
  if (this.isModified('roles') && this.roles?.includes(LEGACY_ADMIN_ROLE))
    this.roles = this.roles.map(normalizeRole)
})

userSchema.pre('save', async function () {
  if (!this.isModified('password')) return

  const salt = randomBytes(16).toString('base64url')
  const key = await deriveKey(this.password, salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
  this.password = `scrypt$${salt}$${key.toString('base64url')}`
  this.sessionVersion = randomUUID()
})

userSchema.methods.verifyPassword = async function (password) {
  if (typeof this.password !== 'string') return false

  const [algorithm, salt, storedKey, extra] = this.password.split('$')
  if (algorithm !== 'scrypt' || !salt || !storedKey || extra !== undefined) {
    return false
  }

  const expectedKey = Buffer.from(storedKey, 'base64url')
  if (expectedKey.length !== 64) return false

  const actualKey = await deriveKey(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
  return timingSafeEqual(expectedKey, actualKey)
}

export default mongoose.model('User', userSchema)
