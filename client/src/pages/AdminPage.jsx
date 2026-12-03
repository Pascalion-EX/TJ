import { t, setPageTitle, getLocale } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import LanguageButton from '../components/LanguageButton.jsx'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import PortalLink from '../components/PortalLink.jsx'
import Icon from '../components/PortalIcon.jsx'
import RolePermissions from '../components/RolePermissions.jsx'
import { MAX_EXTRA_PAYMENT_PERCENTAGE } from '../../../shared/job-payment.js'
import {
  hasRole,
  USER_ROLES as roles,
  roleLabel,
} from '../../../shared/roles.js'

const createdDate = (value) =>
  value
    ? new Intl.DateTimeFormat(getLocale(), {
        dateStyle: 'medium',
        timeZone: 'Africa/Cairo',
      }).format(new Date(value))
    : '—'

function Modal({ title, children, onClose, busy }) {
  useLanguage()

  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    const previousFocus = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (previousFocus?.isConnected)
        previousFocus.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className="admin-modal"
      aria-labelledby="modal-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="modal-heading">
        <h2 id="modal-title">{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label={t('Close dialog')}
          onClick={onClose}
          disabled={busy}
        >
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  )
}

function UserForm({ user, currentUserId, busy, error, onSave, onClose }) {
  useLanguage()

  const [values, setValues] = useState({
    publicName: user?.publicName || user?.username || '',
    username: user?.username || '',
    password: '',
    roles: [user?.roles?.[0] || 'Employess'],
    jobsPerMonth: user?.jobsPerMonth ?? 0,
    extraPaymentPercentage: user?.extraPaymentPercentage ?? 0,
  })
  const editing = Boolean(user)
  const update = (event) =>
    setValues({ ...values, [event.target.name]: event.target.value })

  function submit(event) {
    event.preventDefault()
    const data = {
      ...values,
      jobsPerMonth: Number(values.jobsPerMonth),
      extraPaymentPercentage: Number(values.extraPaymentPercentage),
    }
    if (editing && !data.password) delete data.password
    onSave(data)
  }

  return (
    <Modal
      title={editing ? t('Edit user') : t('Create a new user')}
      onClose={onClose}
      busy={busy}
    >
      <p className="muted modal-intro">
        {editing
          ? t('Update this account’s details and access.')
          : t('Add someone to your team and choose their access.')}
      </p>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="user-fields">
          <label>
            {t('Public name')}
            <input
              dir="auto"
              name="publicName"
              value={values.publicName}
              onChange={update}
              required
              maxLength={100}
              placeholder={t('e.g. Alice Smith')}
              autoComplete="name"
              autoFocus
            />
          </label>
          <label>
            {t('Username')}
            <input
              dir="auto"
              name="username"
              value={values.username}
              onChange={update}
              required
              maxLength={100}
              pattern="[^:]+"
              title={t('Username cannot contain a colon')}
              placeholder={t('e.g. alice')}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
          <label>
            {editing ? t('New password') : t('Password')}
            <input
              dir="ltr"
              name="password"
              type="password"
              value={values.password}
              onChange={update}
              required={!editing}
              minLength={8}
              maxLength={128}
              placeholder={
                editing
                  ? t('Leave blank to keep current password')
                  : t('At least 8 characters')
              }
              autoComplete="new-password"
            />
          </label>
          <label>
            {t('Account role')}
            <select
              value={values.roles[0]}
              required
              disabled={user?._id === currentUserId}
              onChange={(event) =>
                setValues({ ...values, roles: [event.target.value] })
              }
            >
              {roles.map((role) => (
                <option key={role} value={role}>
                  {t(roleLabel(role))}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Jobs per month')}
            <input
              name="jobsPerMonth"
              type="number"
              min={0}
              max={Number.MAX_SAFE_INTEGER}
              step={1}
              value={values.jobsPerMonth}
              onChange={update}
              required
            />
          </label>
          <label>
            {t('Extra payment (%)')}
            <input
              name="extraPaymentPercentage"
              type="number"
              min={0}
              max={MAX_EXTRA_PAYMENT_PERCENTAGE}
              step={1}
              value={values.extraPaymentPercentage}
              onChange={update}
              aria-describedby="extra-payment-description"
              required
            />
            <small id="extra-payment-description" className="muted">
              {t(
                'Applied to the base cost of each job above the monthly limit.',
              )}
            </small>
          </label>
        </fieldset>
        {error && (
          <p className="admin-alert error" role="alert">
            {t(error)}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={onClose}
            disabled={busy}
          >
            {t('Cancel')}
          </button>
          <button className="primary-button" disabled={busy}>
            {busy
              ? t('Saving…')
              : editing
                ? t('Save changes')
                : t('Create user')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export default function AdminPage() {
  useLanguage()

  const { session, setSession, signOut, clearSession, signingOut } = useAuth()
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [editor, setEditor] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    setPageTitle('TJ | Director')
  }, [])

  const handleError = useCallback(
    (error, form = false) => {
      if (error.status === 401) {
        clearSession('Your session expired. Please sign in again.')
      } else if (error.status === 403) {
        void signOut('Your access has changed. Please sign in again.')
      } else if (form) setFormError(error.message)
      else setError(error.message)
    },
    [signOut, clearSession],
  )

  useEffect(() => {
    if (!session) return
    const controller = new AbortController()
    api('/admin/users', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(({ users }) => setUsers(users))
      .catch((error) => {
        if (!controller.signal.aborted) handleError(error)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [session, refresh, handleError])

  function refreshUsers() {
    setLoading(true)
    setError('')
    setRefresh((value) => value + 1)
  }

  async function saveUser(data) {
    setBusy(true)
    setFormError('')
    try {
      const { user } = await api(
        editor.user ? `/admin/users/${editor.user._id}` : '/admin/users',
        {
          method: editor.user ? 'PATCH' : 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(data),
        },
      )
      setUsers((users) =>
        editor.user
          ? users.map((item) => (item._id === user._id ? user : item))
          : [user, ...users],
      )
      if (user._id === session.user._id) {
        setLoading(true)
        setSession({ user })
      }
      setNotice(
        editor.user
          ? 'User details updated.'
          : `Account created for ${user.publicName}.`,
      )
      setEditor(null)
    } catch (error) {
      handleError(error, true)
    } finally {
      setBusy(false)
    }
  }

  async function deleteUser() {
    setBusy(true)
    setFormError('')
    try {
      await api(`/admin/users/${deleting._id}`, {
        method: 'DELETE',
      })
      setUsers((users) => users.filter((user) => user._id !== deleting._id))
      setNotice(
        `Account deleted for ${deleting.publicName || deleting.username}.`,
      )
      setDeleting(null)
    } catch (error) {
      handleError(error, true)
    } finally {
      setBusy(false)
    }
  }

  const visibleUsers = users.filter(
    (user) =>
      (role === 'all' || user.roles.includes(role)) &&
      `${user.publicName || ''} ${user.username}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  )
  const stats = [
    {
      label: 'Total users',
      count: users.length,
      icon: 'users',
      description: 'People in your workspace',
    },
    {
      label: 'Directors',
      count: users.filter((user) => hasRole(user)).length,
      icon: 'shield',
      description: 'Managing accounts and access',
    },
    {
      label: 'Moderators',
      count: users.filter((user) => user.roles.includes('Moderator')).length,
      icon: 'shield',
      description: 'Supporting your team',
    },
  ]

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <PortalLink className="admin-brand" to="/">
          <span className="brand-mark">T</span>TJ{' '}
          <span className="workspace-tag">{t('WORKSPACE')}</span>
        </PortalLink>
        <p className="sidebar-caption">{t('MANAGEMENT')}</p>
        <a
          className="sidebar-nav active"
          href="#users-title"
          aria-current="page"
        >
          <Icon name="users" />
          {t('Users')}
          <span>{users.length}</span>
        </a>
        <a className="sidebar-nav" href="#role-permissions">
          <Icon name="shield" />
          {t('Role permissions')}
        </a>
        <PortalLink
          className="sidebar-nav"
          to="/admin/statistics"
          aria-label={t('Activity statistics')}
        >
          <Icon name="chart" />
          {t('Statistics')}
        </PortalLink>
        <PortalLink className="sidebar-nav" to="/mod">
          <Icon name="shield" />
          {t('Moderator portal')}
        </PortalLink>
        <PortalLink className="sidebar-nav" to="/employee">
          <Icon name="users" />
          {t('Employee portal')}
        </PortalLink>
        <div className="sidebar-bottom">
          <div className="access-note">
            <Icon name="shield" />
            <strong>{t('Director access')}</strong>
            <p>{t('You manage who belongs here.')}</p>
          </div>
          <div className="sidebar-person">
            <span className="avatar">
              {(session.user.publicName || session.user.username)
                .slice(0, 1)
                .toUpperCase()}
            </span>
            <div>
              <strong>
                {session.user.publicName || session.user.username}
              </strong>
              <span>{t('Director')}</span>
            </div>
          </div>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar">
          <div>
            <span className="muted">{t('Workspace')}</span>
            <span className="breadcrumb-slash">/</span>
            <strong>{t('Users')}</strong>
          </div>
          <nav className="admin-portal-shortcuts" aria-label={t('Portals')}>
            <a href="#role-permissions">{t('Role permissions')}</a>
            <PortalLink to="/admin/statistics">{t('Statistics')}</PortalLink>
            <PortalLink to="/mod">{t('Moderator portal')}</PortalLink>
            <PortalLink to="/employee">{t('Employee portal')}</PortalLink>
          </nav>
          <LanguageButton />
          <button
            className="text-button"
            onClick={() => signOut()}
            disabled={busy || signingOut}
          >
            <Icon name="logout" />
            {t('Sign out')}
          </button>
        </header>
        <main className="admin-content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">{t('PEOPLE & ACCESS')}</p>
              <h1>
                {t('User management')}
                <span>.</span>
              </h1>
              <p className="muted">
                {t('The right people. The right access. All in one place.')}
              </p>
            </div>
            <button
              className="primary-button"
              disabled={loading}
              onClick={() => {
                setFormError('')
                setEditor({ user: null })
              }}
            >
              <Icon name="plus" />
              {t('Create user')}
            </button>
          </div>
          <section className="stats-grid" aria-label={t('User statistics')}>
            {stats.map((stat) => (
              <div className="stat-card" key={stat.label}>
                <div className="stat-top">
                  <span>{t(stat.label)}</span>
                  <Icon name={stat.icon} />
                </div>
                <strong>{loading ? '—' : stat.count}</strong>
                <p>{t(stat.description)}</p>
              </div>
            ))}
          </section>
          {notice && (
            <div className="admin-alert success" role="status">
              {t(notice)}
              <button
                className="icon-button"
                aria-label={t('Dismiss notification')}
                onClick={() => setNotice('')}
              >
                <Icon name="close" />
              </button>
            </div>
          )}
          {error && (
            <div className="admin-alert error" role="alert">
              {t(error)}
              <button className="text-button" onClick={refreshUsers}>
                {t('Try again')}
              </button>
            </div>
          )}
          <section className="users-card" aria-labelledby="users-title">
            <div className="users-card-heading">
              <div>
                <h2 id="users-title">
                  {t('All users ')}
                  <span className="count-badge">{users.length}</span>
                </h2>
                <p className="muted">
                  {t('Manage profiles, passwords, and account roles.')}
                </p>
              </div>
              <button
                className="icon-button"
                aria-label={t('Refresh users')}
                disabled={loading}
                onClick={refreshUsers}
              >
                <Icon name="refresh" />
              </button>
            </div>
            <div className="table-toolbar">
              <label className="search-field">
                <Icon name="search" />
                <input
                  dir="auto"
                  type="search"
                  aria-label={t('Search users')}
                  placeholder={t('Search by name or username…')}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <label className="role-filter">
                <span>{t('Role')}</span>
                <select
                  value={role}
                  onChange={(event) => setRole(event.target.value)}
                  aria-label={t('Filter by role')}
                >
                  <option value="all">{t('All roles')}</option>
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {t(roleLabel(role))}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="table-scroll">
              <table className="users-table admin-user-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Name')}</th>
                    <th scope="col" className="admin-desktop-column">
                      {t('Username')}
                    </th>
                    <th scope="col" className="admin-desktop-column">
                      {t('Role')}
                    </th>
                    <th scope="col" className="admin-desktop-column">
                      {t('Created')}
                    </th>
                    <th scope="col" className="actions-column">
                      {t('Actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="table-empty" role="status">
                        {t('Loading your team…')}
                      </td>
                    </tr>
                  ) : visibleUsers.length ? (
                    visibleUsers.map((user) => (
                      <tr key={user._id}>
                        <td>
                          <div className="table-person">
                            <span className="avatar">
                              {(user.publicName || user.username)
                                .slice(0, 1)
                                .toUpperCase()}
                            </span>
                            <div className="table-person-info">
                              <strong>
                                {user.publicName || user.username}
                              </strong>
                              <span className="mobile-user-meta">
                                @{user.username}
                              </span>
                              <span className="mobile-user-meta">
                                {user.roles
                                  .map((role) => t(roleLabel(role)))
                                  .join('، ')}
                              </span>
                              <span className="mobile-user-meta">
                                {t('Created ')}
                                {createdDate(user.createdAt)}
                              </span>
                            </div>
                            {user._id === session.user._id && (
                              <span className="you-label">{t('You')}</span>
                            )}
                          </div>
                        </td>
                        <td className="username-cell admin-desktop-column">
                          @{user.username}
                        </td>
                        <td className="admin-desktop-column">
                          <div className="role-badges">
                            {user.roles.map((role) => (
                              <span
                                key={role}
                                className="role-badge"
                                data-role={role}
                              >
                                {t(roleLabel(role))}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="date-cell admin-desktop-column">
                          {createdDate(user.createdAt)}
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              className="text-button"
                              aria-label={t('Edit {username}', {
                                username: user.username,
                              })}
                              onClick={() => {
                                setFormError('')
                                setEditor({ user })
                              }}
                            >
                              <Icon name="edit" />
                              {t('Edit')}
                            </button>
                            <button
                              className="text-button danger-text"
                              disabled={user._id === session.user._id}
                              title={
                                user._id === session.user._id
                                  ? t(
                                      'You cannot delete your own Director account',
                                    )
                                  : undefined
                              }
                              aria-label={t('Delete {username}', {
                                username: user.username,
                              })}
                              onClick={() => {
                                setFormError('')
                                setDeleting(user)
                              }}
                            >
                              {t('Delete')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="table-empty">
                        {query || role !== 'all'
                          ? t('No users match your search.')
                          : t(
                              'No users yet. Create an account to get started.',
                            )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="table-footer">
              <span>
                {loading
                  ? t('Loading…')
                  : t('Showing {length} of {length1} users', {
                      length: visibleUsers.length,
                      length1: users.length,
                    })}
              </span>
              <span>
                <span className="status-dot" />
                {t('Director-managed accounts')}
              </span>
            </div>
          </section>
          <RolePermissions onAccessError={handleError} />
          <p className="admin-footnote">
            <Icon name="shield" />
            {t('Only Directors can create and manage accounts.')}
          </p>
        </main>
      </div>
      {editor && (
        <UserForm
          key={editor.user?._id || 'new'}
          user={editor.user}
          currentUserId={session.user._id}
          busy={busy}
          error={formError}
          onSave={saveUser}
          onClose={() => setEditor(null)}
        />
      )}
      {deleting && (
        <Modal
          title={t('Delete this user?')}
          onClose={() => setDeleting(null)}
          busy={busy}
        >
          <p className="delete-description">
            {t('This will permanently delete the account for')}{' '}
            <strong>{deleting.publicName || deleting.username}</strong> (@
            {deleting.username}).
          </p>
          {formError && (
            <p className="admin-alert error" role="alert">
              {t(formError)}
            </p>
          )}
          <div className="modal-actions">
            <button
              className="secondary-button"
              onClick={() => setDeleting(null)}
              disabled={busy}
            >
              {t('Cancel')}
            </button>
            <button
              className="danger-button"
              onClick={deleteUser}
              disabled={busy}
            >
              {busy ? t('Deleting…') : t('Delete user')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
