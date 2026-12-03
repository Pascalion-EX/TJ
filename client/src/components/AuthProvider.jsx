import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AuthContext } from '../lib/auth.js'
import { api } from '../lib/api.js'
import { navigate } from '../lib/navigation.js'
import { homePortal } from '../lib/portal.js'
import { accountRole, DIRECTOR_ROLE } from '../../../shared/roles.js'

export default function AuthProvider({ children }) {
  useLanguage()

  const [session, setSession] = useState(null)
  const [loginMessage, setLoginMessage] = useState('')
  const [restoring, setRestoring] = useState(true)
  const [signingOut, setSigningOut] = useState(false)
  const [authError, setAuthError] = useState('')
  const accessRequest = useRef(null)
  const userId = session?.user._id
  const role = accountRole(session?.user)

  useEffect(() => {
    const controller = new AbortController()
    api('/auth/me', { signal: controller.signal, cache: 'no-store' })
      .then(({ user }) => {
        if (!controller.signal.aborted) setSession({ user })
      })
      .catch((error) => {
        if (!controller.signal.aborted && error.status !== 401)
          setLoginMessage(error.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setRestoring(false)
      })
    return () => controller.abort()
  }, [])

  const signIn = useCallback(async (credentials) => {
    const { user } = await api('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials),
    })
    const path = homePortal(user)
    if (!path)
      throw new Error(
        'Your account has no portal access. Contact your Director.',
      )
    setSession({ user })
    setLoginMessage('')
    setAuthError('')
    navigate(path, { replace: true })
  }, [])

  const clearSession = useCallback((message = '') => {
    accessRequest.current?.abort()
    setSession(null)
    setLoginMessage(message)
    setAuthError('')
    navigate('/', { replace: true })
  }, [])

  const refreshAccess = useCallback(async () => {
    if (!userId) return
    accessRequest.current?.abort()
    const controller = new AbortController()
    accessRequest.current = controller
    try {
      const { user } = await api('/auth/me', { signal: controller.signal })
      if (!controller.signal.aborted)
        setSession((current) =>
          current?.user._id === user._id &&
          JSON.stringify(current.user) !== JSON.stringify(user)
            ? { user }
            : current,
        )
    } catch (error) {
      if (!controller.signal.aborted && [401, 403].includes(error.status))
        clearSession(error.message)
    }
  }, [userId, clearSession])

  useEffect(() => {
    if (!userId || role === DIRECTOR_ROLE) return
    const update = () => {
      if (document.visibilityState === 'visible') void refreshAccess()
    }
    const timer = window.setInterval(update, 15000)
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      accessRequest.current?.abort()
      clearInterval(timer)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [userId, role, refreshAccess])

  const signOut = useCallback(
    async (message = '') => {
      setSigningOut(true)
      setAuthError('')
      try {
        await api('/auth/logout', { method: 'POST' })
        clearSession(message)
      } catch {
        setAuthError('Could not sign out. Please try again.')
      } finally {
        setSigningOut(false)
      }
    },
    [clearSession],
  )

  return (
    <AuthContext.Provider
      value={{
        session,
        setSession,
        restoring,
        signingOut,
        signIn,
        signOut,
        clearSession,
        refreshAccess,
        loginMessage,
      }}
    >
      {authError && (
        <p className="portal-auth-error" role="alert">
          {t(authError)}
        </p>
      )}
      {children}
    </AuthContext.Provider>
  )
}
