import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { EmployeeWorkContext } from '../lib/employee-work.js'
import { navigate, usePathname } from '../lib/navigation.js'
import {
  customerHandoffTaskId,
  customerReviewTaskId,
} from '../lib/customer-review.js'

export default function EmployeeWorkProvider({ children }) {
  const { session, clearSession, signOut } = useAuth()
  const path = usePathname()
  const user = session?.user
  const enabled = Boolean(
    user &&
    !customerReviewTaskId(path) &&
    (user.roles[0] === 'Employess' ||
      (user.roles[0] === 'Admin' &&
        (path === '/employee' || customerHandoffTaskId(path)))),
  )
  const userId = enabled ? user._id : ''
  const currentUser = useRef(userId)
  currentUser.current = userId
  const [snapshot, setSnapshot] = useState(null)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const busyRef = useRef(false)
  const loadController = useRef(null)
  const ready = Boolean(userId && snapshot?.userId === userId)
  const tasks = ready ? snapshot.tasks || [] : []

  const refresh = useCallback(() => {
    if (!busyRef.current) setRevision((value) => value + 1)
  }, [])
  const sessionError = useCallback(
    (error) => {
      if (error.status === 401)
        clearSession('Please sign in again to continue.')
      else if (error.status === 403)
        void signOut('Your access has changed. Please sign in again.')
    },
    [clearSession, signOut],
  )

  useEffect(() => {
    if (!userId || busyRef.current) return
    const controller = new AbortController()
    loadController.current = controller
    api('/employee/tasks', { signal: controller.signal, cache: 'no-store' })
      .then(({ tasks }) => {
        if (!controller.signal.aborted)
          setSnapshot({ userId, revision, tasks, error: '' })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        sessionError(error)
        setSnapshot((previous) => ({
          userId,
          revision,
          error: error.message,
          tasks: previous?.userId === userId ? previous.tasks : [],
        }))
      })
    return () => controller.abort()
  }, [userId, revision, sessionError])

  useEffect(() => {
    if (!userId) return
    const update = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    const timer = window.setInterval(update, 10000)
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [userId, refresh])

  async function act(task, action, completion) {
    if (busyRef.current) return
    busyRef.current = true
    loadController.current?.abort()
    setBusy(true)
    setActionError('')
    try {
      let request
      if (completion) {
        const data = new FormData()
        data.append('action', action)
        data.append('version', String(task.version || 0))
        data.append('report', JSON.stringify(completion.report))
        for (const stage of ['before', 'after'])
          for (const photo of completion.photos?.[stage] || [])
            data.append(`${stage}Photos`, photo)
        request = { body: data }
      } else {
        request = {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, version: task.version || 0 }),
        }
      }
      const { tasks } = await api(`/employee/tasks/${task._id}/action`, {
        method: 'POST',
        ...request,
      })
      if (currentUser.current !== userId) return
      setSnapshot({ userId, revision, tasks, error: '' })
      navigate(
        completion ? `/employee/confirmation/${task._id}` : '/employee',
        { replace: true },
      )
    } catch (error) {
      if (currentUser.current !== userId) return
      sessionError(error)
      setActionError(error.message)
      // An interrupted response may follow a committed update. Re-read the
      // server state before the employee tries another work action.
      setRevision((value) => value + 1)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <EmployeeWorkContext.Provider
      value={{
        enabled,
        tasks,
        activeTask: tasks.find((task) => task.status === 'in_progress'),
        loading: enabled && !ready,
        refreshing: enabled && (!ready || snapshot.revision !== revision),
        error: ready ? snapshot.error : '',
        actionError,
        busy,
        refresh,
        act,
      }}
    >
      {children}
    </EmployeeWorkContext.Provider>
  )
}
