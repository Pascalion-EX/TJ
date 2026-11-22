import { t, setPageTitle } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { navigate } from '../lib/navigation.js'
import { useEmployeeWork } from '../lib/employee-work.js'
import CustomerConfirmation from '../components/CustomerConfirmation.jsx'
import './customer-review.css'

export default function CustomerHandoff({ taskId }) {
  useLanguage()

  const { tasks } = useEmployeeWork()
  const { clearSession } = useAuth()
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState('')
  const key = `${taskId}:${attempt}`
  useEffect(() => {
    setPageTitle('TJ | Customer confirmation')
    const controller = new AbortController()
    api(`/employee/tasks/${taskId}/customer-link`, {
      method: 'POST',
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        if (error.status === 401)
          clearSession('Please sign in again to continue.')
        else setResult({ key, error: error.message })
      })
    return () => controller.abort()
  }, [taskId, key, clearSession])
  const task = tasks.find((item) => item._id === taskId)
  const data = result?.key === key ? result.data : null
  const confirmation = task?.customerConfirmation?.confirmedAt
    ? task.customerConfirmation
    : data?.confirmation
  const url = data ? new URL(data.path, window.location.origin).href : ''

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setNotice('Customer link copied.')
    } catch {
      setNotice('Copy is unavailable. Use Same phone to open the report here.')
    }
  }

  return (
    <main className="customer-handoff">
      <p className="eyebrow">
        {task?.type
          ? t('{value0} REPORT SUBMITTED', { value0: t(task.type) })
          : t('REPORT SUBMITTED')}
      </p>
      <h1>
        {confirmation?.confirmedAt
          ? t('Customer confirmed')
          : t('Customer confirmation')}
      </h1>
      {result?.key !== key ? (
        <p role="status">{t('Preparing the customer QR code…')}</p>
      ) : result.error ? (
        <div className="customer-review-card">
          <p role="alert">{t(result.error)}</p>
          <button
            className="primary-button"
            onClick={() => setAttempt((value) => value + 1)}
          >
            {t('Try again')}
          </button>
        </div>
      ) : (
        <section
          className="customer-review-card customer-qr-card"
          aria-label={t('Customer QR code')}
        >
          <h2>{data.title}</h2>
          <CustomerConfirmation confirmation={confirmation} />
          {!confirmation?.confirmedAt && (
            <>
              <p>
                {t(
                  'Ask the customer to scan this code to review the filled report, confirm its details, rate the service, and say whether the prices were fair.',
                )}
              </p>
              <div className="customer-qr">
                <QRCodeSVG
                  value={url}
                  size={280}
                  level="M"
                  marginSize={4}
                  title={t('Scan to review and confirm this job')}
                />
              </div>
              <p className="muted">
                {t(
                  'If scanning does not work, hand this phone to the customer.',
                )}
              </p>
              <div className="customer-review-actions">
                <button
                  className="primary-button"
                  onClick={() =>
                    navigate(data.path.replace('#', '?samePhone=1#'))
                  }
                >
                  {t('Same phone')}
                </button>
                <button className="secondary-button" onClick={copyLink}>
                  {t('Copy customer link')}
                </button>
              </div>
              {notice && <p role="status">{t(notice)}</p>}
            </>
          )}
        </section>
      )}
      <button
        className="text-button customer-return"
        onClick={() => navigate('/employee')}
      >
        {t('Back to tasks')}
      </button>
    </main>
  )
}
