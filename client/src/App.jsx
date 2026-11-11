import PortalApp from './pages/PortalApp.jsx'
import AuthProvider from './components/AuthProvider.jsx'
import EmployeeWorkProvider from './components/EmployeeWorkProvider.jsx'
import ActiveJob from './pages/ActiveJob.jsx'
import { useEmployeeWork } from './lib/employee-work.js'
import { useAuth } from './lib/auth.js'
import { usePathname } from './lib/navigation.js'
import './mobile.css'

function Routes() {
  const path = usePathname()
  const { signOut, signingOut } = useAuth()
  const { enabled, loading, activeTask, error, refresh } = useEmployeeWork()
  if (enabled) {
    if (loading)
      return (
        <div className="admin-shell portal-check">
          <p role="status">Restoring your job status…</p>
        </div>
      )
    if (activeTask) return <ActiveJob key={activeTask._id} />
    if (error)
      return (
        <div className="admin-shell work-access-state">
          <div>
            <h1>Job status unavailable</h1>
            <p role="alert" className="muted">
              {error}
            </p>
            <button className="primary-button" onClick={refresh}>
              Try again
            </button>
            <button
              className="secondary-button"
              disabled={signingOut}
              onClick={() => signOut()}
            >
              Sign out
            </button>
          </div>
        </div>
      )
  }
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
      <div>
        <h1>Page not found</h1>
        <a href="/">Return to Portal</a>
      </div>
    </main>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <EmployeeWorkProvider>
        <Routes />
      </EmployeeWorkProvider>
    </AuthProvider>
  )
}
