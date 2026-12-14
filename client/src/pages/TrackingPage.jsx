import { t, setPageTitle } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  lazy,
  Suspense,
} from 'react'
import { io } from 'socket.io-client'
import { api, apiUrl } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { calendarTime, jobTitleLabel } from '../lib/calendar.js'
import {
  loadTrackingPath,
  needsTrackingPath,
  trackingSessionExpiry,
} from '../lib/tracking-history.js'
import { locationState, MAP_REGION } from '../../../shared/tracking.js'
import '../components/tracking.css'
import './tracking-page.css'

const TrackingMap = lazy(() => import('../components/TrackingMap.jsx'))
const noPoints = []
const labels = {
  live: 'Live',
  stale: 'Stale',
  unavailable: 'No GPS fix',
  stopped: 'Not sharing',
}
const time = (value) =>
  value ? calendarTime(value).toFormat('d LLL · HH:mm:ss') : t('Not received')
function State({ session, now }) {
  useLanguage()

  const state = locationState(session, now)
  return <span className={`tracking-badge ${state}`}>{t(labels[state])}</span>
}
export default function TrackingPage() {
  useLanguage()

  const { clearSession, refreshAccess } = useAuth()
  const [employees, setEmployees] = useState([])
  const [employeeId, setEmployeeId] = useState('')
  const [sessions, setSessions] = useState([])
  const [chosenSession, setChosenSession] = useState(null)
  const [paths, setPaths] = useState(() => new Map())
  const [listKey, setListKey] = useState('')
  const [next, setNext] = useState(null)
  const [error, setError] = useState('')
  const [listError, setListError] = useState('')
  const [pathError, setPathError] = useState(null)
  const [online, setOnline] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [listRevision, setListRevision] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [loadingMore, setLoadingMore] = useState(false)
  const rosterController = useRef(null)
  const listController = useRef(null)
  const pathController = useRef(null)
  const retryRoster = useRef(null)
  const serverOffset = useRef(0)
  const retainedSessions = useRef({ employeeId: '', items: [], next: null })
  const selectedId = useRef('')
  const select = useCallback((id) => {
    selectedId.current = id
    setEmployeeId(id)
    setChosenSession(null)
    setListError('')
    setPathError(null)
  }, [])
  const authError = useCallback(
    (error) => {
      if (error.status !== 401 && error.status !== 403) return
      rosterController.current?.abort()
      listController.current?.abort()
      pathController.current?.abort()
      setPaths(new Map())
      retainedSessions.current = { employeeId: '', items: [], next: null }
      select('')
      setEmployees([])
      setSessions([])
      setListKey('')
      setNext(null)
      setLoaded(false)
      setError(error.message)
      if (error.status === 401)
        clearSession('Please sign in again to continue.')
      else void refreshAccess()
    },
    [clearSession, refreshAccess, select],
  )

  useEffect(() => {
    setPageTitle('TJ | Employee tracking')
    const socket = io(new URL(apiUrl('/'), window.location.href).origin, {
      withCredentials: true,
      transports: ['websocket'],
    })
    let queued
    let refreshAgain = false
    let refreshList = false
    let disposed = false
    const refresh = (includeList = false) => {
      if (disposed || document.visibilityState !== 'visible') return
      refreshList ||= includeList
      if (rosterController.current) {
        refreshAgain = true
        return
      }
      if (queued) return
      queued = setTimeout(() => {
        queued = null
        if (document.visibilityState === 'visible') void loadRoster()
      }, 400)
    }
    async function loadRoster() {
      const controller = new AbortController()
      rosterController.current = controller
      const includeList = refreshList
      refreshList = false
      try {
        const { employees, serverTime } = await api('/tracking/live', {
          signal: controller.signal,
          cache: 'no-store',
        })
        if (controller.signal.aborted) return
        if (serverTime && Number.isFinite(new Date(serverTime).getTime()))
          serverOffset.current = new Date(serverTime).getTime() - Date.now()
        setNow(Date.now() + serverOffset.current)
        setEmployees(employees)
        setError('')
        setLoaded(true)
        if (includeList) setListRevision((value) => value + 1)
      } catch (error) {
        if (!controller.signal.aborted) {
          authError(error)
          setError(error.message)
        }
      } finally {
        if (rosterController.current === controller)
          rosterController.current = null
        if (refreshAgain) {
          refreshAgain = false
          refresh()
        }
      }
    }
    const revalidate = () => refresh(true)
    socket.on('connect', () => {
      setOnline(true)
      revalidate()
    })
    socket.on('disconnect', () => setOnline(false))
    socket.on('connect_error', () => setOnline(false))
    socket.on('tracking:changed', (update) =>
      refresh(update?.sessionsChanged === true),
    )
    const poll = setInterval(() => refresh(!socket.connected), 15000)
    const clock = setInterval(() => {
      const now = Date.now() + serverOffset.current
      setNow(now)
      setPaths((current) => {
        let retained = current
        for (const [id, path] of current) {
          if (trackingSessionExpiry(path.session) > now) continue
          if (retained === current) retained = new Map(current)
          retained.delete(id)
        }
        return retained
      })
    }, 5000)
    retryRoster.current = revalidate
    window.addEventListener('focus', revalidate)
    document.addEventListener('visibilitychange', revalidate)
    void loadRoster()
    return () => {
      disposed = true
      rosterController.current?.abort()
      rosterController.current = null
      socket.disconnect()
      clearTimeout(queued)
      clearInterval(poll)
      clearInterval(clock)
      window.removeEventListener('focus', revalidate)
      document.removeEventListener('visibilitychange', revalidate)
    }
  }, [authError])

  const selected = employees.find(
    (employee) => employee.employeeId === employeeId,
  )
  const liveId = selected?.session?._id || ''
  const sessionId = chosenSession?.expiresAt > now ? chosenSession.id : ''
  const effectiveId = selected ? sessionId || liveId : ''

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
        setListError('')
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          authError(error)
          setListError(error.message)
        }
      })
    return () => controller.abort()
  }, [employeeId, liveId, listRevision, authError])

  useEffect(
    () => () => {
      pathController.current?.abort()
      pathController.current = null
    },
    [effectiveId],
  )

  const refreshPath = useEffectEvent((id, liveSession) => {
    if (pathController.current) return
    const cached = paths.get(id)

    if (!needsTrackingPath(cached, liveSession)) return

    const controller = new AbortController()
    pathController.current = controller
    void loadTrackingPath(id, cached, controller.signal, (path) => {
      setPaths((current) => new Map(current).set(id, path))
      setPathError(null)
    })
      .catch((error) => {
        if (!controller.signal.aborted) {
          if (error.status === 404) {
            setPaths((current) => {
              const retained = new Map(current)
              retained.delete(id)
              return retained
            })
            setChosenSession((current) => (current?.id === id ? null : current))
          }
          authError(error)
          setPathError({ id, message: error.message })
        }
      })
      .finally(() => {
        if (pathController.current === controller) pathController.current = null
      })
  })

  useEffect(() => {
    if (!effectiveId) return
    const liveSession =
      selected.session?._id === effectiveId ? selected.session : null
    refreshPath(effectiveId, liveSession)
  }, [effectiveId, selected])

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
        setListError(error.message)
      }
    } finally {
      setLoadingMore(false)
    }
  }
  const cached = paths.get(effectiveId)
  const route =
    cached && trackingSessionExpiry(cached.session) > now ? cached : null
  const selectedPathError =
    pathError?.id === effectiveId ? pathError.message : ''
  const historyError = selectedPathError || listError
  const visibleSessions = sessions.filter(
    (session) => trackingSessionExpiry(session) > now,
  )
  const activeCount = employees.filter(
    (employee) => locationState(employee.session, now) === 'live',
  ).length
  return (
    <main className="tracking-workspace">
      <header className="tracking-page-heading">
        <div>
          <p className="eyebrow">{t('FIELD OPERATIONS')}</p>
          <h1>{t('Employee tracking')}</h1>
          <p className="muted">{t(MAP_REGION)}</p>
        </div>
        <div className="tracking-connection">
          <span className={`tracking-badge ${online ? 'live' : 'stale'}`}>
            {online ? t('Live connection') : t('Refreshing every 15 seconds')}
          </span>
          <span>
            {activeCount}
            {t(' live · ')}
            {employees.length}{' '}
            {employees.length === 1 ? t('employee') : t('employees')}
          </span>
        </div>
      </header>
      <p className="tracking-note">
        {t(
          'Locations are shared by employees during active jobs. A stale position is the last reported location. History is retained for 30 days.',
        )}
      </p>
      {error && (
        <div className="admin-alert error" role="alert">
          {t(error)}{' '}
          <button
            className="text-button"
            onClick={() => retryRoster.current?.()}
          >
            {t('Retry')}
          </button>
        </div>
      )}
      <div className="tracking-layout">
        <section
          className="tracking-map-section"
          aria-label={t('Service area and movement path')}
        >
          <Suspense
            fallback={
              <div className="tracking-map-loading" role="status">
                {t('Loading map…')}
              </div>
            }
          >
            <TrackingMap
              employees={employees}
              employeeId={employeeId}
              points={route?.points || noPoints}
              historyId={route ? effectiveId : ''}
              onSelect={select}
              now={now}
            />
          </Suspense>
          <div className="tracking-map-legend">
            <span>
              <i className="live" />
              {t('Live')}
            </span>
            <span>
              <i className="stale" />
              {t('Stale over 90 sec')}
            </span>
            <span>
              {t('Paths connect reported fixes; gaps stay separate.')}
            </span>
          </div>
        </section>
        <aside
          className="tracking-people"
          aria-labelledby="tracking-people-title"
        >
          <h2 id="tracking-people-title">{t('Employees')}</h2>
          {!loaded && !error && <p role="status">{t('Loading employees…')}</p>}
          {loaded && !employees.length && (
            <p className="muted">{t('No employee accounts yet.')}</p>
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
                  {jobTitleLabel(employee.session?.jobTitle) ||
                    t('No active tracking session')}
                </span>
                <small>
                  {t('Last fix: ')}
                  {time(employee.session?.lastPoint?.recordedAt)}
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
              ? t('{employeeName} · Location history', {
                  employeeName: selected.employeeName,
                })
              : t('Location history')}
          </h2>
          {sessionId && (
            <button
              className="secondary-button"
              onClick={() => setChosenSession(null)}
            >
              {t('Return to current session')}
            </button>
          )}
        </div>
        {!selected ? (
          <p className="muted">
            {t('Select an employee to see their location and past sessions.')}
          </p>
        ) : (
          <>
            {historyError && (
              <p role="alert" className="tracking-error">
                {t(historyError)}{' '}
                <button
                  className="text-button"
                  onClick={() => retryRoster.current?.()}
                >
                  {t('Retry')}
                </button>
              </p>
            )}
            <div className="tracking-history-layout">
              <div className="tracking-session-list">
                <h3>{t('Sessions')}</h3>
                {listKey !== employeeId ? (
                  <p role="status">{t('Loading sessions…')}</p>
                ) : !visibleSessions.length ? (
                  <p className="muted">
                    {t('No tracking sessions in the last 30 days.')}
                  </p>
                ) : (
                  visibleSessions.map((item) => {
                    const session =
                      item._id === liveId ? selected.session : item
                    return (
                      <button
                        key={session._id}
                        type="button"
                        aria-pressed={effectiveId === session._id}
                        onClick={() =>
                          setChosenSession({
                            id: session._id,
                            expiresAt: trackingSessionExpiry(session),
                          })
                        }
                      >
                        <strong>{jobTitleLabel(session.jobTitle)}</strong>
                        <span>
                          {time(session.startedAt)} →{' '}
                          {session.endedAt
                            ? time(session.endedAt)
                            : t('Open session')}
                        </span>
                        <State session={session} now={now} />
                      </button>
                    )
                  })
                )}
                {listKey === employeeId && next && (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={loadingMore}
                    onClick={loadMore}
                  >
                    {t('Load older sessions')}
                  </button>
                )}
              </div>
              <div className="tracking-route-details">
                <h3>{t('Reported locations')}</h3>
                {effectiveId && !route && !selectedPathError ? (
                  <p role="status">{t('Loading locations…')}</p>
                ) : route ? (
                  <>
                    <p>
                      <strong>{jobTitleLabel(route.session.jobTitle)}</strong> ·{' '}
                      {route.points.length}
                      {t(' recorded fixes')}
                    </p>
                    {!route.points.length ? (
                      <p className="muted">
                        {t('This session has not received a GPS fix.')}
                      </p>
                    ) : (
                      <>
                        <p className="muted">
                          {t('Latest fix: ')}
                          {time(route.points.at(-1).recordedAt)}
                          {t(' · Accuracy ±')}
                          {Math.round(route.points.at(-1).accuracy)}
                          {t(' m')}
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
                                  {Math.round(point.accuracy)}
                                  {t(' m')}
                                </span>
                              </li>
                            ))}
                        </ol>
                        {!route.next && route.points.length > 30 && (
                          <p className="muted">
                            {t(
                              'Showing the latest 30 fixes here. The map shows the entire session.',
                            )}
                          </p>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <p className="muted">
                    {t('Choose a past session to see its path.')}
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
