export const FIXING_TEXT_FIELDS = Object.freeze([
  { key: 'customerName', label: 'Customer name', maxLength: 140 },
  { key: 'address', label: 'Address', maxLength: 500, multiline: true },
  { key: 'deviceType', label: 'Type of device', maxLength: 100 },
  { key: 'horsepower', label: 'Horsepower', maxLength: 50 },
  { key: 'model', label: 'Model', maxLength: 140 },
  {
    key: 'deviceStatus',
    label: 'Device status after fixing',
    maxLength: 1000,
    multiline: true,
  },
])

export const MAX_FIXING_PARTS = 25
export const MAX_REPORT_AMOUNT = 9999999.99
export const MAX_PHOTOS_PER_STAGE = 3
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024
export const PHOTO_STAGES = Object.freeze(['before', 'after'])

export function partsTotal(parts) {
  return (
    parts.reduce(
      (total, part) => total + Math.round(Number(part.price || 0) * 100),
      0,
    ) / 100
  )
}
