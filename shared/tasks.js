export const SMALL_HORSEPOWER_SUBTYPE = 'small_horsepower_devices'

export const FIXING_MAINTENANCE_TYPES = Object.freeze({
  periodic: 'Periodic maintenance',
  fixing: 'Fixing maintenance',
  contract: 'Contract maintenance',
})

export const TASK_TYPES_BY_JOB_TITLE = Object.freeze({
  Central: Object.freeze({
    [SMALL_HORSEPOWER_SUBTYPE]:
      'Many devices with different horsepower ratings',
    high_horsepower_corrugated_iron: 'Sheet metal work',
    air_jobs: 'Air jobs',
    custom: 'Custom jobs',
  }),
  Internal: Object.freeze({
    Fixing: 'Fixing',
    Installation: 'Installation',
    Overlook: 'Overlook',
  }),
})

export const JOB_TITLES = Object.freeze(Object.keys(TASK_TYPES_BY_JOB_TITLE))
export const TASK_TYPES = Object.freeze(
  Object.values(TASK_TYPES_BY_JOB_TITLE).flatMap(Object.keys),
)

export function taskTypeOptions(title) {
  return typeof title === 'string' &&
    Object.hasOwn(TASK_TYPES_BY_JOB_TITLE, title)
    ? TASK_TYPES_BY_JOB_TITLE[title]
    : {}
}

export function isTaskTypeForTitle(title, type) {
  return typeof type === 'string' && Object.hasOwn(taskTypeOptions(title), type)
}

// Saved jobs used Internal as a type and stored the actual selection separately.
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
  expired: 'Expired',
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
  return COMPLETION_REPORT_TYPES.includes(task.type) ? task.type : null
}

export function hasCompletedReport(task) {
  if (task?.status !== 'completed') return false
  const type = completionReportType(task)
  return (
    type !== null &&
    (task.completionReport ?? task.reportSummary)?.type === type
  )
}
