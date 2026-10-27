import mongoose from 'mongoose'
import { connectDatabase } from '../config/db.js'
import { validateUserInput } from '../services/user.service.js'
import User from '../models/user.model.js'

try {
  const data = validateUserInput(
    {
      publicName: process.env.ADMIN_PUBLIC_NAME,
      username: process.env.ADMIN_USERNAME,
      password: process.env.ADMIN_PASSWORD,
      roles: ['Admin'],
    },
    true,
  )
  await connectDatabase()
  await User.init()
  await new User(data).save()
  console.log('Admin created.')
} catch (error) {
  console.error(
    error.code === 11000
      ? 'Username already exists; no existing user was changed.'
      : 'Could not create Admin. Check ADMIN_PUBLIC_NAME, ADMIN_USERNAME, ADMIN_PASSWORD, and the database connection.',
  )
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
