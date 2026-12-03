import { t, setPageTitle, formatNumber } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useEffect, useRef, useState } from 'react'
import PortalFrame from '../components/PortalFrame.jsx'
import PortalModal from '../components/PortalModal.jsx'
import Icon from '../components/PortalIcon.jsx'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { calendarTime } from '../lib/calendar.js'
import { USER_ROLES, hasRole, roleLabel } from '../../../shared/roles.js'
import './statistics.css'

const number = (value) => formatNumber(value)
const timeLabel = (value) => calendarTime(value).toFormat('d LLL yyyy, HH:mm')

function period(days = 30) {
  const today = calendarTime()
  return {
    from: today.minus({ days: days - 1 }).toISODate(),
    to: today.toISODate(),
    role: 'all',
    page: 1,
    userId: '',
  }
}

function RoleBadge({ role }) {
  useLanguage()

  return (
    <span className="role-badge" data-role={role}>
      {t(roleLabel(role))}
    </span>
  )
}

function DailyActivity({ daily }) {
  useLanguage()

  const [selected, setSelected] = useState('')
  const peak = daily.reduce((best, day) =>
    day.count > best.count ? day : best,
  )
  const current = daily.find((day) => day.date === selected) || peak
  const maximum = Math.max(1, peak.count)
  return (
    <section className="users-card" aria-labelledby="daily-title">
      <div className="users-card-heading">
        <div>
          <h2 id="daily-title">{t('Activity over time')}</h2>
          <p className="muted">
            {t('Select a day to see its total. All times are Cairo.')}
          </p>
        </div>
        <Icon name="chart" className="statistics-heading-icon" />
      </div>
      <div className="statistics-chart-scroll">
        <div
          className="statistics-chart"
          style={{ minWidth: daily.length * 8 }}
        >
          {daily.map((day) => (
            <button
              type="button"
              key={day.date}
              className="statistics-chart-day"
              aria-label={t('{date}: {value1} actions', {
                date: day.date,
                value1: number(day.count),
              })}
              aria-pressed={current.date === day.date}
              title={t('{date}: {value1} actions', {
                date: day.date,
                value1: number(day.count),
              })}
              onClick={() => setSelected(day.date)}
            >
              <span style={{ height: `${(day.count / maximum) * 100}%` }} />
            </button>
          ))}
        </div>
      </div>
      <div className="statistics-chart-axis">
        <span>{calendarTime(daily[0].date).toFormat('d LLL')}</span>
        <span>{calendarTime(daily.at(-1).date).toFormat('d LLL')}</span>
      </div>
      <p className="statistics-chart-caption" aria-live="polite">
        <strong>
          {number(current.count)}
          {t(' actions')}
        </strong>
        {t(' on ')}
        {calendarTime(current.date).toFormat('d LLL yyyy')}
      </p>
    </section>
  )
}

function Breakdown({ title, items }) {
  useLanguage()

  const total = items.reduce((sum, item) => sum + item.count, 0)
  return (
    <section className="users-card statistics-breakdown" aria-label={title}>
      <div className="users-card-heading">
        <h2>{title}</h2>
      </div>
      <div className="statistics-breakdown-list">
        {items.map((item) => (
          <div key={item.label}>
            <div className="statistics-breakdown-label">
              <span>{t(item.label)}</span>
              <strong>{number(item.count)}</strong>
            </div>
            <div className="statistics-meter" aria-hidden="true">
              <span
                style={{ width: `${total ? (item.count / total) * 100 : 0}%` }}
              />
            </div>
            {item.activePeople !== undefined && (
              <p className="muted">
                {number(item.activePeople)}
                {t(' active')}{' '}
                {item.activePeople === 1 ? t('person') : t('people')}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

export default function StatisticsPage() {
  useLanguage()

  const { session, clearSession, refreshAccess } = useAuth()
  const isAdmin = hasRole(session.user)
  const endpoint = isAdmin ? '/admin/statistics' : '/portal/statistics'
  const [filters, setFilters] = useState(period)
  const [draft, setDraft] = useState(filters)
  const [person, setPerson] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState(null)
  const [showClear, setShowClear] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [clearError, setClearError] = useState('')
  const [notice, setNotice] = useState('')
  const clearingRef = useRef(false)
  const loadController = useRef(null)
  const query = new URLSearchParams(filters).toString()
  const key = `${query}:${refresh}`
  const current = result?.key === key ? result : null
  const data = current?.data
  const loading = !current

  useEffect(() => {
    setPageTitle('TJ | Activity statistics')
  }, [])

  useEffect(() => {
    if (clearing) return
    const controller = new AbortController()
    loadController.current = controller
    api(`${endpoint}?${query}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        if (error.status === 401)
          clearSession('Please sign in again to continue.')
        else {
          if (error.status === 403) void refreshAccess()
          setResult({ key, error: error.message })
        }
      })
    return () => controller.abort()
  }, [endpoint, query, key, clearSession, refreshAccess, clearing])

  async function clearStatistics() {
    if (clearingRef.current) return
    clearingRef.current = true
    loadController.current?.abort()
    setClearing(true)
    setClearError('')
    setNotice('')
    try {
      const { deletedCount } = await api('/admin/statistics', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true }),
      })
      setResult(null)
      setFilters((current) => ({ ...current, page: 1, userId: '' }))
      setPerson('')
      setRefresh((value) => value + 1)
      setShowClear(false)
      setNotice(
        `Cleared ${number(deletedCount)} activity ${deletedCount === 1 ? 'record' : 'records'}. New activity will continue to be recorded.`,
      )
    } catch (error) {
      if (error.status === 401)
        clearSession('Please sign in again to continue.')
      else setClearError(error.message)
    } finally {
      clearingRef.current = false
      setClearing(false)
    }
  }

  function apply(event) {
    event.preventDefault()
    setPerson('')
    setFilters({ ...draft, page: 1, userId: '' })
    setRefresh((value) => value + 1)
  }

  function preset(days) {
    const next = { ...period(days), role: draft.role }
    setDraft(next)
    setFilters(next)
    setPerson('')
  }

  const cards = data
    ? [
        [
          'Total actions',
          data.summary.totalActions,
          'Successful recorded actions',
          'chart',
        ],
        [
          'Active people',
          data.summary.activePeople,
          'People with recorded activity',
          'users',
        ],
        [
          'Sign-ins',
          data.summary.signIns,
          'Successful account sign-ins',
          'shield',
        ],
        [
          'Events created',
          data.summary.eventsCreated,
          'Jobs added to the calendar',
          'calendar',
        ],
        [
          'Events cancelled',
          data.summary.eventsCancelled,
          'Jobs removed from the calendar',
          'clock',
        ],
      ]
    : []

  return (
    <PortalFrame>
      <main
        className="role-portal-content statistics-content"
        aria-busy={clearing}
      >
        <div className="page-heading">
          <div>
            <h1>
              {t('Activity statistics')}
              <span>.</span>
            </h1>
            <p className="muted">
              {t('See how your team uses TJ, across every portal.')}
            </p>
          </div>
          <div className="statistics-heading-actions">
            <button
              className="secondary-button"
              disabled={loading || clearing}
              onClick={() => setRefresh((value) => value + 1)}
            >
              <Icon name="refresh" />
              {t('Refresh')}
            </button>
            {isAdmin && (
              <button
                className="danger-button"
                disabled={loading || clearing}
                onClick={() => {
                  setClearError('')
                  setShowClear(true)
                }}
              >
                {t('Clear statistics')}
              </button>
            )}
          </div>
        </div>

        {notice && (
          <div className="admin-alert success" role="status">
            {t(notice)}
          </div>
        )}

        <section
          className="users-card statistics-filters"
          aria-label={t('Statistics filters')}
        >
          <form onSubmit={apply}>
            <label>
              {t('From')}
              <input
                dir="ltr"
                type="date"
                required
                value={draft.from}
                max={draft.to}
                onChange={(event) =>
                  setDraft({ ...draft, from: event.target.value })
                }
              />
            </label>
            <label>
              {t('Through')}
              <input
                dir="ltr"
                type="date"
                required
                value={draft.to}
                min={draft.from}
                onChange={(event) =>
                  setDraft({ ...draft, to: event.target.value })
                }
              />
            </label>
            <label>
              {t('Account role')}
              <select
                value={draft.role}
                onChange={(event) =>
                  setDraft({ ...draft, role: event.target.value })
                }
              >
                <option value="all">{t('All roles')}</option>
                {USER_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {t(roleLabel(role))}
                  </option>
                ))}
              </select>
            </label>
            <button className="primary-button">{t('Apply filters')}</button>
          </form>
          <div className="statistics-periods">
            {[7, 30, 90].map((days) => (
              <button
                key={days}
                type="button"
                className="text-button"
                onClick={() => preset(days)}
              >
                {t('Last ')}
                {days}
                {t(' days')}
              </button>
            ))}
            <span className="muted">
              {t('Dates and times in Africa/Cairo')}
            </span>
          </div>
        </section>

        {person && (
          <div className="statistics-person-filter" role="status">
            <span>
              {t('Showing activity for ')}
              <strong>{person}</strong>
            </span>
            <button
              className="text-button"
              onClick={() => {
                setPerson('')
                setFilters({ ...filters, userId: '', page: 1 })
              }}
            >
              {t('Clear person filter')}
              <Icon name="close" />
            </button>
          </div>
        )}

        {loading && (
          <div className="statistics-state" role="status">
            {t('Loading activity statistics…')}
          </div>
        )}
        {current?.error && (
          <div className="admin-alert error" role="alert">
            {t(current.error)}
            <button
              className="text-button"
              onClick={() => setRefresh((value) => value + 1)}
            >
              {t('Try again')}
            </button>
          </div>
        )}

        {data && (
          <>
            <section
              className="stats-grid statistics-summary"
              aria-label={t('Activity totals')}
            >
              {cards.map(([label, count, description, icon]) => (
                <div className="stat-card" key={label}>
                  <div className="stat-top">
                    <span>{t(label)}</span>
                    <Icon name={icon} />
                  </div>
                  <strong>{number(count)}</strong>
                  <p>{t(description)}</p>
                </div>
              ))}
            </section>

            {!data.summary.totalActions && (
              <div className="statistics-state users-card" role="status">
                <Icon name="chart" />
                <h2>{t('No activity in this period')}</h2>
                <p className="muted">
                  {t(
                    'Try another period or role. Actions are recorded from the introduction of activity tracking.',
                  )}
                </p>
              </div>
            )}

            <div className="statistics-panels">
              <DailyActivity daily={data.daily} />
              <Breakdown
                title={t('Activity by role')}
                items={data.byRole.map((item) => ({
                  ...item,
                  label: roleLabel(item.role),
                }))}
              />
            </div>
            <Breakdown
              title={t('Actions across the site')}
              items={data.byAction}
            />
          </>
        )}
        {data && isAdmin && (
          <>
            <section
              className="users-card statistics-table"
              aria-labelledby="people-title"
            >
              <div className="users-card-heading">
                <div>
                  <h2 id="people-title">{t('Most active people')}</h2>
                  <p className="muted">
                    {t(
                      'Up to 50 people, ordered by actions in the selected period. Choose a person to view their activity.',
                    )}
                  </p>
                </div>
              </div>
              <div className="table-scroll">
                <table className="users-table" role="table">
                  <thead role="rowgroup">
                    <tr role="row">
                      {[
                        'Person',
                        'Role',
                        'Actions',
                        'Sign-ins',
                        'Events created',
                        'Events cancelled',
                        'Last active (Cairo)',
                        'Activity',
                      ].map((heading) => (
                        <th key={heading} scope="col" role="columnheader">
                          {t(heading)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {data.people.map((item) => (
                      <tr key={item._id} role="row">
                        <td role="cell" data-label={t('Person')}>
                          <strong>{item.name}</strong>
                          <div className="username-cell">@{item.username}</div>
                        </td>
                        <td role="cell" data-label={t('Role')}>
                          <RoleBadge role={item.role} />
                        </td>
                        <td role="cell" data-label={t('Actions')}>
                          {number(item.count)}
                        </td>
                        <td role="cell" data-label={t('Sign-ins')}>
                          {number(item.signIns)}
                        </td>
                        <td role="cell" data-label={t('Events created')}>
                          {number(item.eventsCreated)}
                        </td>
                        <td role="cell" data-label={t('Events cancelled')}>
                          {number(item.eventsCancelled)}
                        </td>
                        <td
                          role="cell"
                          data-label={t('Last active (Cairo)')}
                          className="date-cell"
                        >
                          {timeLabel(item.lastActive)}
                        </td>
                        <td role="cell" data-label={t('Activity')}>
                          <button
                            className="text-button"
                            aria-label={t('View activity for {name}', {
                              name: item.name,
                            })}
                            onClick={() => {
                              setPerson(item.name)
                              setFilters({
                                ...filters,
                                userId: item._id,
                                page: 1,
                              })
                            }}
                          >
                            {t('View activity')}
                            <Icon name="chevronRight" />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {!data.people.length && (
                      <tr role="row">
                        <td role="cell" colSpan={8} className="table-empty">
                          {t('No people with recorded activity.')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section
              className="users-card statistics-table"
              aria-labelledby="recent-title"
            >
              <div className="users-card-heading">
                <div>
                  <h2 id="recent-title">
                    {t('Recent activity')}
                    <span className="count-badge">
                      {number(data.pagination.total)}
                    </span>
                  </h2>
                  <p className="muted">
                    {t(
                      'Successful actions, newest first. Names and roles reflect the time of each action.',
                    )}
                  </p>
                </div>
              </div>
              <div className="table-scroll">
                <table className="users-table" role="table">
                  <thead role="rowgroup">
                    <tr role="row">
                      {[
                        'When (Cairo)',
                        'Person',
                        'Role',
                        'Action',
                        'Subject',
                      ].map((heading) => (
                        <th key={heading} scope="col" role="columnheader">
                          {t(heading)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {data.recent.map((item) => (
                      <tr key={item._id} role="row">
                        <td
                          role="cell"
                          data-label={t('When (Cairo)')}
                          className="date-cell"
                        >
                          {timeLabel(item.createdAt)}
                        </td>
                        <td role="cell" data-label={t('Person')}>
                          <strong>{item.actorName}</strong>
                          <div className="username-cell">
                            @{item.actorUsername}
                          </div>
                        </td>
                        <td role="cell" data-label={t('Role')}>
                          <RoleBadge role={item.actorRole} />
                        </td>
                        <td role="cell" data-label={t('Action')}>
                          {t(item.label)}
                        </td>
                        <td
                          role="cell"
                          data-label={t('Subject')}
                          className="statistics-subject"
                        >
                          {item.action === 'portal.viewed'
                            ? t(item.subjectName || item.subjectId || '—')
                            : item.subjectName || item.subjectId || '—'}
                        </td>
                      </tr>
                    ))}
                    {!data.recent.length && (
                      <tr role="row">
                        <td role="cell" colSpan={5} className="table-empty">
                          {t('No recorded actions match these filters.')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="statistics-pagination">
                <span>
                  {t('Page ')}
                  {number(data.pagination.page)}
                  {t(' of')} {number(data.pagination.pages)} ·{' '}
                  {number(data.pagination.total)}
                  {t(' actions')}
                </span>
                <div>
                  <button
                    className="secondary-button"
                    disabled={data.pagination.page <= 1}
                    onClick={() =>
                      setFilters({ ...filters, page: filters.page - 1 })
                    }
                  >
                    <Icon name="chevronLeft" />
                    {t('Previous')}
                  </button>
                  <button
                    className="secondary-button"
                    disabled={data.pagination.page >= data.pagination.pages}
                    onClick={() =>
                      setFilters({ ...filters, page: filters.page + 1 })
                    }
                  >
                    {t('Next')}
                    <Icon name="chevronRight" />
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
        <p className="statistics-footnote muted">
          <Icon name="shield" />
          {t(
            'This report includes activity recorded since tracking was enabled.',
          )}
        </p>
      </main>
      {isAdmin && showClear && (
        <PortalModal
          title={t('Clear all statistics?')}
          id="clear-statistics"
          busy={clearing}
          onClose={() => setShowClear(false)}
        >
          <p className="delete-description">
            {t(
              'This permanently deletes all recorded activity for every person, role, and date, including records outside the current filters. This cannot be undone. New activity will continue to be recorded.',
            )}
          </p>
          {clearError && (
            <p className="admin-alert error" role="alert">
              {t(clearError)}
            </p>
          )}
          <div className="modal-actions">
            <button
              className="secondary-button"
              autoFocus
              disabled={clearing}
              onClick={() => setShowClear(false)}
            >
              {t('Cancel')}
            </button>
            <button
              className="danger-button"
              disabled={clearing}
              onClick={clearStatistics}
            >
              {clearing ? t('Clearing…') : t('Clear all statistics')}
            </button>
          </div>
        </PortalModal>
      )}
    </PortalFrame>
  )
}
