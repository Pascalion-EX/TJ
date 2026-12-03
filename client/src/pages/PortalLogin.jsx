import { t, setPageTitle } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth.js'
import Icon from '../components/PortalIcon.jsx'
import LanguageButton from '../components/LanguageButton.jsx'

export default function PortalLogin() {
  useLanguage()

  const { signIn, loginMessage: message } = useAuth()
  useEffect(() => {
    setPageTitle('TJ | Portal')
  }, [])
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const credentials = { username: username.trim(), password }
      await signIn(credentials)
      setPassword('')
    } catch (error) {
      setError(
        error.status === 401
          ? 'The username or password is incorrect.'
          : error.message,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="admin-login">
      <section className="login-story">
        <header className="login-language-header">
          <LanguageButton />
        </header>
        <a href="/" className="admin-brand">
          <span className="brand-mark">T</span>TJ
          <span className="brand-divider" />
          {t('Portal')}
        </a>
        <div className="login-story-content">
          <div className="login-decoration" aria-hidden="true">
            <Icon name="users" />
            <span className="decoration-orbit" />
            <span className="decoration-dot" />
          </div>
        </div>
        <p className="login-footer">{t('One workspace. The right people.')}</p>
      </section>
      <section className="login-panel">
        <div className="login-form-wrap">
          <span className="login-symbol">
            <Icon name="shield" />
          </span>
          <p className="eyebrow">{t('PORTAL')}</p>
          <h2>{t('Welcome back.')}</h2>
          <p className="muted">{t('Sign in to continue to your workspace.')}</p>
          <form onSubmit={submit} className="login-form">
            <fieldset disabled={busy} className="user-fields">
              <label>
                {t('Username')}
                <input
                  dir="auto"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                  maxLength={100}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={t('Enter your username')}
                />
              </label>
              <label>
                {t('Password')}
                <input
                  dir="ltr"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  maxLength={128}
                  autoComplete="current-password"
                  placeholder={t('Enter your password')}
                />
              </label>
            </fieldset>
            {(error || message) && (
              <p className="admin-alert error" role="alert">
                {t(error) || t(message)}
              </p>
            )}
            <button className="primary-button login-submit" disabled={busy}>
              {busy ? t('Signing in…') : t('Sign in')}
              <span aria-hidden="true">→</span>
            </button>
          </form>
          <p className="login-note">
            <Icon name="shield" />
            {t('Accounts are created by an administrator.')}
            <br />
            {t('Contact your Director if you need access.')}
          </p>
        </div>
      </section>
    </main>
  )
}
