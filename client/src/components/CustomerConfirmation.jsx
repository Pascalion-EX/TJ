import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { calendarTime } from '../lib/calendar.js'
import {
  CUSTOMER_RATINGS,
  PRICE_FAIRNESS_OPTIONS,
} from '../../../shared/customer-review.js'

export default function CustomerConfirmation({ confirmation }) {
  useLanguage()

  if (!confirmation) return null
  return (
    <section
      className="customer-confirmation-status"
      aria-label={t('Customer confirmation')}
    >
      <h4>{t('Customer confirmation')}</h4>
      {confirmation.confirmedAt ? (
        <>
          <p className="customer-confirmed">
            {t('Confirmed by the customer ·')}{' '}
            {calendarTime(confirmation.confirmedAt).toFormat(
              'd LLL yyyy, HH:mm',
            )}{' '}
            {t('Cairo time')}
          </p>
          <dl className="customer-feedback-results">
            {CUSTOMER_RATINGS.map(({ key, label }) => (
              <div key={key}>
                <dt>{t(label)}</dt>
                <dd
                  className="customer-rating-result"
                  aria-label={
                    confirmation[key]
                      ? t('{label}: {value1} out of 5 stars', {
                          label: t(label),
                          value1: confirmation[key],
                        })
                      : t('{label}: Not recorded', { label: t(label) })
                  }
                >
                  {confirmation[key] ? (
                    <>
                      <span aria-hidden="true">
                        {'★'.repeat(confirmation[key])}
                        {'☆'.repeat(5 - confirmation[key])}
                      </span>
                      <strong>{confirmation[key]}/5</strong>
                    </>
                  ) : (
                    <span className="muted">{t('Not recorded')}</span>
                  )}
                </dd>
              </div>
            ))}
            <div>
              <dt>{t('Price fairness')}</dt>
              <dd>
                {t(
                  PRICE_FAIRNESS_OPTIONS.find(
                    ({ value }) => value === confirmation.priceFairness,
                  )?.label || 'Not recorded',
                )}
              </dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="muted">
          {t('Awaiting customer confirmation and feedback.')}
        </p>
      )}
    </section>
  )
}
