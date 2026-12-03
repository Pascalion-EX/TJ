import mongoose from 'mongoose'
import { connectDatabase } from '../config/db.js'
import User from '../models/user.model.js'
import { DIRECTOR_ROLE, normalizeRole } from '../../../shared/roles.js'

try {
  await connectDatabase()
  const users = await User.find({ 'roles.1': { $exists: true } })
    .select('roles')
    .lean()
  // Preserve the role that previously determined each account's home portal.
  const changes = users.map((user) => {
    const role = [
      DIRECTOR_ROLE,
      'Deputy Director',
      'Moderator',
      'upperEmployee',
      'First Employee',
      'Employess',
      'Technical',
      'Technical Helper',
      'User',
    ].find((role) =>
      user.roles.some((storedRole) => normalizeRole(storedRole) === role),
    )
    if (!role) throw new Error('An account has no supported role.')
    return { user, role }
  })
  let modified = 0
  for (const { user, role } of changes) {
    const result = await User.updateOne(
      { _id: user._id, roles: user.roles },
      { $set: { roles: [role] } },
      { runValidators: true },
    )
    modified += result.modifiedCount
  }
  console.log(`Updated ${modified} account(s) to exactly one role.`)
  const remaining = await User.countDocuments({ 'roles.1': { $exists: true } })
  if (remaining)
    throw new Error(
      'Some accounts still have multiple roles. Run the command again after reviewing them.',
    )
} catch (error) {
  console.error(`Single-role migration failed: ${error.name}`)
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
