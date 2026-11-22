import { t, setPageTitle } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import LanguageButton from '../components/LanguageButton.jsx'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import TaskCompletionReport from '../components/TaskCompletionReport.jsx'
import CustomerConfirmation from '../components/CustomerConfirmation.jsx'
import { customerReviewApi } from '../lib/customer-review.js'
import { navigate } from '../lib/navigation.js'
import { useAuth } from '../lib/auth.js'
import {
  CUSTOMER_RATINGS,
  PRICE_FAIRNESS_OPTIONS,
} from '../../../shared/customer-review.js'
import './customer-review.css'

function subscribeLocation(listener) {
  window.addEventListener('hashchange', listener)
  window.addEventListener('popstate', listener)
  return () => {
    window.removeEventListener('hashchange', listener)
    window.removeEventListener('popstate', listener)
  }
}

export default function CustomerReviewPage({ taskId }) {
  useLanguage()

  const { session } = useAuth()
  const location = useSyncExternalStore(
    subscribeLocation,
    () => window.location.href,
  )
  const url = new URL(location)
  const token = url.hash.slice(1)
  const samePhone = url.searchParams.get('samePhone') === '1'
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token)
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [ratings, setRatings] = useState(() =>
    Object.fromEntries(CUSTOMER_RATINGS.map(({ key }) => [key, 0])),
  )
  const [priceFairness, setPriceFairness] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saving = useRef(false)
  const feedbackComplete =
    CUSTOMER_RATINGS.every(({ key }) => ratings[key] > 0) && !!priceFairness
  const key = `${taskId}:${token}:${attempt}`
  useEffect(() => {
    setPageTitle('TJ | Review your service')
    if (!validToken) return
    const controller = new AbortController()
    customerReviewApi(taskId, token, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data })
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setResult({ key, error: failure.message })
      })
    return () => controller.abort()
  }, [taskId, token, validToken, key])

  async function submit(event) {
    event.preventDefault()
    if (saving.current || !feedbackComplete || !confirmed) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      const data = await customerReviewApi(taskId, token, {
        confirm: true,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true, ...ratings, priceFairness }),
      })
      setResult({ key, data })
    } catch (failure) {
      setError(failure.message)
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  const data = result?.key === key ? result.data : null
  const failure = !validToken
    ? 'This review link is incomplete. Please scan the QR code again or ask the employee to use Same phone.'
    : result?.key === key
      ? result.error
      : ''
  return (
    <div className="admin-shell customer-review-shell">
      <header className="customer-review-brand">
        <LanguageButton />
        <span className="brand-mark">T</span>
        <strong>TJ</strong>
        <span>{t('Customer review')}</span>
      </header>
      <main className="customer-review-page">
        <h1>
          {data?.confirmation.confirmedAt
            ? t('Thank you for your feedback')
            : t('Review your service report')}
        </h1>
        {failure ? (
          <section className="customer-review-card">
            <p role="alert">{t(failure)}</p>
            {validToken && (
              <button
                className="primary-button"
                onClick={() => setAttempt((value) => value + 1)}
              >
                {t('Try again')}
              </button>
            )}
          </section>
        ) : !data ? (
          <p role="status">{t('Loading your report…')}</p>
        ) : (
          <>
            <p className="muted">{data.title}</p>
            <div className="customer-review-card customer-report-card">
              <TaskCompletionReport
                report={data.report}
                review={{ taskId, token }}
              />
            </div>
            {data.confirmation.confirmedAt ? (
              <section
                className="customer-review-card"
                aria-label={t('Confirmation received')}
              >
                <CustomerConfirmation confirmation={data.confirmation} />
                <p>{t('Your confirmation and feedback have been saved.')}</p>
              </section>
            ) : (
              <form
                className="customer-review-card customer-rating-form"
                onSubmit={submit}
                aria-busy={busy}
              >
                <fieldset disabled={busy}>
                  <legend>{t('Rate the service')}</legend>
                  {CUSTOMER_RATINGS.map(({ key, label }) => (
                    <fieldset className="customer-rating-question" key={key}>
                      <legend>{t(label)}</legend>
                      <div className="customer-rating-stars">
                        {[1, 2, 3, 4, 5].map((value) => (
                          <label
                            key={value}
                            className={
                              value <= ratings[key] ? 'is-selected' : ''
                            }
                          >
                            <input
                              dir="auto"
                              type="radio"
                              name={key}
                              value={value}
                              required
                              checked={ratings[key] === value}
                              onChange={() =>
                                setRatings((current) => ({
                                  ...current,
                                  [key]: value,
                                }))
                              }
                              aria-label={t('{count} stars', { count: value })}
                            />
                            <span aria-hidden="true">★</span>
                          </label>
                        ))}
                      </div>
                      <p className="muted" role="status">
                        {ratings[key]
                          ? t('{value0} out of 5 stars', {
                              value0: ratings[key],
                            })
                          : t('Choose 1 to 5 stars.')}
                      </p>
                    </fieldset>
                  ))}
                  <fieldset className="customer-rating-question">
                    <legend>{t('Were the prices fair?')}</legend>
                    <div className="customer-price-options">
                      {PRICE_FAIRNESS_OPTIONS.map(({ value, label }) => (
                        <label key={value}>
                          <input
                            dir="auto"
                            type="radio"
                            name="priceFairness"
                            value={value}
                            required
                            checked={priceFairness === value}
                            onChange={() => setPriceFairness(value)}
                          />
                          {t(label)}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <label className="customer-confirm-checkbox">
                    <input
                      dir="auto"
                      type="checkbox"
                      required
                      checked={confirmed}
                      onChange={(event) => setConfirmed(event.target.checked)}
                    />
                    {t(
                      'I have reviewed the filled report above and confirm its details.',
                    )}
                  </label>
                </fieldset>
                {error && (
                  <p className="admin-alert error" role="alert">
                    {t(error)}
                  </p>
                )}
                <button
                  className="primary-button"
                  disabled={busy || !feedbackComplete || !confirmed}
                >
                  {busy
                    ? t('Submitting…')
                    : t('Confirm report and submit feedback')}
                </button>
              </form>
            )}
          </>
        )}
        {samePhone && session && (
          <button
            className="secondary-button customer-return"
            disabled={busy}
            onClick={() => navigate(`/employee/confirmation/${taskId}`)}
          >
            {data?.confirmation.confirmedAt
              ? t('Hand back to employee')
              : t('Back to QR code')}
          </button>
        )}
      </main>
    </div>
  )
}
