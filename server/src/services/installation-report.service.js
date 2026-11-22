import { INSTALLATION_TEXT_FIELDS } from '../../../shared/installation-report.js'

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 })
}

export function validateInstallationReport(value) {
  const allowed = INSTALLATION_TEXT_FIELDS.map(({ key }) => key)
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw invalid('Complete the Installation report before finishing this job.')

  return Object.fromEntries(
    INSTALLATION_TEXT_FIELDS.map(({ key, label, maxLength }) => {
      if (
        typeof value[key] !== 'string' ||
        !value[key].trim() ||
        value[key].trim().length > maxLength
      )
        throw invalid(
          `Provide ${label.toLowerCase()} (up to ${maxLength} characters).`,
        )
      return [key, value[key].trim()]
    }),
  )
}
