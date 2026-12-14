import { t, setPageTitle } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { jobTitleLabel } from '../lib/calendar.js'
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
  const task = tasks.find((item) => item._id === taskId)
  const key = `${taskId}:${attempt}:${task?.reportSummary?.confirmedAt || ''}`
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
      setNotice(
        'The link could not be copied. You can open the report on this phone.',
      )
    }
  }

  return (
    <main className="customer-handoff">
      <h1>
        {confirmation?.confirmedAt
          ? t('Customer confirmed')
          : t('Share the service report')}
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
          className="customer-review-card"
          aria-labelledby="customer-handoff-job"
        >
          <h2 id="customer-handoff-job" dir="auto">
            {jobTitleLabel(data.title)}
          </h2>
          {confirmation?.confirmedAt ? (
            <CustomerConfirmation confirmation={confirmation} />
          ) : (
            <div className="customer-share">
              <div>
                <p className="customer-share-status">
                  {t('Report submitted. Waiting for customer confirmation.')}
                </p>
                <p>
                  {t(
                    'Ask the customer to scan the code, or open the report here and hand them this phone.',
                  )}
                </p>
                <div className="customer-review-actions">
                  <button
                    className="primary-button"
                    onClick={() =>
                      navigate(data.path.replace('#', '?samePhone=1#'))
                    }
                  >
                    {t('Open on this phone')}
                  </button>
                  <button className="secondary-button" onClick={copyLink}>
                    {t('Copy customer link')}
                  </button>
                </div>
                {notice && <p role="status">{t(notice)}</p>}
              </div>
              <div className="customer-qr">
                <QRCodeSVG
                  value={url}
                  size={280}
                  level="M"
                  marginSize={4}
                  title={t('Scan to review and confirm this job')}
                />
              </div>
            </div>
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
