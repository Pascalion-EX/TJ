import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import TaskCompletionReport from './TaskCompletionReport.jsx'

export default function JobReport({ job, path }) {
  useLanguage()

  const { clearSession, refreshAccess } = useAuth()
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const summary = job.reportSummary
  const key = summary
    ? `${path}:${job.version}:${summary.submittedAt}:${summary.confirmedAt}:${attempt}`
    : ''

  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    api(path, { signal: controller.signal, cache: 'no-store' })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        if (error.status === 401)
          clearSession('Please sign in again to continue.')
        else if (error.status === 403) void refreshAccess()
        setResult({ key, error: error.message })
      })
    return () => controller.abort()
  }, [key, path, clearSession, refreshAccess])

  if (!summary)
    return (
      <TaskCompletionReport
        report={job.completionReport}
        confirmation={job.customerConfirmation}
      />
    )
  if (result?.key !== key)
    return <p role="status">{t('Loading completion report…')}</p>
  if (result.error)
    return (
      <p className="admin-alert error" role="alert">
        {t(result.error)}{' '}
        <button
          type="button"
          className="text-button"
          onClick={() => setAttempt((value) => value + 1)}
        >
          {t('Try again')}
        </button>
      </p>
    )
  return (
    <TaskCompletionReport
      report={result.data.report}
      confirmation={result.data.confirmation}
    />
  )
}
