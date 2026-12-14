import { formatNumber, t, setPageTitle } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useEffect, useRef, useState } from 'react'
import Icon from '../components/PortalIcon.jsx'
import PortalModal from '../components/PortalModal.jsx'
import TaskInfo from '../components/TaskInfo.jsx'
import TaskStatus from '../components/TaskStatus.jsx'
import { useEmployeeWork } from '../lib/employee-work.js'
import {
  calendarTime,
  eventTimeLabel,
  jobTitleLabel,
  taskTypeLabel,
} from '../lib/calendar.js'
import { usePhoneLayout } from '../lib/responsive.js'
import { navigate } from '../lib/navigation.js'
import { hasCompletedReport } from '../../../shared/tasks.js'
import {
  canStartJobs,
  permissionsFor,
} from '../../../shared/role-permissions.js'
import { useAuth } from '../lib/auth.js'
import './employee.css'

const taskFilters = {
  todo: 'To do',
  completed: 'Completed',
  expired: 'Expired',
}

function StartTask({ task }) {
  useLanguage()

  const { act, busy, actionError } = useEmployeeWork()
  const { session } = useAuth()
  if (task.status === 'expired') return null
  const waiting = !task.status || task.status === 'waiting'
  if (waiting && !canStartJobs(permissionsFor(session.user))) return null
  return (
    <div className="employee-start-action">
      {actionError && (
        <p className="admin-alert error" role="alert">
          {t(actionError)}
        </p>
      )}
      {waiting ? (
        <button
          type="button"
          className="primary-button"
          disabled={busy}
          onClick={() => act(task, 'start')}
        >
          {busy ? t('Starting…') : t('Start job')}
        </button>
      ) : (
        <>
          <p className="muted">{t('This job is completed.')}</p>
          {hasCompletedReport(task) && (
            <button
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={() => navigate(`/employee/confirmation/${task._id}`)}
            >
              {t('Customer confirmation')}
            </button>
          )}
        </>
      )}
    </div>
  )
}

function TaskDetails({ task, headingRef, onClose, phone }) {
  useLanguage()

  const { busy } = useEmployeeWork()
  if (phone) {
    return task ? (
      <PortalModal
        id="employee-task-details"
        title={jobTitleLabel(task.title)}
        onClose={onClose}
        busy={busy}
      >
        <TaskInfo task={task} />
        <StartTask task={task} />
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
              <p className="eyebrow">{t('TASK DETAILS')}</p>
              <h2 id="employee-task-title" ref={headingRef} tabIndex={-1}>
                {jobTitleLabel(task.title)}
              </h2>
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={onClose}
              disabled={busy}
              aria-label={t('Close task details')}
            >
              <Icon name="close" />
            </button>
          </div>
          <TaskInfo task={task} />
          <StartTask task={task} />
        </>
      ) : (
        <div className="employee-task-placeholder">
          <span className="employee-task-symbol">
            <Icon name="calendar" />
          </span>
          <p className="eyebrow">{t('TASK DETAILS')}</p>
          <h2 id="employee-task-title">{t('Select a task')}</h2>
          <p className="muted">
            {t(
              'Choose an assignment from the table to see its schedule, address, and instructions.',
            )}
          </p>
        </div>
      )}
    </section>
  )
}

export default function EmployeeTasks() {
  useLanguage()

  const { tasks, refreshing, busy, error, refresh } = useEmployeeWork()
  const [selectedId, setSelectedId] = useState('')
  const [filter, setFilter] = useState('todo')
  const headingRef = useRef(null)
  const phone = usePhoneLayout()
  const loading = refreshing && !tasks.length
  const today = calendarTime().startOf('day')
  const upcoming = []
  const pastDue = []
  const completed = []
  const expired = []
  for (const task of tasks) {
    if (task.status === 'completed') completed.push(task)
    else if (task.status === 'expired') expired.push(task)
    else if (calendarTime(task.endAt) <= today) pastDue.push(task)
    else upcoming.push(task)
  }
  const filteredTasks = {
    todo: [...upcoming, ...pastDue],
    completed: completed.reverse(),
    expired: expired.reverse(),
  }
  const emptyTitles = {
    todo: tasks.length ? t('You’re caught up') : t('No tasks assigned yet'),
    completed: t('No completed jobs yet'),
    expired: t('No expired jobs'),
  }
  const visibleTasks = filteredTasks[filter]
  const selectedTask = tasks.find((task) => task._id === selectedId)

  useEffect(() => {
    setPageTitle('TJ | My tasks')
  }, [])

  useEffect(() => {
    if (selectedId) headingRef.current?.focus()
  }, [selectedId])

  function selectTask(id) {
    if (busy) return
    setSelectedId(id)
    if (id === selectedId) headingRef.current?.focus()
  }

  function closeDetails() {
    if (busy) return
    document.getElementById(`employee-task-${selectedId}`)?.focus()
    setSelectedId('')
  }

  function selectFilter(nextFilter) {
    if (nextFilter === filter || busy) return
    setFilter(nextFilter)
    setSelectedId('')
  }

  return (
    <main className="employee-workspace">
      <div className="page-heading employee-page-heading">
        <h1>{t('My tasks')}</h1>
        <button
          type="button"
          className="secondary-button"
          onClick={refresh}
          disabled={refreshing || busy}
        >
          <Icon name="refresh" />
          {refreshing ? t('Refreshing…') : t('Refresh tasks')}
        </button>
      </div>
      <div className="employee-task-layout">
        <section
          className="employee-task-list"
          aria-labelledby="employee-tasks-title"
          aria-busy={loading}
        >
          <div className="employee-task-list-heading">
            <h2 id="employee-tasks-title">{t('Assigned tasks')}</h2>
          </div>
          {!loading && !error && (
            <div
              className="employee-task-filters"
              role="group"
              aria-label={t('Filter tasks')}
            >
              {Object.entries(taskFilters).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  disabled={busy}
                  onClick={() => selectFilter(value)}
                >
                  {t(label)}{' '}
                  <span>{formatNumber(filteredTasks[value].length)}</span>
                </button>
              ))}
            </div>
          )}
          {loading ? (
            <p className="employee-task-message" role="status">
              {t('Loading your tasks…')}
            </p>
          ) : error ? (
            <div className="employee-task-error">
              <p className="admin-alert error" role="alert">
                {t(error)}
              </p>
              <button
                type="button"
                className="secondary-button"
                onClick={refresh}
              >
                {t('Try again')}
              </button>
            </div>
          ) : visibleTasks.length ? (
            <div
              className="employee-task-table-scroll"
              role="region"
              aria-label={t('Assigned tasks table')}
              tabIndex={0}
            >
              <table className="employee-task-table">
                <caption className="sr-only">
                  {t('Tasks assigned to you. All times are Cairo time.')}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t('Task')}</th>
                    <th scope="col" className="employee-desktop-column">
                      {t('Type')}
                    </th>
                    <th scope="col" className="employee-desktop-column">
                      {t('Status')}
                    </th>
                    <th scope="col" className="employee-desktop-column">
                      {t('Schedule')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTasks.map((task) => (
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
                          disabled={busy}
                          onClick={(event) => {
                            event.stopPropagation()
                            selectTask(task._id)
                          }}
                          aria-pressed={selectedId === task._id}
                          aria-controls="employee-task-details"
                        >
                          <span className="employee-task-summary">
                            <span>{jobTitleLabel(task.title)}</span>
                            <span className="employee-mobile-meta">
                              <TaskStatus status={task.status} />
                              <span>{taskTypeLabel(task)}</span>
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
                        {taskTypeLabel(task)}
                      </td>
                      <td className="employee-desktop-column">
                        <TaskStatus status={task.status} />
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
              <h3>{emptyTitles[filter]}</h3>
              {filter === 'completed' && (
                <p>{t('Finished jobs and their reports appear here.')}</p>
              )}
              {filter === 'todo' && !tasks.length && (
                <p>
                  {t(
                    'Tasks will appear here when your moderator assigns you a job.',
                  )}
                </p>
              )}
            </div>
          )}
          <p className="employee-task-timezone">
            <Icon name="clock" />
            {t('All times are Cairo time.')}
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
