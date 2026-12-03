import mongoose from 'mongoose'
import { DIRECTOR_ROLE } from '../../../shared/roles.js'
import User from '../models/user.model.js'
import { saveUser, validateUserInput } from '../services/user.service.js'
import { setSessionCookie } from '../services/token.service.js'
// auto protect
function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 })
}

function validateId(id) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw badRequest('Invalid user ID.')
  }
}

export async function updateUser(req, res) {
  validateId(req.params.id)
  const data = validateUserInput(req.body)
  if (
    req.params.id.toLowerCase() === req.user.id &&
    data.roles &&
    !data.roles.includes(DIRECTOR_ROLE)
  ) {
    throw badRequest('You cannot remove your own Director role.')
  }
  const user = await User.findById(req.params.id)

  if (!user) return res.status(404).json({ message: 'User not found.' })

  // Give users created before publicName was introduced a display name.
  if (!user.publicName) user.publicName = user.username
  user.set(data)
  await saveUser(user)
  res.locals.activitySubject = {
    id: user.id,
    name: user.publicName || user.username,
  }
  if (user.id === req.user.id && Object.hasOwn(data, 'password'))
    setSessionCookie(res, user)
  res.json({ user })
}

export async function deleteUser(req, res) {
  validateId(req.params.id)
  if (req.params.id.toLowerCase() === req.user.id) {
    throw badRequest('You cannot delete your own Director account.')
  }
  const user = await User.findByIdAndDelete(req.params.id)

  if (!user) return res.status(404).json({ message: 'User not found.' })

  res.locals.activitySubject = {
    id: user.id,
    name: user.publicName || user.username,
  }
  res.status(204).end()
}
