import mongoose from 'mongoose'
import { PHOTO_STAGES } from '../../../shared/fixing-report.js'

const schema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'User',
    },
    taskId: { type: mongoose.Schema.Types.ObjectId, required: true },
    stage: { type: String, required: true, enum: PHOTO_STAGES },
    data: { type: Buffer, required: true, select: false },
    createdAt: { type: Date, default: Date.now },
  },
  { bufferCommands: false, versionKey: false },
)

schema.index({ employee: 1, taskId: 1 })

export default mongoose.model('TaskPhoto', schema)
