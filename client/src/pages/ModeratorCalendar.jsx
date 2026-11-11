import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import {
  calendarTime,
  daySlot,
  employeeTone,
  eventOnDay,
  eventTimeLabel,
  INPUT_FORMAT,
  monthDays,
  slotRange,
  taskAddressUrl,
  TASK_TYPES,
} from '../lib/calendar.js'
import Icon from '../components/PortalIcon.jsx'
import PortalModal from '../components/PortalModal.jsx'
import TaskStatus from '../components/TaskStatus.jsx'
import './calendar.css'

function TaskAddress({ address }) {
  const url = taskAddressUrl(address)
  if (!url) return null
  return (
    <a
      className="task-address"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${address} in Maps (opens in a new tab)`}
    >
      <Icon name="mapPin" />
      {address}
    </a>
  )
}

function useAvailability(slot, revision, onError) {
  let range, validationError
  try {
    range = slotRange(slot)
  } catch (error) {
    validationError = error.message
  }
  const key = range ? `${range.startAt}:${range.endAt}` : ''
  const [result, setResult] = useState(null)
  const startAt = range?.startAt
  const endAt = range?.endAt
  useEffect(() => {
    if (!startAt || !endAt) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      api(`/mod/availability?${new URLSearchParams({ startAt, endAt })}`, {
        signal: controller.signal,
        cache: 'no-store',
      })
        .then((data) => {
          if (!controller.signal.aborted) setResult({ key, ...data })
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            onError(error)
            setResult({ key, error: error.message })
          }
        })
    }, 200)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [startAt, endAt, key, revision, onError])
  if (validationError)
    return { loading: false, error: validationError, available: [], busy: [] }
  if (result?.key !== key) return { loading: true, available: [], busy: [] }
  return { loading: false, available: [], busy: [], ...result }
}

function TimeFields({ slot, onChange, disabled = false, prefix = '' }) {
  return (
    <div className="calendar-time-fields">
      <label>
        Start time
        <input
          aria-label={`${prefix}Start time`}
          type="datetime-local"
          value={slot.start}
          required
          disabled={disabled}
          onChange={(event) => onChange({ ...slot, start: event.target.value })}
        />
      </label>
      <label>
        End time
        <input
          aria-label={`${prefix}End time`}
          type="datetime-local"
          value={slot.end}
          required
          disabled={disabled}
          onChange={(event) => onChange({ ...slot, end: event.target.value })}
        />
      </label>
    </div>
  )
}

function NewEvent({ initial, onClose, onCreated, onSessionError }) {
  const [slot, setSlot] = useState(initial.slot)
  const [employeeId, setEmployeeId] = useState(initial.employeeId || '')
  const [title, setTitle] = useState('')
  const [type, setType] = useState('')
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const availability = useAvailability(slot, revision, onSessionError)
  const employeeAvailable = availability.available.some(
    (employee) => employee._id === employeeId,
  )

  async function submit(event) {
    event.preventDefault()
    if (!employeeAvailable) {
      setError('Choose an employee who is available for the entire event.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const { event } = await api('/mod/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          type,
          address,
          notes,
          employeeId,
          ...slotRange(slot),
        }),
      })
      onCreated(event)
    } catch (error) {
      onSessionError(error)
      setError(error.message)
      if (error.status === 409) setRevision((value) => value + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <PortalModal title="Create event" busy={busy} onClose={onClose}>
      <p className="muted modal-intro">
        Schedule a job and assign an available employee. All times are Cairo
        time.
      </p>
      <form onSubmit={submit}>
        <fieldset className="user-fields" disabled={busy}>
          <label>
            Job title
            <input
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
              maxLength={140}
              placeholder="e.g. Equipment installation"
            />
          </label>
          <label>
            Task type
            <select
              value={type}
              onChange={(event) => setType(event.target.value)}
              required
            >
              <option value="">Choose a task type</option>
              {TASK_TYPES.map((taskType) => (
                <option key={taskType} value={taskType}>
                  {taskType}
                </option>
              ))}
            </select>
          </label>
          <label>
            Address
            <input
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              required
              maxLength={500}
              autoComplete="street-address"
              placeholder="Street, building, area, and city"
            />
          </label>
          {address.trim() && (
            <div className="field-hint">
              <TaskAddress address={address.trim()} />
            </div>
          )}
          <TimeFields
            slot={slot}
            onChange={setSlot}
            disabled={busy}
            prefix="Event "
          />
          <label>
            Assigned employee
            <select
              aria-label="Assigned employee"
              value={employeeId}
              onChange={(event) => setEmployeeId(event.target.value)}
              required
              disabled={
                busy || availability.loading || Boolean(availability.error)
              }
            >
              <option value="">
                {availability.loading
                  ? 'Checking availability…'
                  : 'Choose an available employee'}
              </option>
              <optgroup label="Available">
                {availability.available.map((employee) => (
                  <option key={employee._id} value={employee._id}>
                    {employee.publicName}
                  </option>
                ))}
              </optgroup>
              {availability.busy.length > 0 && (
                <optgroup label="Busy">
                  {availability.busy.map(({ employee }) => (
                    <option disabled key={employee._id} value={employee._id}>
                      {employee.publicName} — busy
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          {!availability.loading && !availability.error && (
            <p className="field-hint">
              {availability.available.length} available ·{' '}
              {availability.busy.length} busy during this time
            </p>
          )}
          {!availability.loading &&
            !availability.error &&
            !availability.available.length &&
            !availability.busy.length && (
              <p className="field-hint">
                No employees yet. An Admin can create an Employee account in the
                Admin panel.
              </p>
            )}
          {availability.busy.length > 0 && (
            <div className="form-conflicts">
              <strong>Already scheduled</strong>
              {availability.busy.map(({ employee, events }) => (
                <p key={employee._id}>
                  {employee.publicName}:{' '}
                  {events
                    .map((event) => `${event.title} (${eventTimeLabel(event)})`)
                    .join(', ')}
                </p>
              ))}
            </div>
          )}
          <label>
            Notes (optional)
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="Details the team should know"
            />
          </label>
        </fieldset>
        {(error || availability.error) && (
          <p className="admin-alert error" role="alert">
            {error || availability.error}
          </p>
        )}
        {availability.error && (
          <button
            className="text-button"
            type="button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Retry availability
          </button>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="primary-button"
            disabled={
              busy ||
              availability.loading ||
              !employeeAvailable ||
              Boolean(availability.error)
            }
          >
            {busy ? 'Creating…' : 'Create event'}
          </button>
        </div>
      </form>
    </PortalModal>
  )
}

function EventDetails({ event, onClose, onDeleted, onSessionError }) {
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const slot = {
    start: calendarTime(event.startAt).toFormat(INPUT_FORMAT),
    end: calendarTime(event.endAt).toFormat(INPUT_FORMAT),
  }
  const availability = useAvailability(slot, 0, onSessionError)
  async function cancel() {
    setBusy(true)
    setError('')
    try {
      await api(`/mod/events/${event._id}`, { method: 'DELETE' })
      onDeleted(event)
    } catch (error) {
      onSessionError(error)
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <PortalModal title={event.title} busy={busy} onClose={onClose}>
      <dl className="event-details">
        <div>
          <dt>Status</dt>
          <dd>
            <TaskStatus status={event.status} />
          </dd>
        </div>
        {event.startedAt && (
          <div>
            <dt>Work started · Cairo time</dt>
            <dd>
              {calendarTime(event.startedAt).toFormat(
                'cccc, d LLLL yyyy · HH:mm',
              )}
            </dd>
          </div>
        )}
        {event.finishedAt && (
          <div>
            <dt>Work finished · Cairo time</dt>
            <dd>
              {calendarTime(event.finishedAt).toFormat(
                'cccc, d LLLL yyyy · HH:mm',
              )}
            </dd>
          </div>
        )}
        {['stop', 'cancel'].includes(event.lastAction) && (
          <div>
            <dt>Last work action</dt>
            <dd>
              {event.lastAction === 'stop' ? 'Stopped' : 'Cancelled'} · Ready to
              pick again
            </dd>
          </div>
        )}
        <div>
          <dt>Task type</dt>
          <dd>{event.type || 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Address</dt>
          <dd>
            {event.address ? (
              <TaskAddress address={event.address} />
            ) : (
              'Not recorded'
            )}
          </dd>
        </div>
        <div>
          <dt>Assigned employee</dt>
          <dd>
            {event.employee.publicName}
            {event.employee.removed ? ' (account removed)' : ''}
          </dd>
        </div>
        <div>
          <dt>Starts · Cairo time</dt>
          <dd>
            {calendarTime(event.startAt).toFormat('cccc, d LLLL yyyy · HH:mm')}
          </dd>
        </div>
        <div>
          <dt>Ends · Cairo time</dt>
          <dd>
            {calendarTime(event.endAt).toFormat('cccc, d LLLL yyyy · HH:mm')}
          </dd>
        </div>
        {event.notes && (
          <div>
            <dt>Notes</dt>
            <dd className="event-notes">{event.notes}</dd>
          </div>
        )}
      </dl>
      <div className="detail-availability">
        <strong>Other employees available at this time</strong>
        {availability.loading ? (
          <p role="status">Checking availability…</p>
        ) : availability.error ? (
          <p role="alert">{availability.error}</p>
        ) : (
          <p>
            {availability.available
              .map((employee) => employee.publicName)
              .join(', ') || 'No other employees are available.'}
          </p>
        )}
      </div>
      {error && (
        <p className="admin-alert error" role="alert">
          {error}
        </p>
      )}
      {confirm && (
        <p className="cancel-question">
          Cancel this event and free the employee’s time?
        </p>
      )}
      <div className="modal-actions">
        <button className="secondary-button" disabled={busy} onClick={onClose}>
          Close
        </button>
        {confirm ? (
          <button
            className="danger-button"
            disabled={busy || event.status === 'in_progress'}
            onClick={cancel}
          >
            {busy ? 'Cancelling…' : 'Yes, cancel event'}
          </button>
        ) : (
          <button
            className="text-button danger-text"
            disabled={event.status === 'in_progress'}
            onClick={() => setConfirm(true)}
          >
            Cancel event
          </button>
        )}
      </div>
    </PortalModal>
  )
}

export default function ModeratorCalendar() {
  const today = calendarTime().toISODate()
  const [month, setMonth] = useState(() =>
    calendarTime().startOf('month').toISODate(),
  )
  const [selectedDay, setSelectedDay] = useState(today)
  const [monthExpanded, setMonthExpanded] = useState(false)
  const [slot, setSlot] = useState(() => daySlot(today))
  const [revision, setRevision] = useState(0)
  const [poll, setPoll] = useState(0)
  const [snapshot, setSnapshot] = useState(null)
  const [editor, setEditor] = useState(null)
  const [details, setDetails] = useState(null)
  const [notice, setNotice] = useState('')
  const { clearSession, signOut } = useAuth()
  const days = monthDays(month)
  const from = days[0].toUTC().toISO()
  const to = days[41].plus({ days: 1 }).toUTC().toISO()
  const key = `${from}:${to}:${revision}:${poll}`
  const loading = snapshot?.from !== from || snapshot?.to !== to
  const events = loading ? [] : snapshot.events || []
  const error = !loading && snapshot.error
  const selectedEvents = events.filter((event) =>
    eventOnDay(event, selectedDay),
  )
  const visibleMonth = calendarTime(month)
  const monthCount = events.filter(
    (event) =>
      calendarTime(event.startAt) < visibleMonth.plus({ months: 1 }) &&
      calendarTime(event.endAt) > visibleMonth,
  ).length

  useEffect(() => {
    document.title = 'TJ | Moderator calendar'
    const refresh = () => {
      if (document.visibilityState === 'visible') setPoll((value) => value + 1)
    }
    const timer = window.setInterval(refresh, 10000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const onSessionError = useCallback(
    (error) => {
      if (error.status === 401)
        clearSession('Please sign in again to continue.')
      else if (error.status === 403)
        void signOut('Your access has changed. Please sign in again.')
    },
    [clearSession, signOut],
  )

  useEffect(() => {
    const controller = new AbortController()
    api(`/mod/events?${new URLSearchParams({ from, to })}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((data) => {
        if (!controller.signal.aborted) setSnapshot({ key, from, to, ...data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          onSessionError(error)
          setSnapshot((previous) => ({
            ...(previous?.from === from && previous?.to === to ? previous : {}),
            key,
            from,
            to,
            error: error.message,
          }))
        }
      })
    return () => controller.abort()
  }, [from, to, key, onSessionError])
  const availability = useAvailability(
    slot,
    `${revision}:${poll}`,
    onSessionError,
  )

  function selectDay(day) {
    setMonthExpanded(false)
    setSelectedDay(day)
    setMonth(calendarTime(day).startOf('month').toISODate())
    setSlot(daySlot(day))
  }
  function showEvent(event) {
    setSlot({
      start: calendarTime(event.startAt).toFormat(INPUT_FORMAT),
      end: calendarTime(event.endAt).toFormat(INPUT_FORMAT),
    })
    setDetails(event)
  }
  function created(event) {
    const day = calendarTime(event.startAt).toISODate()
    setSelectedDay(day)
    setMonth(calendarTime(day).startOf('month').toISODate())
    setSlot({
      start: calendarTime(event.startAt).toFormat(INPUT_FORMAT),
      end: calendarTime(event.endAt).toFormat(INPUT_FORMAT),
    })
    setEditor(null)
    setRevision((value) => value + 1)
    setNotice(`${event.title} scheduled for ${event.employee.publicName}.`)
  }

  return (
    <main className="scheduler">
      <div className="page-heading">
        <div>
          <p className="eyebrow">MODERATOR WORKSPACE</p>
          <h1>
            Team calendar<span>.</span>
          </h1>
          <p className="muted">
            Plan the work. Find the right person for the moment.
          </p>
        </div>
        <button className="primary-button" onClick={() => setEditor({ slot })}>
          <Icon name="plus" />
          Create event
        </button>
      </div>
      <div className="schedule-overview">
        <span>
          <strong>{loading ? '—' : monthCount}</strong> jobs this month
        </span>
        <span>
          <strong>{loading ? '—' : selectedEvents.length}</strong> on the
          selected day
        </span>
        <span className="schedule-zone">
          <Icon name="clock" />
          Cairo time · Africa/Cairo
        </span>
      </div>
      {notice && (
        <div className="admin-alert success" role="status">
          {notice}
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setNotice('')}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      <div className="scheduler-layout">
        <div className="calendar-column">
          <section
            className={`calendar-card ${monthExpanded ? 'calendar-expanded' : ''}`}
            aria-label="Job calendar"
          >
            <div className="calendar-toolbar">
              <div className="month-navigation">
                <button
                  className="icon-button"
                  aria-label="Previous month"
                  onClick={() =>
                    setMonth(visibleMonth.minus({ months: 1 }).toISODate())
                  }
                >
                  <Icon name="chevronLeft" />
                </button>
                <h2>{visibleMonth.toFormat('LLLL yyyy')}</h2>
                <button
                  className="icon-button"
                  aria-label="Next month"
                  onClick={() =>
                    setMonth(visibleMonth.plus({ months: 1 }).toISODate())
                  }
                >
                  <Icon name="chevronRight" />
                </button>
              </div>
              <div className="calendar-toolbar-actions">
                <button
                  className="secondary-button"
                  onClick={() => selectDay(today)}
                >
                  Today
                </button>
                <button
                  type="button"
                  className="secondary-button calendar-mobile-toggle"
                  aria-expanded={monthExpanded}
                  aria-controls="team-month-grid"
                  onClick={() => setMonthExpanded((value) => !value)}
                >
                  {monthExpanded ? 'Hide month' : 'Show month'}
                </button>
                <button
                  className="icon-button"
                  aria-label="Refresh calendar"
                  onClick={() => setRevision((value) => value + 1)}
                >
                  <Icon name="refresh" />
                </button>
              </div>
            </div>
            <label className="calendar-mobile-date">
              Go to date
              <input
                type="date"
                value={selectedDay}
                onChange={(event) => {
                  if (event.target.value) selectDay(event.target.value)
                }}
              />
            </label>
            {loading && (
              <p className="calendar-load" role="status">
                Loading calendar…
              </p>
            )}
            {error && (
              <div className="admin-alert error" role="alert">
                {error}
                <button
                  className="text-button"
                  onClick={() => setRevision((value) => value + 1)}
                >
                  Try again
                </button>
              </div>
            )}
            <div
              role="grid"
              aria-label={visibleMonth.toFormat('LLLL yyyy')}
              className="month-grid"
              id="team-month-grid"
            >
              <div className="calendar-weekdays" role="row">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(
                  (day) => (
                    <span key={day} role="columnheader">
                      {day}
                    </span>
                  ),
                )}
              </div>
              {Array.from({ length: 6 }, (_, week) => (
                <div className="calendar-week" role="row" key={week}>
                  {days.slice(week * 7, week * 7 + 7).map((day) => {
                    const date = day.toISODate()
                    const jobs = events.filter((event) =>
                      eventOnDay(event, date),
                    )
                    return (
                      <div
                        key={date}
                        role="gridcell"
                        aria-selected={date === selectedDay}
                        className={`calendar-day ${day.month !== visibleMonth.month ? 'outside-month' : ''} ${date === selectedDay ? 'selected-day' : ''}`}
                      >
                        <button
                          className={`day-number ${date === today ? 'is-today' : ''}`}
                          aria-label={`${day.toFormat('cccc, d LLLL yyyy')}, ${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'}`}
                          aria-pressed={date === selectedDay}
                          onClick={() => selectDay(date)}
                        >
                          {day.day}
                          <span className="calendar-mobile-job-count">
                            {jobs.length
                              ? `${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'}`
                              : ''}
                          </span>
                        </button>
                        <div className="day-events">
                          {jobs.slice(0, 2).map((event) => (
                            <button
                              className={`calendar-job ${employeeTone(event.employee._id)}`}
                              key={event._id}
                              aria-label={`View ${event.title}, ${event.employee.publicName}`}
                              onClick={() => {
                                setSelectedDay(date)
                                showEvent(event)
                              }}
                            >
                              <span>
                                {calendarTime(event.startAt).toISODate() ===
                                date
                                  ? calendarTime(event.startAt).toFormat(
                                      'HH:mm',
                                    )
                                  : '↳'}
                              </span>
                              <strong>{event.title}</strong>
                            </button>
                          ))}
                          {jobs.length > 2 && (
                            <button
                              className="more-jobs"
                              onClick={() => selectDay(date)}
                            >
                              +{jobs.length - 2} more
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </section>
          <section className="calendar-agenda" aria-labelledby="agenda-title">
            <div className="agenda-heading">
              <div>
                <p className="eyebrow">DAY AT A GLANCE</p>
                <h2 id="agenda-title">
                  {calendarTime(selectedDay).toFormat('cccc, d LLLL')}
                </h2>
              </div>
              <span className="count-badge">
                {selectedEvents.length}{' '}
                {selectedEvents.length === 1 ? 'job' : 'jobs'}
              </span>
            </div>
            {loading ? (
              <p className="agenda-empty">Loading jobs…</p>
            ) : error ? (
              <p className="agenda-empty">
                Jobs could not be loaded. Try refreshing the calendar.
              </p>
            ) : selectedEvents.length ? (
              selectedEvents.map((event) => (
                <div className="agenda-event" key={event._id}>
                  <button
                    className="agenda-event-summary"
                    onClick={() => showEvent(event)}
                  >
                    <span
                      className={`agenda-marker ${employeeTone(event.employee._id)}`}
                    />
                    <span className="agenda-event-body">
                      <strong>{event.title}</strong>
                      <TaskStatus status={event.status} />
                      <span>
                        {eventTimeLabel(event)} · {event.employee.publicName}
                        {event.type && ` · ${event.type}`}
                      </span>
                    </span>
                    <span aria-hidden="true">↗</span>
                  </button>
                  <TaskAddress address={event.address} />
                </div>
              ))
            ) : (
              <div className="agenda-empty">
                <Icon name="calendar" />
                <p>No jobs scheduled for this day.</p>
                <button
                  className="text-button"
                  onClick={() => setEditor({ slot: daySlot(selectedDay) })}
                >
                  Create the first event →
                </button>
              </div>
            )}
          </section>
        </div>
        <aside
          className="availability-card"
          aria-labelledby="availability-title"
        >
          <div className="availability-heading">
            <span className="availability-symbol">
              <Icon name="users" />
            </span>
            <div>
              <h2 id="availability-title">Team availability</h2>
              <p className="muted">Find someone for this time.</p>
            </div>
          </div>
          <TimeFields slot={slot} onChange={setSlot} prefix="Availability " />
          <p className="availability-rule">
            Availability is based on scheduled jobs. All times are Cairo time.
          </p>
          {availability.loading ? (
            <p className="availability-loading" role="status">
              Checking employees…
            </p>
          ) : availability.error ? (
            <div className="admin-alert error" role="alert">
              {availability.error}
              <button
                className="text-button"
                onClick={() => setRevision((value) => value + 1)}
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              <div className="availability-section-label">
                <span className="status-dot" />
                Available<span>{availability.available.length}</span>
              </div>
              {availability.available.length ? (
                availability.available.map((employee) => (
                  <div className="availability-person" key={employee._id}>
                    <span className={`avatar ${employeeTone(employee._id)}`}>
                      {employee.publicName.slice(0, 1).toUpperCase()}
                    </span>
                    <div>
                      <strong>{employee.publicName}</strong>
                      <span>Free for the full time slot</span>
                    </div>
                    <button
                      className="text-button assign-button"
                      onClick={() =>
                        setEditor({ slot, employeeId: employee._id })
                      }
                      aria-label={`Assign ${employee.publicName}`}
                    >
                      Assign
                      <Icon name="plus" />
                    </button>
                  </div>
                ))
              ) : (
                <p className="availability-empty">
                  No employees available for this time.
                </p>
              )}
              <div className="availability-section-label busy-label">
                <span className="status-dot" />
                Already on a job<span>{availability.busy.length}</span>
              </div>
              {availability.busy.length ? (
                availability.busy.map(({ employee, events }) => (
                  <div className="busy-person" key={employee._id}>
                    <div className="availability-person">
                      <span className={`avatar ${employeeTone(employee._id)}`}>
                        {employee.publicName.slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <strong>{employee.publicName}</strong>
                        <span>Busy during this time</span>
                      </div>
                      <span className="busy-tag">Busy</span>
                    </div>
                    <div className="busy-jobs">
                      {events.map((event) => (
                        <div key={event._id}>
                          <button onClick={() => showEvent(event)}>
                            <strong>{event.title}</strong>
                            <TaskStatus status={event.status} />
                            <span>
                              {eventTimeLabel(event)}
                              {event.type && ` · ${event.type}`}
                            </span>
                          </button>
                          <TaskAddress address={event.address} />
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              ) : (
                <p className="availability-empty">No overlapping jobs.</p>
              )}
              {!availability.available.length && !availability.busy.length && (
                <p className="availability-rule">
                  An Admin can add Employee accounts in the Admin panel.
                </p>
              )}
            </>
          )}
        </aside>
      </div>
      {editor && (
        <NewEvent
          initial={editor}
          onClose={() => setEditor(null)}
          onCreated={created}
          onSessionError={onSessionError}
        />
      )}
      {details && (
        <EventDetails
          event={events.find((event) => event._id === details._id) || details}
          onClose={() => setDetails(null)}
          onSessionError={onSessionError}
          onDeleted={(event) => {
            setDetails(null)
            setRevision((value) => value + 1)
            setNotice(
              `${event.title} cancelled. The employee’s time is available again.`,
            )
          }}
        />
      )}
    </main>
  )
}
