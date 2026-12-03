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
import ModeratorCalendar, { AvailabilityPage } from './ModeratorCalendar.jsx'
import AdminPage from './AdminPage.jsx'
import PortalLogin from './PortalLogin.jsx'
import StatisticsPage from './StatisticsPage.jsx'
import EmployeeTasks from './EmployeeTasks.jsx'
import CustomerHandoff from './CustomerHandoff.jsx'
import UserDirectory from './UserDirectory.jsx'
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

  const { session, setSession, clearSession, refreshAccess } = useAuth()
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const userId = session.user._id
  const key = `${portal.path}:${userId}:${attempt}`
  const access = canAccessPortal(session.user, portal)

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
        else {
          if (error.status === 403) void refreshAccess()
          setResult({
            key,
            status: error.status === 403 ? 'denied' : 'error',
            message: error.message,
          })
        }
      })
    return () => controller.abort()
  }, [portal, userId, key, access, setSession, clearSession, refreshAccess])

  if (result?.key !== key) {
    return (
      <div className="admin-shell portal-check">
        <LanguageButton />
        <p role="status">{t('Checking portal access…')}</p>
      </div>
    )
  }
  if (result.status === 'allowed' && access) return children
  const unavailable = result.status === 'error'
  return (
    <PortalFrame>
      <main className="role-portal-content portal-access-message">
        <h1>{unavailable ? t('Portal unavailable') : t('Access denied')}</h1>
        <p className="muted" role="alert">
          {unavailable
            ? t(result.message)
            : t('You do not have permission to open this portal.')}
        </p>
        <div className="portal-message-actions">
          <PortalLink
            className="primary-button"
            to={homePortal(session.user) || '/'}
          >
            {t('Go to my portal')}
          </PortalLink>
          {unavailable && (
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
      ) : ['/admin/statistics', '/statistics'].includes(portal.path) ? (
        <StatisticsPage />
      ) : portal.path === '/admin' ? (
        <AdminPage />
      ) : portal.path === '/mod' ? (
        <PortalFrame>
          <ModeratorCalendar />
        </PortalFrame>
      ) : portal.path === '/availability' ? (
        <PortalFrame>
          <AvailabilityPage />
        </PortalFrame>
      ) : portal.path === '/directory' ? (
        <PortalFrame>
          <UserDirectory />
        </PortalFrame>
      ) : portal.path === '/workspace' ? (
        <PortalFrame>
          <main className="role-portal-content portal-access-message">
            <h1>{t('Workspace')}</h1>
            <p className="muted">
              {t(
                'Your role has no workspace permissions yet. Contact a Director for access.',
              )}
            </p>
          </main>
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
