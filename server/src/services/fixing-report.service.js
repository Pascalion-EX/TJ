import {
  FIXING_TEXT_FIELDS,
  MAX_FIXING_PARTS,
  MAX_REPORT_AMOUNT,
} from '../../../shared/fixing-report.js'

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 })
}

function text(value, label, maxLength, required = true) {
  if (
    typeof value !== 'string' ||
    value.trim().length > maxLength ||
    (required && !value.trim())
  )
    throw invalid(
      `Provide ${label.toLowerCase()} (up to ${maxLength} characters).`,
    )
  return value.trim()
}

function money(value, label) {
  const input =
    typeof value === 'number'
      ? String(value)
      : typeof value === 'string'
        ? value.trim()
        : ''
  if (
    !/^\d{1,7}(?:\.\d{1,2})?$/.test(input) ||
    Number(input) > MAX_REPORT_AMOUNT
  )
    throw invalid(
      `${label} must be a nonnegative amount with up to two decimal places.`,
    )
  return Number(input)
}

export function validateFixingReport(value) {
  const allowed = [
    ...FIXING_TEXT_FIELDS.map((field) => field.key),
    'parts',
    'amountPaid',
    'notes',
  ]
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw invalid('Complete the Fixing report before finishing this job.')
  const report = Object.fromEntries(
    FIXING_TEXT_FIELDS.map(({ key, label, maxLength }) => [
      key,
      text(value[key], label, maxLength),
    ]),
  )
  const parts = value.parts ?? []
  if (!Array.isArray(parts) || parts.length > MAX_FIXING_PARTS)
    throw invalid(`Provide up to ${MAX_FIXING_PARTS} parts.`)
  report.parts = parts.map((part) => {
    if (
      !part ||
      typeof part !== 'object' ||
      Array.isArray(part) ||
      Object.keys(part).some((key) => !['name', 'price'].includes(key))
    )
      throw invalid('Each part needs a name and price.')
    return {
      name: text(part.name, 'Part name', 140),
      price: money(part.price, 'Part price'),
    }
  })
  report.amountPaid = money(value.amountPaid, 'Amount paid')
  report.notes = text(value.notes ?? '', 'Extra notes', 2000, false)
  return report
}
