import { useEffect, useState } from 'react'
import { roleLabel } from '../../../shared/roles.js'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { setPageTitle, t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'

export default function UserDirectory() {
  useLanguage()
  const { session, clearSession, refreshAccess } = useAuth()
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const roles = session.user.permissions?.visibleRoles?.join(',')
  const key = `${roles}:${attempt}`
  const current = result?.key === key ? result : null

  useEffect(() => setPageTitle('TJ | User directory'), [])
  useEffect(() => {
    const controller = new AbortController()
    api('/portal/users', { signal: controller.signal })
      .then(({ users }) => {
        if (!controller.signal.aborted) setResult({ key, users })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        if (error.status === 401)
          clearSession('Please sign in again to continue.')
        if (error.status === 403) void refreshAccess()
        setResult({ key, error: error.message })
      })
    return () => controller.abort()
  }, [key, clearSession, refreshAccess])

  return (
    <main className="role-portal-content">
      <div className="page-heading">
        <h1>{t('User directory')}</h1>
      </div>
      <section className="users-card" aria-label={t('User directory')}>
        {!current ? (
          <p className="table-empty" role="status">
            {t('Loading users…')}
          </p>
        ) : current.error ? (
          <div className="admin-alert error" role="alert">
            {t(current.error)}
            <button
              type="button"
              className="text-button"
              onClick={() => setAttempt(attempt + 1)}
            >
              {t('Try again')}
            </button>
          </div>
        ) : current.users.length ? (
          <table className="users-table directory-table">
            <thead>
              <tr>
                <th scope="col">{t('Name')}</th>
                <th scope="col">{t('Role')}</th>
              </tr>
            </thead>
            <tbody>
              {current.users.map((user) => (
                <tr key={user._id}>
                  <td>
                    <bdi>{user.publicName}</bdi>
                  </td>
                  <td>
                    <span className="role-badge" data-role={user.role}>
                      {t(roleLabel(user.role))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="table-empty">{t('No users in the allowed roles.')}</p>
        )}
      </section>
    </main>
  )
}
