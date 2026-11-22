export const TASK_TYPES = Object.freeze([
  'Fixing',
  'Installation',
  'Overlook',
  'Internal',
])

export const INTERNAL_TASK_SUBTYPES = Object.freeze({
  small_horsepower_devices: 'Many devices with small horsepower',
  high_horsepower_corrugated_iron: 'High horsepower with corrugated sheet iron',
  air_jobs: 'Air jobs',
  custom: 'Custom job',
})

export const MAX_CUSTOM_JOB_DESCRIPTION_LENGTH = 2000

export const TASK_STATUS_LABELS = Object.freeze({
  waiting: 'Waiting',
  in_progress: 'In progress',
  completed: 'Completed',
})

export const TASK_ACTIONS = Object.freeze(['start', 'finish', 'stop', 'cancel'])

export const COMPLETION_REPORT_TYPES = Object.freeze([
  'Fixing',
  'Installation',
  'Overlook',
])
