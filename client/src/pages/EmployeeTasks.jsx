import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../components/PortalIcon.jsx'
import PortalModal from '../components/PortalModal.jsx'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { calendarTime, eventTimeLabel } from '../lib/calendar.js'
import { usePhoneLayout } from '../lib/responsive.js'
import './employee.css'

function TaskInfo({ task }) {
  return (
    <dl className="employee-task-info">
      <div>
        <dt>Task type</dt>
        <dd>{task.type || 'Not recorded'}</dd>
      </div>
      <div>
        <dt>Assigned employee</dt>
        <dd>{task.employee.publicName}</dd>
      </div>
      <div>
        <dt>Starts · Cairo time</dt>
        <dd>
          <time dateTime={task.startAt}>
            {calendarTime(task.startAt).toFormat('ccc, d LLL yyyy · HH:mm')}
          </time>
        </dd>
      </div>
      <div>
        <dt>Ends · Cairo time</dt>
        <dd>
          <time dateTime={task.endAt}>
            {calendarTime(task.endAt).toFormat('ccc, d LLL yyyy · HH:mm')}
          </time>
        </dd>
      </div>
      <div className="employee-task-info-wide">
        <dt>Address</dt>
        <dd className="employee-task-address">
          <Icon name="mapPin" />
          <span>{task.address || 'Not recorded'}</span>
        </dd>
      </div>
      <div className="employee-task-info-wide">
        <dt>Notes</dt>
        <dd className="employee-task-notes">
          {task.notes || 'No additional notes.'}
        </dd>
      </div>
      <div>
        <dt>Assigned by</dt>
        <dd>{task.assignedBy || 'Account unavailable'}</dd>
      </div>
      <div>
        <dt>Created · Cairo time</dt>
        <dd>
          {task.createdAt ? (
            <time dateTime={task.createdAt}>
              {calendarTime(task.createdAt).toFormat('d LLL yyyy · HH:mm')}
            </time>
          ) : (
            'Not recorded'
          )}
        </dd>
      </div>
    </dl>
  )
}

function TaskDetails({ task, headingRef, onClose, phone }) {
  if (phone) {
    return task ? (
      <PortalModal
        id="employee-task-details"
        title={task.title}
        onClose={onClose}
      >
        <TaskInfo task={task} />
      </PortalModal>
    ) : null
  }
  return (
    <section
      className="employee-task-card"
      id="employee-task-details"
      aria-labelledby="employee-task-title"
    >
      {task ? (
        <>
          <div className="employee-task-card-heading">
            <div>
              <p className="eyebrow">TASK DETAILS</p>
              <h2 id="employee-task-title" ref={headingRef} tabIndex={-1}>
                {task.title}
              </h2>
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={onClose}
              aria-label="Close task details"
            >
              <Icon name="close" />
            </button>
          </div>
          <TaskInfo task={task} />
        </>
      ) : (
        <div className="employee-task-placeholder">
          <span className="employee-task-symbol">
            <Icon name="calendar" />
          </span>
          <p className="eyebrow">TASK DETAILS</p>
          <h2 id="employee-task-title">Select a task</h2>
          <p className="muted">
            Choose an assignment from the table to see its schedule, address,
            and instructions.
          </p>
        </div>
      )}
    </section>
  )
}

export default function EmployeeTasks() {
  const { session, clearSession, signOut } = useAuth()
  const [revision, setRevision] = useState(0)
  const [snapshot, setSnapshot] = useState(null)
  const [selectedId, setSelectedId] = useState('')
  const headingRef = useRef(null)
  const phone = usePhoneLayout()
  const key = `${session.user._id}:${revision}`
  const loading = snapshot?.key !== key
  const error = !loading && snapshot.error
  const tasks = loading ? [] : snapshot.tasks || []
  const selectedTask = tasks.find((task) => task._id === selectedId)
  const refresh = useCallback(() => setRevision((value) => value + 1), [])

  useEffect(() => {
    document.title = 'TJ | My tasks'
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  useEffect(() => {
    const controller = new AbortController()
    api('/employee/tasks', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((data) => {
        if (!controller.signal.aborted) setSnapshot({ key, ...data })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        if (error.status === 401)
          clearSession('Please sign in again to continue.')
        else if (error.status === 403)
          void signOut('Your access has changed. Please sign in again.')
        setSnapshot({ key, error: error.message })
      })
    return () => controller.abort()
  }, [key, clearSession, signOut])

  useEffect(() => {
    if (selectedId) headingRef.current?.focus()
  }, [selectedId])

  function selectTask(id) {
    setSelectedId(id)
    if (id === selectedId) headingRef.current?.focus()
  }

  function closeDetails() {
    document.getElementById(`employee-task-${selectedId}`)?.focus()
    setSelectedId('')
  }

  return (
    <main className="employee-workspace">
      <div className="page-heading employee-page-heading">
        <div>
          <p className="eyebrow">EMPLOYEE PORTAL</p>
          <h1>My tasks</h1>
          <p className="muted">
            Your assignments and the details you need for each job.
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          onClick={refresh}
          disabled={loading}
        >
          <Icon name="refresh" />
          {loading ? 'Refreshing…' : 'Refresh tasks'}
        </button>
      </div>
      <div className="employee-task-layout">
        <section
          className="employee-task-list"
          aria-labelledby="employee-tasks-title"
          aria-busy={loading}
        >
          <div className="employee-task-list-heading">
            <div>
              <h2 id="employee-tasks-title">Assigned tasks</h2>
              <p className="muted">Select a task to view its details.</p>
            </div>
            {!loading && !error && (
              <span className="count-badge">
                {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
              </span>
            )}
          </div>
          {loading ? (
            <p className="employee-task-message" role="status">
              Loading your tasks…
            </p>
          ) : error ? (
            <div className="employee-task-error">
              <p className="admin-alert error" role="alert">
                {error}
              </p>
              <button
                type="button"
                className="secondary-button"
                onClick={refresh}
              >
                Try again
              </button>
            </div>
          ) : tasks.length ? (
            <div
              className="employee-task-table-scroll"
              role="region"
              aria-label="Assigned tasks table"
              tabIndex={0}
            >
              <table className="employee-task-table">
                <caption className="sr-only">
                  Tasks assigned to you. All times are Cairo time.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Task</th>
                    <th scope="col" className="employee-desktop-column">
                      Type
                    </th>
                    <th scope="col" className="employee-desktop-column">
                      Schedule
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((task) => (
                    <tr
                      key={task._id}
                      className={
                        selectedId === task._id ? 'employee-task-selected' : ''
                      }
                      onClick={() => selectTask(task._id)}
                    >
                      <th scope="row">
                        <button
                          type="button"
                          id={`employee-task-${task._id}`}
                          onClick={(event) => {
                            event.stopPropagation()
                            selectTask(task._id)
                          }}
                          aria-pressed={selectedId === task._id}
                          aria-controls="employee-task-details"
                        >
                          <span className="employee-task-summary">
                            <span>{task.title}</span>
                            <span className="employee-mobile-meta">
                              <span>{task.type || 'Not recorded'}</span>
                              <span>
                                {calendarTime(task.startAt).toFormat(
                                  'd LLL yyyy',
                                )}
                                {' · '}
                                {eventTimeLabel(task)}
                              </span>
                            </span>
                          </span>
                          <Icon name="chevronRight" />
                        </button>
                      </th>
                      <td className="employee-desktop-column">
                        {task.type || 'Not recorded'}
                      </td>
                      <td className="employee-desktop-column">
                        <time dateTime={task.startAt}>
                          {calendarTime(task.startAt).toFormat('d LLL yyyy')}
                        </time>
                        <span>{eventTimeLabel(task)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="employee-task-message">
              <Icon name="calendar" />
              <h3>No tasks assigned yet</h3>
              <p>
                Tasks will appear here when your moderator assigns you a job.
              </p>
            </div>
          )}
          <p className="employee-task-timezone">
            <Icon name="clock" />
            All times are Cairo time.
          </p>
        </section>
        <TaskDetails
          task={selectedTask}
          headingRef={headingRef}
          onClose={closeDetails}
          phone={phone}
        />
      </div>
    </main>
  )
}
