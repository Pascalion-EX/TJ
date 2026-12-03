export const MAX_JOB_COST = 9_999_999.99
export const MAX_EXTRA_PAYMENT_PERCENTAGE = 100

export function isJobCost(value) {
  return (
    typeof value === 'number' &&
    value <= MAX_JOB_COST &&
    /^\d+(?:\.\d{1,2})?$/.test(String(value))
  )
}

export function calculateJobPayment(baseCost, extraPaymentPercentage) {
  const baseCents = Math.round(baseCost * 100)
  const extraCents = Math.round((baseCents * extraPaymentPercentage) / 100)
  return {
    baseCost,
    extraPaymentPercentage,
    extraPayment: extraCents / 100,
    totalPayment: (baseCents + extraCents) / 100,
  }
}
