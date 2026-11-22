import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useCallback, useEffect, useState } from 'react'
import { AuthContext } from '../lib/auth.js'
import { api } from '../lib/api.js'
import { navigate } from '../lib/navigation.js'
import { homePortal } from '../lib/portal.js'

export default function AuthProvider({ children }) {
  useLanguage()

  const [session, setSession] = useState(null)
  const [loginMessage, setLoginMessage] = useState('')
  const [restoring, setRestoring] = useState(true)
  const [signingOut, setSigningOut] = useState(false)
  const [authError, setAuthError] = useState('')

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
      throw new Error('Your account has no portal access. Contact your Admin.')
    setSession({ user })
    setLoginMessage('')
    setAuthError('')
    navigate(path, { replace: true })
  }, [])

  const clearSession = useCallback((message = '') => {
    setSession(null)
    setLoginMessage(message)
    setAuthError('')
    navigate('/', { replace: true })
  }, [])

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
