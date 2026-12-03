import mongoose from 'mongoose'
import { connectDatabase } from '../config/db.js'
import { validateUserInput } from '../services/user.service.js'
import User from '../models/user.model.js'
import { DIRECTOR_ROLE } from '../../../shared/roles.js'

try {
  const data = validateUserInput(
    {
      publicName: process.env.ADMIN_PUBLIC_NAME,
      username: process.env.ADMIN_USERNAME,
      password: process.env.ADMIN_PASSWORD,
      roles: [DIRECTOR_ROLE],
    },
    true,
  )
  await connectDatabase()
  await User.init()
  await new User(data).save()
  console.log('Director created.')
} catch (error) {
  console.error(
    error.code === 11000
      ? 'Username already exists; no existing user was changed.'
      : 'Could not create the Director account. Check ADMIN_PUBLIC_NAME, ADMIN_USERNAME, ADMIN_PASSWORD, and the database connection.',
  )
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
