import mongoose from 'mongoose'
import { TASK_TYPES } from '../../../shared/tasks.js'

const eventSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 140 },
  type: { type: String, required: true, enum: TASK_TYPES },
  address: { type: String, required: true, trim: true, maxlength: 500 },
  startAt: { type: Date, required: true },
  endAt: {
    type: Date,
    required: true,
    validate: {
      validator(value) {
        return this.startAt < value
      },
      message: 'The event must end after it starts.',
    },
  },
  notes: { type: String, default: '', trim: true, maxlength: 2000 },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  createdAt: { type: Date, default: Date.now },
})

// A single document per employee lets the overlap check and insertion be atomic.
const scheduleSchema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    employeeName: { type: String, required: true, maxlength: 100 },
    events: { type: [eventSchema], default: [] },
  },
  { bufferCommands: false, timestamps: true },
)

scheduleSchema.index({ 'events.startAt': 1, 'events.endAt': 1 })

export default mongoose.model('EmployeeSchedule', scheduleSchema)
