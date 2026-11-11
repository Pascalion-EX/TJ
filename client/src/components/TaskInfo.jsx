import Icon from './PortalIcon.jsx'
import TaskStatus from './TaskStatus.jsx'
import { calendarTime } from '../lib/calendar.js'

const timeLabel = (value) =>
  calendarTime(value).toFormat('ccc, d LLL yyyy · HH:mm')

export default function TaskInfo({ task }) {
  return (
    <dl className="employee-task-info">
      <div>
        <dt>Status</dt>
        <dd>
          <TaskStatus status={task.status} />
        </dd>
      </div>
      <div>
        <dt>Task type</dt>
        <dd>{task.type || 'Not recorded'}</dd>
      </div>
      <div>
        <dt>Assigned employee</dt>
        <dd>{task.employee.publicName}</dd>
      </div>
      <div>
        <dt>Assigned by</dt>
        <dd>{task.assignedBy || 'Account unavailable'}</dd>
      </div>
      <div>
        <dt>Starts · Cairo time</dt>
        <dd>
          <time dateTime={task.startAt}>{timeLabel(task.startAt)}</time>
        </dd>
      </div>
      <div>
        <dt>Ends · Cairo time</dt>
        <dd>
          <time dateTime={task.endAt}>{timeLabel(task.endAt)}</time>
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
      {task.startedAt && (
        <div>
          <dt>Work started · Cairo time</dt>
          <dd>
            <time dateTime={task.startedAt}>{timeLabel(task.startedAt)}</time>
          </dd>
        </div>
      )}
      {task.finishedAt && (
        <div>
          <dt>Work finished · Cairo time</dt>
          <dd>
            <time dateTime={task.finishedAt}>{timeLabel(task.finishedAt)}</time>
          </dd>
        </div>
      )}
      {['stop', 'cancel'].includes(task.lastAction) && (
        <div className="employee-task-info-wide">
          <dt>Last work action</dt>
          <dd>
            {task.lastAction === 'stop' ? 'Stopped' : 'Cancelled'} · Ready to
            pick again
          </dd>
        </div>
      )}
      <div>
        <dt>Created · Cairo time</dt>
        <dd>
          {task.createdAt ? (
            <time dateTime={task.createdAt}>{timeLabel(task.createdAt)}</time>
          ) : (
            'Not recorded'
          )}
        </dd>
      </div>
    </dl>
  )
}
