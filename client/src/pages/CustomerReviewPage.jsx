import { formatNumber, t, setPageTitle } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { jobTitleLabel } from '../lib/calendar.js'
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
  const [invalidField, setInvalidField] = useState('')
  const saving = useRef(false)
  const pageHeading = useRef(null)
  const feedbackHeading = useRef(null)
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
    if (saving.current) return
    setError('')
    const missing =
      CUSTOMER_RATINGS.find(({ key }) => !ratings[key])?.key ||
      (!priceFairness && 'priceFairness') ||
      (!confirmed && 'confirmed')
    if (missing) {
      setInvalidField(missing)
      event.currentTarget.querySelector(`input[name="${missing}"]`)?.focus()
      return
    }
    setInvalidField('')
    saving.current = true
    setBusy(true)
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
  const received = Boolean(data?.confirmation.confirmedAt)
  const canReturn = samePhone && session
  const failure = !validToken
    ? 'This review link is incomplete. Scan the QR code again or ask the employee to open the report for you.'
    : result?.key === key
      ? result.error
      : ''
  useEffect(() => {
    if (received) pageHeading.current?.focus()
  }, [received])

  function returnToHandoff() {
    navigate(`/employee/confirmation/${taskId}`)
  }

  return (
    <div className="admin-shell customer-review-shell">
      <header className="customer-review-brand">
        <LanguageButton />
        <span className="brand-mark">T</span>
        <strong>TJ</strong>
        <span>{t('Customer review')}</span>
      </header>
      <main className="customer-review-page">
        <h1 ref={pageHeading} tabIndex={-1}>
          {received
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
            <p className="customer-job-title" dir="auto">
              {jobTitleLabel(data.title)}
            </p>
            {received ? (
              <section
                className="customer-review-card"
                aria-label={t('Confirmation received')}
              >
                <p>{t('Your confirmation and feedback have been saved.')}</p>
                {canReturn && (
                  <button
                    className="primary-button customer-return"
                    onClick={returnToHandoff}
                  >
                    {t('Hand back to employee')}
                  </button>
                )}
                <CustomerConfirmation confirmation={data.confirmation} />
              </section>
            ) : (
              <div className="customer-review-guide">
                <p>
                  {t(
                    'Check the job details, then answer three rating questions and one pricing question to confirm.',
                  )}
                </p>
                <button
                  className="secondary-button"
                  onClick={() => {
                    feedbackHeading.current?.focus({ preventScroll: true })
                    feedbackHeading.current?.scrollIntoView({ block: 'start' })
                  }}
                >
                  {t('Go to feedback')}
                </button>
              </div>
            )}
            <div className="customer-review-card customer-report-card">
              <TaskCompletionReport
                report={data.report}
                review={{ taskId, token }}
              />
            </div>
            {!received && (
              <form
                className="customer-review-card customer-rating-form"
                onSubmit={submit}
                noValidate
                aria-busy={busy}
              >
                <h2 ref={feedbackHeading} tabIndex={-1}>
                  {t('Rate the service')}
                </h2>
                <fieldset disabled={busy}>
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
                              aria-invalid={invalidField === key || undefined}
                              aria-describedby={
                                invalidField === key
                                  ? `${key}-error`
                                  : undefined
                              }
                              onChange={() => {
                                setRatings((current) => ({
                                  ...current,
                                  [key]: value,
                                }))
                                if (invalidField === key) setInvalidField('')
                              }}
                              aria-label={t('{value0} out of 5 stars', {
                                value0: formatNumber(value),
                              })}
                            />
                            <span aria-hidden="true">★</span>
                          </label>
                        ))}
                      </div>
                      {invalidField === key ? (
                        <p
                          id={`${key}-error`}
                          className="customer-field-error"
                          role="alert"
                        >
                          {t('Choose a rating from 1 to 5.')}
                        </p>
                      ) : ratings[key] ? (
                        <p className="customer-rating-value" role="status">
                          {t('{value0} out of 5 stars', {
                            value0: formatNumber(ratings[key]),
                          })}
                        </p>
                      ) : null}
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
                            aria-invalid={
                              invalidField === 'priceFairness' || undefined
                            }
                            aria-describedby={
                              invalidField === 'priceFairness'
                                ? 'price-fairness-error'
                                : undefined
                            }
                            onChange={() => {
                              setPriceFairness(value)
                              if (invalidField === 'priceFairness')
                                setInvalidField('')
                            }}
                          />
                          {t(label)}
                        </label>
                      ))}
                    </div>
                    {invalidField === 'priceFairness' && (
                      <p
                        id="price-fairness-error"
                        className="customer-field-error"
                        role="alert"
                      >
                        {t('Choose whether the prices were fair.')}
                      </p>
                    )}
                  </fieldset>
                  <p
                    className="customer-confirm-help"
                    id="customer-confirm-help"
                  >
                    {t(
                      'If a detail is wrong, show it to the technician before you confirm.',
                    )}
                  </p>
                  <label className="customer-confirm-checkbox">
                    <input
                      dir="auto"
                      type="checkbox"
                      name="confirmed"
                      required
                      checked={confirmed}
                      aria-invalid={invalidField === 'confirmed' || undefined}
                      aria-describedby={
                        invalidField === 'confirmed'
                          ? 'customer-confirm-help customer-confirm-error'
                          : 'customer-confirm-help'
                      }
                      onChange={(event) => {
                        setConfirmed(event.target.checked)
                        if (invalidField === 'confirmed') setInvalidField('')
                      }}
                    />
                    {t('I confirm the details in this report.')}
                  </label>
                  {invalidField === 'confirmed' && (
                    <p
                      id="customer-confirm-error"
                      className="customer-field-error"
                      role="alert"
                    >
                      {t('Check the box to confirm the report details.')}
                    </p>
                  )}
                </fieldset>
                {error && (
                  <p className="admin-alert error" role="alert">
                    {t(error)}
                  </p>
                )}
                <button className="primary-button" disabled={busy}>
                  {busy
                    ? t('Submitting…')
                    : t('Confirm report and submit feedback')}
                </button>
              </form>
            )}
          </>
        )}
        {canReturn && !received && (
          <button
            className="secondary-button customer-return"
            disabled={busy}
            onClick={returnToHandoff}
          >
            {t('Back to QR code')}
          </button>
        )}
      </main>
    </div>
  )
}
