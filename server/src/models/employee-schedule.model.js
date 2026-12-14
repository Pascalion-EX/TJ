import mongoose from 'mongoose'
import {
  isJobCost,
  MAX_EXTRA_PAYMENT_PERCENTAGE,
} from '../../../shared/job-payment.js'
import {
  CUSTOMER_RATINGS,
  PRICE_FAIRNESS_OPTIONS,
} from '../../../shared/customer-review.js'
import {
  COMPLETION_REPORT_TYPES,
  FIXING_MAINTENANCE_TYPES,
  INTERNAL_TASK_SUBTYPES,
  isTaskTypeForTitle,
  JOB_TITLES,
  MAX_CUSTOM_JOB_DESCRIPTION_LENGTH,
  SMALL_HORSEPOWER_SUBTYPE,
  TASK_ACTIONS,
  TASK_STATUS_LABELS,
  TASK_TYPES,
} from '../../../shared/tasks.js'
import {
  FIXING_TEXT_FIELDS,
  MAX_FIXING_PARTS,
  MAX_REPORT_AMOUNT,
  MAX_PHOTOS_PER_STAGE,
  PHOTO_STAGES,
} from '../../../shared/fixing-report.js'
import { INSTALLATION_TEXT_FIELDS } from '../../../shared/installation-report.js'
import { SMALL_HORSEPOWER_FIELDS } from '../../../shared/small-horsepower-report.js'
import {
  OVERLOOK_TEXT_FIELDS,
  OVERLOOK_ACCEPTANCE_OPTIONS,
  MAX_OVERLOOK_NOTES_LENGTH,
} from '../../../shared/overlook-report.js'

const fixingReportSchema = new mongoose.Schema(
  {
    ...Object.fromEntries(
      FIXING_TEXT_FIELDS.map(({ key, maxLength }) => [
        key,
        { type: String, required: true, trim: true, maxlength: maxLength },
      ]),
    ),
    parts: {
      type: [
        new mongoose.Schema(
          {
            name: { type: String, required: true, trim: true, maxlength: 140 },
            price: {
              type: Number,
              required: true,
              min: 0,
              max: MAX_REPORT_AMOUNT,
            },
          },
          { _id: false },
        ),
      ],
      default: [],
      validate: (parts) => parts.length <= MAX_FIXING_PARTS,
    },
    amountPaid: {
      type: Number,
      required: true,
      min: 0,
      max: MAX_REPORT_AMOUNT,
    },
    notes: { type: String, default: '', trim: true, maxlength: 2000 },
  },
  { _id: false },
)

const reportSchema = new mongoose.Schema(
  {
    type: { type: String, enum: COMPLETION_REPORT_TYPES, required: true },
    photos: {
      type: [
        new mongoose.Schema(
          {
            photoId: {
              type: mongoose.Schema.Types.ObjectId,
              required: true,
              ref: 'TaskPhoto',
            },
            stage: { type: String, required: true, enum: PHOTO_STAGES },
          },
          { _id: false },
        ),
      ],
      default: [],
      validate: (photos) =>
        PHOTO_STAGES.every(
          (stage) =>
            photos.filter((photo) => photo.stage === stage).length <=
            MAX_PHOTOS_PER_STAGE,
        ),
    },
    submittedAt: { type: Date, required: true },
  },
  { _id: false, discriminatorKey: 'type' },
)

function keepsStoredClassification(event) {
  // A saved job can keep its free-text title and its earlier type.
  return (
    !event.isNew &&
    typeof event.isModified === 'function' &&
    !event.isModified('title') &&
    !event.isModified('type')
  )
}

const eventSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 140,
    validate: {
      validator(title) {
        return JOB_TITLES.includes(title) || keepsStoredClassification(this)
      },
      message: 'Choose Central or Internal as the job title.',
    },
  },
  type: {
    type: String,
    required: true,
    enum: [...TASK_TYPES, 'Internal'],
    validate: {
      validator(type) {
        return (
          isTaskTypeForTitle(this.title, type) ||
          keepsStoredClassification(this)
        )
      },
      message: 'Choose a task type available for this job title.',
    },
  },
  internalSubtype: { type: String, enum: Object.keys(INTERNAL_TASK_SUBTYPES) },
  maintenanceType: {
    type: String,
    enum: Object.keys(FIXING_MAINTENANCE_TYPES),
    validate: {
      validator(value) {
        return value !== null && this.type === 'Fixing'
      },
      message: 'Choose a valid maintenance type for a Fixing job.',
    },
  },
  customJobDescription: {
    type: String,
    trim: true,
    maxlength: MAX_CUSTOM_JOB_DESCRIPTION_LENGTH,
  },
  address: { type: String, required: true, trim: true, maxlength: 500 },
  payment: new mongoose.Schema(
    {
      baseCost: { type: Number, required: true, validate: isJobCost },
      extraPaymentPercentage: {
        type: Number,
        required: true,
        min: 0,
        max: MAX_EXTRA_PAYMENT_PERCENTAGE,
        validate: Number.isSafeInteger,
      },
      extraPayment: { type: Number, required: true, min: 0 },
      totalPayment: { type: Number, required: true, min: 0 },
    },
    { _id: false },
  ),
  status: {
    type: String,
    enum: Object.keys(TASK_STATUS_LABELS),
    default: 'waiting',
  },
  version: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  startedAt: { type: Date, default: null },
  finishedAt: { type: Date, default: null },
  completionReport: { type: reportSchema, default: null },
  customerReviewKey: { type: String, default: null, maxlength: 64 },
  customerConfirmation: {
    type: new mongoose.Schema(
      {
        confirmedAt: { type: Date, default: null },
        ...Object.fromEntries(
          CUSTOMER_RATINGS.map(({ key }) => [
            key,
            {
              type: Number,
              min: 1,
              max: 5,
              validate: (value) => value === null || Number.isInteger(value),
              default: null,
            },
          ]),
        ),
        priceFairness: {
          type: String,
          enum: PRICE_FAIRNESS_OPTIONS.map(({ value }) => value),
          default: null,
        },
      },
      { _id: false },
    ),
    default: null,
  },
  statusChangedAt: { type: Date, default: null },
  lastAction: { type: String, enum: TASK_ACTIONS },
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

eventSchema.path('completionReport').discriminator('Fixing', fixingReportSchema)
eventSchema.path('completionReport').discriminator(
  SMALL_HORSEPOWER_SUBTYPE,
  new mongoose.Schema(
    Object.fromEntries(
      SMALL_HORSEPOWER_FIELDS.map(({ key, type, min, max, maxLength }) => [
        key,
        type === 'number'
          ? {
              type: Number,
              required: true,
              min,
              max,
              validate: Number.isSafeInteger,
            }
          : {
              type: String,
              required: true,
              trim: true,
              maxlength: maxLength,
            },
      ]),
    ),
    { _id: false },
  ),
)
eventSchema
  .path('completionReport')
  .discriminator(
    'Installation',
    new mongoose.Schema(
      Object.fromEntries(
        INSTALLATION_TEXT_FIELDS.map(({ key, maxLength }) => [
          key,
          { type: String, required: true, trim: true, maxlength: maxLength },
        ]),
      ),
      { _id: false },
    ),
  )

eventSchema.path('completionReport').discriminator(
  'Overlook',
  new mongoose.Schema(
    {
      ...Object.fromEntries(
        OVERLOOK_TEXT_FIELDS.map(({ key, maxLength }) => [
          key,
          { type: String, required: true, trim: true, maxlength: maxLength },
        ]),
      ),
      price: {
        type: Number,
        required: true,
        min: 0,
        validate: Number.isSafeInteger,
      },
      customerAcceptance: {
        type: String,
        enum: OVERLOOK_ACCEPTANCE_OPTIONS,
        required: true,
      },
      rejectionNotes: {
        type: String,
        trim: true,
        default: '',
        maxlength: MAX_OVERLOOK_NOTES_LENGTH,
        required() {
          return this.customerAcceptance === 'No'
        },
      },
    },
    { _id: false },
  ),
)

// A single document per employee keeps the overlap check, payment, and insertion atomic.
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
scheduleSchema.index({ 'events.status': 1, 'events.endAt': 1 })
scheduleSchema.index({ 'events._id': 1 })

export default mongoose.model('EmployeeSchedule', scheduleSchema)
