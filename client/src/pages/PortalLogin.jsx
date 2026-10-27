import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth.js'
import Icon from '../components/PortalIcon.jsx'

export default function PortalLogin() {
  const { signIn, loginMessage: message } = useAuth()
  useEffect(() => {
    document.title = 'TJ | Portal'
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
        <a href="/" className="admin-brand">
          <span className="brand-mark">T</span>TJ
          <span className="brand-divider" />
          Portal
        </a>
        <div className="login-story-content">
          <span className="eyebrow">YOUR TEAM, CONNECTED</span>
          <h1>
            A place for
            <br />
            every person.
          </h1>
          <p>Your workspace starts here. Sign in to access your portal.</p>
          <div className="login-decoration" aria-hidden="true">
            <Icon name="users" />
            <span className="decoration-orbit" />
            <span className="decoration-dot" />
          </div>
        </div>
        <p className="login-footer">One workspace. The right people.</p>
      </section>
      <section className="login-panel">
        <div className="login-form-wrap">
          <span className="login-symbol">
            <Icon name="shield" />
          </span>
          <p className="eyebrow">PORTAL</p>
          <h2>Welcome back.</h2>
          <p className="muted">Sign in to continue to your workspace.</p>
          <form onSubmit={submit} className="login-form">
            <fieldset disabled={busy} className="user-fields">
              <label>
                Username
                <input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                  maxLength={100}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  placeholder="Enter your username"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  maxLength={128}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                />
              </label>
            </fieldset>
            {(error || message) && (
              <p className="admin-alert error" role="alert">
                {error || message}
              </p>
            )}
            <button className="primary-button login-submit" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
              <span aria-hidden="true">→</span>
            </button>
          </form>
          <p className="login-note">
            <Icon name="shield" />
            Accounts are created by an administrator.
            <br />
            Contact your Admin if you need access.
          </p>
        </div>
      </section>
    </main>
  )
}
