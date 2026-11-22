import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useAuth } from '../lib/auth.js'
import { usePathname } from '../lib/navigation.js'
import { canAccessPortal, portals } from '../lib/portal.js'
import PortalLink from './PortalLink.jsx'
import Icon from './PortalIcon.jsx'
import LanguageButton from './LanguageButton.jsx'

export default function PortalFrame({ children }) {
  useLanguage()

  const { session, signOut, signingOut } = useAuth()
  const path = usePathname()
  return (
    <div className="admin-shell role-portal">
      <header className="portal-header">
        <PortalLink to="/" className="admin-brand">
          <span className="brand-mark">T</span>TJ
          <span className="brand-divider" />
          {t('Portal')}
        </PortalLink>
        <nav className="portal-navigation" aria-label={t('Portals')}>
          {portals
            .filter((portal) => canAccessPortal(session.user, portal))
            .map((portal) => (
              <PortalLink
                key={portal.path}
                to={portal.path}
                aria-current={path === portal.path ? 'page' : undefined}
              >
                {t(portal.label)}
              </PortalLink>
            ))}
        </nav>
        <LanguageButton />
        <button
          className="text-button"
          disabled={signingOut}
          onClick={() => signOut()}
        >
          <Icon name="logout" />
          {t('Sign out')}
        </button>
      </header>
      {children}
    </div>
  )
}
