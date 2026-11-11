import { useEffect } from 'react'
import TaskInfo from '../components/TaskInfo.jsx'
import TaskStatus from '../components/TaskStatus.jsx'
import TrackingControls from '../components/TrackingControls.jsx'
import { useEmployeeWork } from '../lib/employee-work.js'
import './employee.css'
import './active-job.css'

export default function ActiveJob() {
  const {
    activeTask: task,
    busy,
    actionError,
    error,
    act,
    refresh,
  } = useEmployeeWork()
  useEffect(() => {
    document.title = 'TJ | Job in progress'
  }, [])
  return (
    <div className="admin-shell role-portal active-work-shell">
      <main className="employee-workspace active-workspace">
        <header className="active-work-heading">
          <p className="eyebrow">CURRENT JOB</p>
          <TaskStatus status="in_progress" />
          <h1>{task.title}</h1>
          <p className="muted">
            Finish, stop, or cancel this job before picking another task.
          </p>
        </header>
        <TrackingControls task={task} />
        <section
          className="active-work-details"
          aria-label="Current job details"
        >
          <TaskInfo task={task} />
        </section>
        {(actionError || error) && (
          <div className="admin-alert error" role="alert">
            {actionError || error}
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={refresh}
            >
              Refresh status
            </button>
          </div>
        )}
        <footer
          className="active-work-actions"
          aria-label="Job actions"
          aria-busy={busy}
        >
          {busy && (
            <p className="active-work-saving" role="status">
              Updating job status…
            </p>
          )}
          <button
            type="button"
            className="primary-button"
            disabled={busy}
            onClick={() => act(task, 'finish')}
          >
            Job finished
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => act(task, 'stop')}
          >
            Stop job
          </button>
          <button
            type="button"
            className="danger-button"
            disabled={busy}
            onClick={() => act(task, 'cancel')}
          >
            Cancel job
          </button>
        </footer>
      </main>
    </div>
  )
}
