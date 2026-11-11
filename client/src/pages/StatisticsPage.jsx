import { useEffect, useState } from 'react'
import PortalFrame from '../components/PortalFrame.jsx'
import Icon from '../components/PortalIcon.jsx'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { calendarTime } from '../lib/calendar.js'
import './statistics.css'

const roleLabel = (role) => (role === 'Employess' ? 'Employee' : role)
const number = (value) => new Intl.NumberFormat('en').format(value)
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
  return (
    <span className={`role-badge role-${role.toLowerCase()}`}>
      {roleLabel(role)}
    </span>
  )
}

function DailyActivity({ daily }) {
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
          <h2 id="daily-title">Activity over time</h2>
          <p className="muted">
            Select a day to see its total. All times are Cairo.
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
              aria-label={`${day.date}: ${number(day.count)} actions`}
              aria-pressed={current.date === day.date}
              title={`${day.date}: ${number(day.count)} actions`}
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
        <strong>{number(current.count)} actions</strong>
        {' on '}
        {calendarTime(current.date).toFormat('d LLL yyyy')}
      </p>
    </section>
  )
}

function Breakdown({ title, items }) {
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
              <span>{item.label}</span>
              <strong>{number(item.count)}</strong>
            </div>
            <div className="statistics-meter" aria-hidden="true">
              <span
                style={{ width: `${total ? (item.count / total) * 100 : 0}%` }}
              />
            </div>
            {item.activePeople !== undefined && (
              <p className="muted">
                {number(item.activePeople)} active{' '}
                {item.activePeople === 1 ? 'person' : 'people'}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

export default function StatisticsPage() {
  const { clearSession } = useAuth()
  const [filters, setFilters] = useState(period)
  const [draft, setDraft] = useState(filters)
  const [person, setPerson] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState(null)
  const query = new URLSearchParams(filters).toString()
  const key = `${query}:${refresh}`
  const current = result?.key === key ? result : null
  const data = current?.data
  const loading = !current

  useEffect(() => {
    document.title = 'TJ | Activity statistics'
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    api(`/admin/statistics?${query}`, {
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
        else setResult({ key, error: error.message })
      })
    return () => controller.abort()
  }, [query, key, clearSession])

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
      <main className="role-portal-content statistics-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">WORKSPACE INSIGHTS · ADMIN ONLY</p>
            <h1>
              Activity statistics<span>.</span>
            </h1>
            <p className="muted">
              See how your team uses TJ, across every portal.
            </p>
          </div>
          <button
            className="secondary-button"
            disabled={loading}
            onClick={() => setRefresh((value) => value + 1)}
          >
            <Icon name="refresh" />
            Refresh
          </button>
        </div>

        <section
          className="users-card statistics-filters"
          aria-label="Statistics filters"
        >
          <form onSubmit={apply}>
            <label>
              From
              <input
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
              Through
              <input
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
              Account role
              <select
                value={draft.role}
                onChange={(event) =>
                  setDraft({ ...draft, role: event.target.value })
                }
              >
                <option value="all">All roles</option>
                <option value="Moderator">Moderator</option>
                <option value="Employess">Employee</option>
                <option value="Admin">Admin</option>
              </select>
            </label>
            <button className="primary-button">Apply filters</button>
          </form>
          <div className="statistics-periods">
            {[7, 30, 90].map((days) => (
              <button
                key={days}
                type="button"
                className="text-button"
                onClick={() => preset(days)}
              >
                Last {days} days
              </button>
            ))}
            <span className="muted">Dates and times in Africa/Cairo</span>
          </div>
        </section>

        {person && (
          <div className="statistics-person-filter" role="status">
            <span>
              Showing activity for <strong>{person}</strong>
            </span>
            <button
              className="text-button"
              onClick={() => {
                setPerson('')
                setFilters({ ...filters, userId: '', page: 1 })
              }}
            >
              Clear person filter
              <Icon name="close" />
            </button>
          </div>
        )}

        {loading && (
          <div className="statistics-state" role="status">
            Loading activity statistics…
          </div>
        )}
        {current?.error && (
          <div className="admin-alert error" role="alert">
            {current.error}
            <button
              className="text-button"
              onClick={() => setRefresh((value) => value + 1)}
            >
              Try again
            </button>
          </div>
        )}

        {data && (
          <>
            <section
              className="stats-grid statistics-summary"
              aria-label="Activity totals"
            >
              {cards.map(([label, count, description, icon]) => (
                <div className="stat-card" key={label}>
                  <div className="stat-top">
                    <span>{label}</span>
                    <Icon name={icon} />
                  </div>
                  <strong>{number(count)}</strong>
                  <p>{description}</p>
                </div>
              ))}
            </section>

            {!data.summary.totalActions && (
              <div className="statistics-state users-card" role="status">
                <Icon name="chart" />
                <h2>No activity in this period</h2>
                <p className="muted">
                  Try another period or role. Actions are recorded from the
                  introduction of activity tracking.
                </p>
              </div>
            )}

            <div className="statistics-panels">
              <DailyActivity daily={data.daily} />
              <Breakdown
                title="Activity by role"
                items={data.byRole.map((item) => ({
                  ...item,
                  label: roleLabel(item.role),
                }))}
              />
            </div>
            <Breakdown title="Actions across the site" items={data.byAction} />

            <section
              className="users-card statistics-table"
              aria-labelledby="people-title"
            >
              <div className="users-card-heading">
                <div>
                  <h2 id="people-title">Most active people</h2>
                  <p className="muted">
                    Up to 50 people, ordered by actions in the selected period.
                    Choose a person to view their activity.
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
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {data.people.map((item) => (
                      <tr key={item._id} role="row">
                        <td role="cell" data-label="Person">
                          <strong>{item.name}</strong>
                          <div className="username-cell">@{item.username}</div>
                        </td>
                        <td role="cell" data-label="Role">
                          <RoleBadge role={item.role} />
                        </td>
                        <td role="cell" data-label="Actions">
                          {number(item.count)}
                        </td>
                        <td role="cell" data-label="Sign-ins">
                          {number(item.signIns)}
                        </td>
                        <td role="cell" data-label="Events created">
                          {number(item.eventsCreated)}
                        </td>
                        <td role="cell" data-label="Events cancelled">
                          {number(item.eventsCancelled)}
                        </td>
                        <td
                          role="cell"
                          data-label="Last active (Cairo)"
                          className="date-cell"
                        >
                          {timeLabel(item.lastActive)}
                        </td>
                        <td role="cell" data-label="Activity">
                          <button
                            className="text-button"
                            aria-label={`View activity for ${item.name}`}
                            onClick={() => {
                              setPerson(item.name)
                              setFilters({
                                ...filters,
                                userId: item._id,
                                page: 1,
                              })
                            }}
                          >
                            View activity
                            <Icon name="chevronRight" />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {!data.people.length && (
                      <tr role="row">
                        <td role="cell" colSpan={8} className="table-empty">
                          No people with recorded activity.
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
                    Recent activity
                    <span className="count-badge">
                      {number(data.pagination.total)}
                    </span>
                  </h2>
                  <p className="muted">
                    Successful actions, newest first. Names and roles reflect
                    the time of each action.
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
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {data.recent.map((item) => (
                      <tr key={item._id} role="row">
                        <td
                          role="cell"
                          data-label="When (Cairo)"
                          className="date-cell"
                        >
                          {timeLabel(item.createdAt)}
                        </td>
                        <td role="cell" data-label="Person">
                          <strong>{item.actorName}</strong>
                          <div className="username-cell">
                            @{item.actorUsername}
                          </div>
                        </td>
                        <td role="cell" data-label="Role">
                          <RoleBadge role={item.actorRole} />
                        </td>
                        <td role="cell" data-label="Action">
                          {item.label}
                        </td>
                        <td
                          role="cell"
                          data-label="Subject"
                          className="statistics-subject"
                        >
                          {item.subjectName || item.subjectId || '—'}
                        </td>
                      </tr>
                    ))}
                    {!data.recent.length && (
                      <tr role="row">
                        <td role="cell" colSpan={5} className="table-empty">
                          No recorded actions match these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="statistics-pagination">
                <span>
                  Page {number(data.pagination.page)} of{' '}
                  {number(data.pagination.pages)} ·{' '}
                  {number(data.pagination.total)} actions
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
                    Previous
                  </button>
                  <button
                    className="secondary-button"
                    disabled={data.pagination.page >= data.pagination.pages}
                    onClick={() =>
                      setFilters({ ...filters, page: filters.page + 1 })
                    }
                  >
                    Next
                    <Icon name="chevronRight" />
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
        <p className="statistics-footnote muted">
          <Icon name="shield" />
          Visible to Admins only. This report includes activity recorded since
          tracking was enabled.
        </p>
      </main>
    </PortalFrame>
  )
}
