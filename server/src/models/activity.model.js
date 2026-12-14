import mongoose from 'mongoose'
import { USER_ROLES } from './user.model.js'

export const ACTIVITY_ACTIONS = {
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'portal.viewed': 'Opened a portal',
  'users.viewed': 'Viewed users',
  'user.created': 'Created a user',
  'user.updated': 'Updated a user',
  'user.deleted': 'Deleted a user',
  'calendar.viewed': 'Viewed the calendar',
  'tasks.viewed': 'Viewed assigned tasks',
  'task.updated': 'Changed a job status',
  'task.started': 'Started a job',
  'task.finished': 'Finished a job',
  'task.stopped': 'Stopped a job',
  'task.cancelled': 'Cancelled work on a job',
  'availability.checked': 'Checked employee availability',
  'event.created': 'Created an event',
  'event.updated': 'Edited a job end time',
  'event.cancelled': 'Cancelled an event',
  'tracking.started': 'Started location sharing',
  'tracking.stopped': 'Stopped location sharing',
  'tracking.viewed': 'Viewed employee locations',
  'tracking.history': 'Viewed location history',
}

const activitySchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, required: true },
    actorName: { type: String, required: true, maxlength: 100 },
    actorUsername: { type: String, required: true, maxlength: 100 },
    actorRole: { type: String, required: true, enum: USER_ROLES },
    action: {
      type: String,
      required: true,
      enum: Object.keys(ACTIVITY_ACTIONS),
    },
    subjectId: { type: String, maxlength: 100 },
    subjectName: { type: String, maxlength: 140 },
    createdAt: { type: Date, default: Date.now, immutable: true },
  },
  { bufferCommands: false, versionKey: false },
)

activitySchema.index({ createdAt: -1, _id: -1 })
activitySchema.index({ actorRole: 1, createdAt: -1 })
activitySchema.index({ actorId: 1, createdAt: -1 })

export default mongoose.model('Activity', activitySchema)
