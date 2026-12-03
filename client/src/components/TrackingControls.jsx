import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import {
  TRACKING_INTERVAL_MS,
  TRACKING_MAX_ACCURACY_METRES,
} from '../../../shared/tracking.js'
import { calendarTime } from '../lib/calendar.js'
import './tracking.css'

const post = (path, body) =>
  api(`/tracking/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

export default function TrackingControls({ task }) {
  useLanguage()

  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [visible, setVisible] = useState(document.visibilityState === 'visible')
  const mounted = useRef(false)
  const lock = useRef(false)
  const current = useRef(session)
  current.current = session

  useEffect(() => {
    mounted.current = true
    const controller = new AbortController()
    api('/tracking/current', { signal: controller.signal, cache: 'no-store' })
      .then(({ session }) => {
        if (!controller.signal.aborted) setSession(session)
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => {
      mounted.current = false
      controller.abort()
    }
  }, [])
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  const sessionId = session?._id
  useEffect(() => {
    if (!listening || !sessionId || !visible) return
    let cancelled = false
    let inFlight = false
    let lastAttempt = 0
    const controller = new AbortController()
    const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    const onError = (error) => {
      if (cancelled) return
      setError(
        error.code === 1
          ? 'Location permission is blocked. Allow location in your browser settings, then resume sharing.'
          : 'GPS is unavailable. Move to a place with a better signal; sharing will retry.',
      )
      setStatus('Waiting for GPS')
      if (error.code === 1) setListening(false)
    }
    const onPosition = async (position) => {
      if (
        cancelled ||
        document.visibilityState !== 'visible' ||
        inFlight ||
        Date.now() - lastAttempt < TRACKING_INTERVAL_MS
      )
        return
      if (
        !Number.isFinite(position.coords.accuracy) ||
        position.coords.accuracy > TRACKING_MAX_ACCURACY_METRES
      ) {
        setError(
          `GPS accuracy is ${Math.round(position.coords.accuracy)} m. Waiting for ${TRACKING_MAX_ACCURACY_METRES} m or better.`,
        )
        return
      }
      if (position.timestamp < new Date(current.current.startedAt).getTime())
        return
      lastAttempt = Date.now()
      inFlight = true
      try {
        const { session } = await api('/tracking/location', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId,
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
            recordedAt: new Date(position.timestamp).toISOString(),
          }),
        })
        if (cancelled) return
        setSession(session)
        setError('')
        setStatus('Location shared')
      } catch (error) {
        if (cancelled) return
        if ([401, 403, 409].includes(error.status)) {
          setListening(false)
          if (error.status === 409) setSession(null)
        }
        if (error.status !== 429) {
          setError(
            error.message ||
              'Connection lost. Location sharing will retry when you reconnect.',
          )
          setStatus('Upload pending')
        }
      } finally {
        inFlight = false
      }
    }
    setStatus('Finding your location…')
    const watch = navigator.geolocation.watchPosition(
      onPosition,
      onError,
      options,
    )
    const update = () =>
      navigator.geolocation.getCurrentPosition(onPosition, onError, options)
    const timer = setInterval(update, TRACKING_INTERVAL_MS)
    window.addEventListener('online', update)
    return () => {
      cancelled = true
      controller.abort()
      navigator.geolocation.clearWatch(watch)
      clearInterval(timer)
      window.removeEventListener('online', update)
    }
  }, [listening, sessionId, visible])

  async function start() {
    if (lock.current) return
    if (!window.isSecureContext || !navigator.geolocation) {
      setError(
        'Location sharing needs HTTPS and a browser with location support.',
      )
      return
    }
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const { session } = await post('start', {
        jobId: task._id,
        consent: true,
      })
      if (!mounted.current) return
      setSession(session)
      setListening(true)
    } catch (error) {
      if (mounted.current) setError(error.message)
    } finally {
      lock.current = false
      if (mounted.current) {
        setBusy(false)
        setLoading(false)
      }
    }
  }
  async function stop() {
    if (lock.current || !session) return
    lock.current = true
    setListening(false)
    setBusy(true)
    setError('')
    try {
      await post('stop', { sessionId: session._id })
      if (mounted.current) {
        setSession(null)
        setStatus('Location sharing stopped')
      }
    } catch (error) {
      if (error.status === 404) {
        if (mounted.current) {
          setSession(null)
          setStatus('Location sharing stopped')
        }
        return
      }
      if (mounted.current)
        setError(
          `GPS is paused on this phone. Could not end the server session: ${error.message} Retry Stop sharing.`,
        )
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <section
      className="tracking-controls"
      aria-labelledby="tracking-title"
      aria-busy={loading || busy}
    >
      <div className="tracking-control-heading">
        <h2 id="tracking-title">{t('Job location')}</h2>
        <span
          className={`tracking-badge ${listening && visible ? 'live' : 'stopped'}`}
        >
          {loading
            ? t('Checking…')
            : listening
              ? visible
                ? t('Sharing on')
                : t('Paused in background')
              : session
                ? t('Sharing paused')
                : t('Sharing off')}
        </span>
      </div>
      <p>
        {t(
          'Share your location with Directors, Moderators, and Upper employees during this job. Location history is kept for 30 days. You can stop sharing at any time.',
        )}
      </p>
      <p className="muted">
        {t(
          'Keep this page open and your phone unlocked for updates. Location may pause when the screen locks or this page is in the background.',
        )}
      </p>
      {session?.lastPoint && (
        <p>
          {t('Last upload:')}{' '}
          <time dateTime={session.lastPoint.receivedAt}>
            {calendarTime(session.lastPoint.receivedAt).toFormat('HH:mm:ss')}
          </time>{' '}
          {t('· Accuracy ±')}
          {Math.round(session.lastPoint.accuracy)}
          {t(' m')}
        </p>
      )}
      {status && <p role="status">{t(status)}</p>}
      {error && (
        <p role="alert" className="tracking-error">
          {t(error)}
        </p>
      )}
      <div className="tracking-control-actions">
        {!listening && (
          <button
            type="button"
            className="primary-button"
            disabled={loading || busy}
            onClick={start}
          >
            {busy
              ? t('Updating…')
              : session
                ? t('Resume sharing')
                : t('Start location sharing')}
          </button>
        )}
        {session && (
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={stop}
          >
            {t('Stop sharing')}
          </button>
        )}
      </div>
    </section>
  )
}
