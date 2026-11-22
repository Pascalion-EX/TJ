import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import LanguageButton from '../components/LanguageButton.jsx'
import { useEffect, useState, lazy, Suspense } from 'react'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { navigate } from '../lib/navigation.js'
import { canAccessPortal, homePortal, portals } from '../lib/portal.js'
import PortalLink from '../components/PortalLink.jsx'
import PortalFrame from '../components/PortalFrame.jsx'
import ModeratorCalendar from './ModeratorCalendar.jsx'
import AdminPage from './AdminPage.jsx'
import PortalLogin from './PortalLogin.jsx'
import StatisticsPage from './StatisticsPage.jsx'
import EmployeeTasks from './EmployeeTasks.jsx'
import CustomerHandoff from './CustomerHandoff.jsx'
import './admin.css'
const TrackingPage = lazy(() => import('./TrackingPage.jsx'))

function Redirect({ to }) {
  useLanguage()

  useEffect(() => {
    navigate(to, { replace: true })
  }, [to])
  return null
}

function ProtectedPortal({ portal, children }) {
  useLanguage()

  const { session, setSession, clearSession } = useAuth()
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const userId = session.user._id
  const key = `${portal.path}:${userId}:${attempt}`

  useEffect(() => {
    const controller = new AbortController()
    api(portal.endpoint, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(({ user }) => {
        if (controller.signal.aborted) return
        setSession((current) =>
          current?.user._id === userId ? { user } : current,
        )
        setResult({
          key,
          status: canAccessPortal(user, portal) ? 'allowed' : 'denied',
        })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        if (error.status === 401)
          clearSession('Please sign in again to continue.')
        else
          setResult({
            key,
            status: error.status === 403 ? 'denied' : 'error',
            message: error.message,
          })
      })
    return () => controller.abort()
  }, [portal, userId, key, setSession, clearSession])

  if (result?.key !== key) {
    return (
      <div className="admin-shell portal-check">
        <LanguageButton />
        <p role="status">{t('Checking portal access…')}</p>
      </div>
    )
  }
  if (result.status === 'allowed') return children
  return (
    <PortalFrame>
      <main className="role-portal-content portal-access-message">
        <h1>
          {result.status === 'denied'
            ? t('Access denied')
            : t('Portal unavailable')}
        </h1>
        <p className="muted" role="alert">
          {result.status === 'denied'
            ? t('You do not have permission to open this portal.')
            : t(result.message)}
        </p>
        <div className="portal-message-actions">
          <PortalLink
            className="primary-button"
            to={homePortal(session.user) || '/'}
          >
            {t('Go to my portal')}
          </PortalLink>
          {result.status === 'error' && (
            <button
              className="secondary-button"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t('Try again')}
            </button>
          )}
        </div>
      </main>
    </PortalFrame>
  )
}

export default function PortalApp({ path, completionTaskId }) {
  useLanguage()

  const { session, restoring } = useAuth()
  if (restoring)
    return (
      <div className="admin-shell portal-check">
        <LanguageButton />
        <p role="status">{t('Restoring your session…')}</p>
      </div>
    )
  if (path === '/portal') return <Redirect to="/" />
  if (path === '/')
    return session ? (
      <Redirect to={homePortal(session.user) || '/'} />
    ) : (
      <PortalLogin />
    )
  if (!session) return <Redirect to="/" />
  const portal = portals.find((portal) => portal.path === path)
  return (
    <ProtectedPortal key={portal.path} portal={portal}>
      {portal.path === '/mod/tracking' ? (
        <PortalFrame>
          <Suspense fallback={<p role="status">{t('Loading tracking…')}</p>}>
            <TrackingPage />
          </Suspense>
        </PortalFrame>
      ) : portal.path === '/admin/statistics' ? (
        <StatisticsPage />
      ) : portal.role === 'Admin' ? (
        <AdminPage />
      ) : portal.role === 'Moderator' ? (
        <PortalFrame>
          <ModeratorCalendar />
        </PortalFrame>
      ) : (
        <PortalFrame>
          {completionTaskId ? (
            <CustomerHandoff key={completionTaskId} taskId={completionTaskId} />
          ) : (
            <EmployeeTasks />
          )}
        </PortalFrame>
      )}
    </ProtectedPortal>
  )
}
