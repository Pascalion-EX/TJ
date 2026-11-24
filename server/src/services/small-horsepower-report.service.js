import { SMALL_HORSEPOWER_FIELDS } from '../../../shared/small-horsepower-report.js'

const allowed = new Set(SMALL_HORSEPOWER_FIELDS.map(({ key }) => key))

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 })
}

export function validateSmallHorsepowerReport(report) {
  if (
    !report ||
    typeof report !== 'object' ||
    Array.isArray(report) ||
    Object.keys(report).some((key) => !allowed.has(key))
  )
    throw invalid(
      'Complete the small horsepower devices report before finishing this job.',
    )

  return Object.fromEntries(
    SMALL_HORSEPOWER_FIELDS.map(({ key, label, type, min, max, maxLength }) => {
      const value = report[key]
      if (type === 'number') {
        if (!Number.isSafeInteger(value) || value < min || value > max)
          throw invalid(
            'The number of required devices must be a positive whole number.',
          )
        return [key, value]
      }
      if (
        typeof value !== 'string' ||
        !value.trim() ||
        value.trim().length > maxLength
      )
        throw invalid(
          `Provide ${label.toLowerCase()} (up to ${maxLength} characters).`,
        )
      return [key, value.trim()]
    }),
  )
}
