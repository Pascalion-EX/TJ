import {
  OVERLOOK_TEXT_FIELDS,
  OVERLOOK_ACCEPTANCE_OPTIONS,
  MAX_OVERLOOK_NOTES_LENGTH,
} from '../../../shared/overlook-report.js'

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 })
}

export function validateOverlookReport(value) {
  const allowed = [
    ...OVERLOOK_TEXT_FIELDS.map(({ key }) => key),
    'price',
    'customerAcceptance',
    'rejectionNotes',
  ]
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw invalid('Complete the Overlook report before finishing this job.')
  if (!Number.isSafeInteger(value.price) || value.price < 0)
    throw invalid('Price must be a nonnegative whole number.')
  if (!OVERLOOK_ACCEPTANCE_OPTIONS.includes(value.customerAcceptance))
    throw invalid('Choose Yes or No for customer acceptance.')

  const report = Object.fromEntries(
    OVERLOOK_TEXT_FIELDS.map(({ key, label, maxLength }) => {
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
  const rejectionNotes = value.rejectionNotes ?? ''
  if (
    typeof rejectionNotes !== 'string' ||
    rejectionNotes.trim().length > MAX_OVERLOOK_NOTES_LENGTH ||
    (value.customerAcceptance === 'No' && !rejectionNotes.trim())
  )
    throw invalid(
      `Explain why the customer did not agree (up to ${MAX_OVERLOOK_NOTES_LENGTH} characters).`,
    )

  return {
    ...report,
    price: value.price,
    customerAcceptance: value.customerAcceptance,
    rejectionNotes:
      value.customerAcceptance === 'No' ? rejectionNotes.trim() : '',
  }
}
