import { t } from './lib/language.js'
import { useLanguage } from './lib/use-language.js'
import LanguageButton from './components/LanguageButton.jsx'
import PortalApp from './pages/PortalApp.jsx'
import AuthProvider from './components/AuthProvider.jsx'
import EmployeeWorkProvider from './components/EmployeeWorkProvider.jsx'
import ActiveJob from './pages/ActiveJob.jsx'
import CustomerReviewPage from './pages/CustomerReviewPage.jsx'
import {
  customerHandoffTaskId,
  customerReviewTaskId,
} from './lib/customer-review.js'
import { useEmployeeWork } from './lib/employee-work.js'
import { useAuth } from './lib/auth.js'
import { usePathname } from './lib/navigation.js'
import './mobile.css'

function Routes() {
  useLanguage()

  const path = usePathname()
  const { signOut, signingOut } = useAuth()
  const { enabled, loading, activeTask, error, refresh } = useEmployeeWork()
  const customerTaskId = customerReviewTaskId(path)
  if (customerTaskId)
    return <CustomerReviewPage key={customerTaskId} taskId={customerTaskId} />
  if (enabled) {
    if (loading)
      return (
        <div className="admin-shell portal-check">
          <LanguageButton />
          <p role="status">{t('Restoring your job status…')}</p>
        </div>
      )
    if (activeTask) return <ActiveJob key={activeTask._id} />
    if (error)
      return (
        <div className="admin-shell work-access-state">
          <LanguageButton />
          <div>
            <h1>{t('Job status unavailable')}</h1>
            <p role="alert" className="muted">
              {t(error)}
            </p>
            <button className="primary-button" onClick={refresh}>
              {t('Try again')}
            </button>
            <button
              className="secondary-button"
              disabled={signingOut}
              onClick={() => signOut()}
            >
              {t('Sign out')}
            </button>
          </div>
        </div>
      )
  }
  const handoffTaskId = customerHandoffTaskId(path)
  if (handoffTaskId)
    return <PortalApp path="/employee" completionTaskId={handoffTaskId} />
  if (
    [
      '/',
      '/portal',
      '/admin',
      '/admin/statistics',
      '/mod',
      '/mod/tracking',
      '/employee',
    ].includes(path)
  ) {
    return <PortalApp path={path} />
  }
  return (
    <main className="admin-shell portal-check">
      <LanguageButton />
      <div>
        <h1>{t('Page not found')}</h1>
        <a href="/">{t('Return to Portal')}</a>
      </div>
    </main>
  )
}

export default function App() {
  useLanguage()

  return (
    <AuthProvider>
      <EmployeeWorkProvider>
        <Routes />
      </EmployeeWorkProvider>
    </AuthProvider>
  )
}
