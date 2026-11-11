import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react'
import { io } from 'socket.io-client'
import { api, apiUrl } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { calendarTime } from '../lib/calendar.js'
import { locationState, MAP_REGION } from '../../../shared/tracking.js'
import '../components/tracking.css'
import './tracking-page.css'

const TrackingMap = lazy(() => import('../components/TrackingMap.jsx'))
const labels = {
  live: 'Live',
  stale: 'Stale',
  unavailable: 'No GPS fix',
  stopped: 'Not sharing',
}
const time = (value) =>
  value ? calendarTime(value).toFormat('d LLL · HH:mm:ss') : 'Not received'
function State({ session, now }) {
  const state = locationState(session, now)
  return <span className={`tracking-badge ${state}`}>{labels[state]}</span>
}
export default function TrackingPage() {
  const { clearSession, signOut } = useAuth()
  const [employees, setEmployees] = useState([])
  const [employeeId, setEmployeeId] = useState('')
  const [sessions, setSessions] = useState([])
  const [sessionId, setSessionId] = useState('')
  const [history, setHistory] = useState(null)
  const [listKey, setListKey] = useState('')
  const [next, setNext] = useState(null)
  const [error, setError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [online, setOnline] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [revision, setRevision] = useState(0)
  const [now, setNow] = useState(Date.now())
  const [loadingMore, setLoadingMore] = useState(false)
  const listController = useRef(null)
  const serverOffset = useRef(0)
  const retainedSessions = useRef({ employeeId: '', items: [], next: null })
  const selectedId = useRef(employeeId)
  selectedId.current = employeeId
  const select = useCallback((id) => {
    setEmployeeId(id)
    setSessionId('')
    setHistory(null)
    setHistoryError('')
  }, [])
  const authError = useCallback(
    (error) => {
      if (error.status === 401)
        clearSession('Please sign in again to continue.')
      else if (error.status === 403)
        void signOut('Your access has changed. Please sign in again.')
    },
    [clearSession, signOut],
  )

  useEffect(() => {
    document.title = 'TJ | Employee tracking'
    const socket = io(new URL(apiUrl('/'), window.location.href).origin, {
      withCredentials: true,
      transports: ['websocket'],
    })
    let queued
    const refresh = () => {
      if (document.visibilityState !== 'visible' || queued) return
      queued = setTimeout(() => {
        queued = null
        setRevision((value) => value + 1)
      }, 400)
    }
    socket.on('connect', () => {
      setOnline(true)
      refresh()
    })
    socket.on('disconnect', () => setOnline(false))
    socket.on('connect_error', () => setOnline(false))
    socket.on('tracking:changed', refresh)
    const poll = setInterval(refresh, 15000)
    const clock = setInterval(
      () => setNow(Date.now() + serverOffset.current),
      5000,
    )
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      socket.disconnect()
      clearTimeout(queued)
      clearInterval(poll)
      clearInterval(clock)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    api('/tracking/live', { signal: controller.signal, cache: 'no-store' })
      .then(({ employees, serverTime }) => {
        if (!controller.signal.aborted) {
          if (serverTime && Number.isFinite(new Date(serverTime).getTime()))
            serverOffset.current = new Date(serverTime).getTime() - Date.now()
          setNow(Date.now() + serverOffset.current)
          setEmployees(employees)
          setError('')
          setLoaded(true)
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          authError(error)
          setError(error.message)
        }
      })
    return () => controller.abort()
  }, [revision, authError])
  useEffect(() => {
    if (!employeeId) return
    listController.current?.abort()
    const controller = new AbortController()
    listController.current = controller
    api(`/tracking/history/${employeeId}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(({ sessions, next }) => {
        if (controller.signal.aborted) return
        const previous = retainedSessions.current
        const older =
          previous.employeeId === employeeId
            ? previous.items.filter(
                (item) =>
                  !sessions.some((session) => session._id === item._id) &&
                  (!sessions.length || item._id < sessions.at(-1)._id),
              )
            : []
        const items = [...sessions, ...older]
        const cursor = older.length ? previous.next : next
        retainedSessions.current = { employeeId, items, next: cursor }
        setSessions(items)
        setNext(cursor)
        setListKey(employeeId)
        setHistoryError('')
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          authError(error)
          setHistoryError(error.message)
        }
      })
    return () => controller.abort()
  }, [employeeId, revision, authError])

  const selected = employees.find(
    (employee) => employee.employeeId === employeeId,
  )
  const effectiveId = sessionId || selected?.session?._id || ''
  useEffect(() => {
    if (!effectiveId) {
      setHistory(null)
      return
    }
    const controller = new AbortController()
    async function load() {
      try {
        let cursor = '',
          points = [],
          session
        do {
          const page = await api(
            `/tracking/sessions/${effectiveId}${cursor ? `?after=${cursor}` : ''}`,
            { signal: controller.signal, cache: 'no-store' },
          )
          session = page.session
          points.push(...page.points)
          cursor = page.next
        } while (cursor && !controller.signal.aborted)
        if (!controller.signal.aborted) {
          setHistory({ id: effectiveId, session, points })
          setHistoryError('')
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          authError(error)
          setHistoryError(error.message)
        }
      }
    }
    void load()
    return () => controller.abort()
  }, [effectiveId, revision, authError])

  async function loadMore() {
    if (!next || loadingMore) return
    const id = employeeId,
      cursor = next
    const controller = listController.current
    setLoadingMore(true)
    try {
      const page = await api(`/tracking/history/${id}?before=${cursor}`, {
        signal: controller.signal,
        cache: 'no-store',
      })
      if (selectedId.current !== id || controller.signal.aborted) return
      const items = [...retainedSessions.current.items, ...page.sessions]
      retainedSessions.current = { employeeId: id, items, next: page.next }
      setSessions(items)
      setNext(page.next)
    } catch (error) {
      if (!controller.signal.aborted) {
        authError(error)
        setHistoryError(error.message)
      }
    } finally {
      setLoadingMore(false)
    }
  }
  const route = history?.id === effectiveId ? history : null
  const activeCount = employees.filter(
    (employee) => locationState(employee.session, now) === 'live',
  ).length
  return (
    <main className="tracking-workspace">
      <header className="tracking-page-heading">
        <div>
          <p className="eyebrow">FIELD OPERATIONS</p>
          <h1>Employee tracking</h1>
          <p className="muted">{MAP_REGION}</p>
        </div>
        <div className="tracking-connection">
          <span className={`tracking-badge ${online ? 'live' : 'stale'}`}>
            {online ? 'Live connection' : 'Refreshing every 15 seconds'}
          </span>
          <span>
            {activeCount} live · {employees.length}{' '}
            {employees.length === 1 ? 'employee' : 'employees'}
          </span>
        </div>
      </header>
      <p className="tracking-note">
        Locations are shared by employees during active jobs. A stale position
        is the last reported location. History is retained for 30 days.
      </p>
      {error && (
        <div className="admin-alert error" role="alert">
          {error}{' '}
          <button
            className="text-button"
            onClick={() => setRevision((v) => v + 1)}
          >
            Retry
          </button>
        </div>
      )}
      <div className="tracking-layout">
        <section
          className="tracking-map-section"
          aria-label="Service area and movement path"
        >
          <Suspense
            fallback={
              <div className="tracking-map-loading" role="status">
                Loading map…
              </div>
            }
          >
            <TrackingMap
              employees={employees}
              employeeId={employeeId}
              points={route?.points || []}
              historyId={route ? effectiveId : ''}
              onSelect={select}
              now={now}
            />
          </Suspense>
          <div className="tracking-map-legend">
            <span>
              <i className="live" />
              Live
            </span>
            <span>
              <i className="stale" />
              Stale over 90 sec
            </span>
            <span>Paths connect reported fixes; gaps stay separate.</span>
          </div>
        </section>
        <aside
          className="tracking-people"
          aria-labelledby="tracking-people-title"
        >
          <h2 id="tracking-people-title">Employees</h2>
          {!loaded && !error && <p role="status">Loading employees…</p>}
          {loaded && !employees.length && (
            <p className="muted">No employee accounts yet.</p>
          )}
          <div className="tracking-people-list">
            {employees.map((employee) => (
              <button
                type="button"
                key={employee.employeeId}
                className={`tracking-person ${employee.employeeId === employeeId ? 'selected' : ''}`}
                aria-pressed={employee.employeeId === employeeId}
                onClick={() => select(employee.employeeId)}
              >
                <span className="tracking-person-heading">
                  <strong>{employee.employeeName}</strong>
                  <State session={employee.session} now={now} />
                </span>
                <span>
                  {employee.session?.jobTitle || 'No active tracking session'}
                </span>
                <small>
                  Last fix: {time(employee.session?.lastPoint?.recordedAt)}
                </small>
              </button>
            ))}
          </div>
        </aside>
      </div>
      <section
        className="tracking-history"
        aria-labelledby="tracking-history-title"
      >
        <div className="tracking-history-heading">
          <h2 id="tracking-history-title">
            {selected
              ? `${selected.employeeName} · Location history`
              : 'Location history'}
          </h2>
          {sessionId && (
            <button
              className="secondary-button"
              onClick={() => setSessionId('')}
            >
              Return to current session
            </button>
          )}
        </div>
        {!selected ? (
          <p className="muted">
            Select an employee to see their location and past sessions.
          </p>
        ) : (
          <>
            {historyError && (
              <p role="alert" className="tracking-error">
                {historyError}
              </p>
            )}
            <div className="tracking-history-layout">
              <div className="tracking-session-list">
                <h3>Sessions</h3>
                {listKey !== employeeId ? (
                  <p role="status">Loading sessions…</p>
                ) : !sessions.length ? (
                  <p className="muted">
                    No tracking sessions in the last 30 days.
                  </p>
                ) : (
                  sessions.map((session) => (
                    <button
                      key={session._id}
                      type="button"
                      aria-pressed={effectiveId === session._id}
                      onClick={() => setSessionId(session._id)}
                    >
                      <strong>{session.jobTitle}</strong>
                      <span>
                        {time(session.startedAt)} →{' '}
                        {session.endedAt
                          ? time(session.endedAt)
                          : 'Open session'}
                      </span>
                      <State session={session} now={now} />
                    </button>
                  ))
                )}
                {next && (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={loadingMore}
                    onClick={loadMore}
                  >
                    Load older sessions
                  </button>
                )}
              </div>
              <div className="tracking-route-details">
                <h3>Reported locations</h3>
                {effectiveId && !route ? (
                  <p role="status">Loading locations…</p>
                ) : route ? (
                  <>
                    <p>
                      <strong>{route.session.jobTitle}</strong> ·{' '}
                      {route.points.length} recorded fixes
                    </p>
                    {!route.points.length ? (
                      <p className="muted">
                        This session has not received a GPS fix.
                      </p>
                    ) : (
                      <>
                        <p className="muted">
                          Latest fix: {time(route.points.at(-1).recordedAt)} ·
                          Accuracy ±{Math.round(route.points.at(-1).accuracy)} m
                        </p>
                        <ol className="tracking-point-list">
                          {route.points
                            .slice(-30)
                            .reverse()
                            .map((point) => (
                              <li key={point._id}>
                                <time dateTime={point.recordedAt}>
                                  {time(point.recordedAt)}
                                </time>
                                <span>
                                  {point.location.coordinates[1].toFixed(5)},{' '}
                                  {point.location.coordinates[0].toFixed(5)} · ±
                                  {Math.round(point.accuracy)} m
                                </span>
                              </li>
                            ))}
                        </ol>
                        {route.points.length > 30 && (
                          <p className="muted">
                            Showing the latest 30 fixes here. The map shows the
                            entire session.
                          </p>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <p className="muted">
                    Choose a past session to see its path.
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
