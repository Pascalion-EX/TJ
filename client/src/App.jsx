import PortalApp from './pages/PortalApp.jsx'
import AuthProvider from './components/AuthProvider.jsx'
import { usePathname } from './lib/navigation.js'
import './mobile.css'

function Routes() {
  const path = usePathname()
  if (
    [
      '/',
      '/portal',
      '/admin',
      '/admin/statistics',
      '/mod',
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
      <Routes />
    </AuthProvider>
  )
}
