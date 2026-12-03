import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { EmployeeWorkContext } from '../lib/employee-work.js'
import { hasRole } from '../../../shared/roles.js'
import {
  canSeeAssignedJobs,
  permissionsFor,
} from '../../../shared/role-permissions.js'
import { navigate, usePathname } from '../lib/navigation.js'
import {
  customerHandoffTaskId,
  customerReviewTaskId,
} from '../lib/customer-review.js'

export default function EmployeeWorkProvider({ children }) {
  const { session, clearSession, refreshAccess } = useAuth()
  const path = usePathname()
  const user = session?.user
  const userId =
    user &&
    !customerReviewTaskId(path) &&
    (!hasRole(user) || path === '/employee' || customerHandoffTaskId(path))
      ? user._id
      : ''
  const assigned = Boolean(user && canSeeAssignedJobs(permissionsFor(user)))
  const scope = userId ? `${userId}:${assigned}` : ''
  const currentScope = useRef(scope)
  useLayoutEffect(() => {
    currentScope.current = scope
  }, [scope])
  const [snapshot, setSnapshot] = useState(null)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const busyRef = useRef(false)
  const loadController = useRef(null)
  const ready = Boolean(scope && snapshot?.scope === scope)
  const tasks = ready ? snapshot.tasks || [] : []
  const activeTask =
    userId && snapshot?.userId === userId
      ? snapshot.tasks.find((task) => task.status === 'in_progress')
      : undefined
  const enabled = Boolean(userId && (assigned || activeTask))

  const refresh = useCallback(() => {
    if (!busyRef.current) setRevision((value) => value + 1)
  }, [])
  const sessionError = useCallback(
    (error) => {
      if (error.status === 401)
        clearSession('Please sign in again to continue.')
      else if (error.status === 403) void refreshAccess()
    },
    [clearSession, refreshAccess],
  )

  useEffect(() => {
    if (!scope || busyRef.current) return
    const controller = new AbortController()
    loadController.current = controller
    api(assigned ? '/employee/tasks' : '/employee/tasks/active', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(({ tasks }) => {
        if (!controller.signal.aborted)
          setSnapshot({ scope, userId, revision, tasks, error: '' })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        sessionError(error)
        setSnapshot((previous) => ({
          scope,
          userId,
          revision,
          error: error.message,
          tasks:
            previous?.userId !== userId
              ? []
              : previous.scope === scope && error.status !== 403
                ? previous.tasks
                : previous.tasks.filter(
                    (task) => task.status === 'in_progress',
                  ),
        }))
      })
    return () => controller.abort()
  }, [userId, scope, assigned, revision, sessionError])

  useEffect(() => {
    if (!userId) return
    const update = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    const timer = enabled ? window.setInterval(update, 10000) : undefined
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [userId, enabled, refresh])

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
      const { tasks, assignedJobsVisible } = await api(
        `/employee/tasks/${task._id}/action`,
        {
          method: 'POST',
          ...request,
        },
      )
      if (currentScope.current !== scope) return
      setSnapshot({ scope, userId, revision, tasks, error: '' })
      if (assigned && !assignedJobsVisible) void refreshAccess()
      navigate(
        !assignedJobsVisible
          ? '/'
          : completion
            ? `/employee/confirmation/${task._id}`
            : '/employee',
        { replace: true },
      )
    } catch (error) {
      if (currentScope.current !== scope) return
      sessionError(error)
      setActionError(error.message)
      // An interrupted response may follow a committed update. Re-read the
      // server state before the employee tries another work action.
      setRevision((value) => value + 1)
    } finally {
      busyRef.current = false
      setBusy(false)
      if (currentScope.current !== scope) refresh()
    }
  }

  return (
    <EmployeeWorkContext.Provider
      value={{
        enabled,
        tasks,
        activeTask,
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
