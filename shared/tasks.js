export const TASK_TYPES = Object.freeze([
  'Fixing',
  'Installation',
  'Overlook',
  'Internal',
])

export const SMALL_HORSEPOWER_SUBTYPE = 'small_horsepower_devices'

export const INTERNAL_TASK_SUBTYPES = Object.freeze({
  [SMALL_HORSEPOWER_SUBTYPE]: 'Many devices with small horsepower',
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
  SMALL_HORSEPOWER_SUBTYPE,
])

export function completionReportType(task) {
  if (task.type === 'Internal')
    return task.internalSubtype === SMALL_HORSEPOWER_SUBTYPE
      ? SMALL_HORSEPOWER_SUBTYPE
      : null
  return TASK_TYPES.includes(task.type) &&
    COMPLETION_REPORT_TYPES.includes(task.type)
    ? task.type
    : null
}

export function hasCompletedReport(task) {
  if (task?.status !== 'completed') return false
  const type = completionReportType(task)
  return type !== null && task.completionReport?.type === type
}
