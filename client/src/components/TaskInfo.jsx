import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import Icon from './PortalIcon.jsx'
import TaskStatus from './TaskStatus.jsx'
import { calendarTime, taskTypeLabel } from '../lib/calendar.js'
import TaskCompletionReport from './TaskCompletionReport.jsx'

const timeLabel = (value) =>
  calendarTime(value).toFormat('ccc, d LLL yyyy · HH:mm')

export default function TaskInfo({ task }) {
  useLanguage()

  return (
    <>
      <dl className="employee-task-info">
        <div>
          <dt>{t('Status')}</dt>
          <dd>
            <TaskStatus status={task.status} />
          </dd>
        </div>
        <div>
          <dt>{t('Task type')}</dt>
          <dd>{taskTypeLabel(task)}</dd>
        </div>
        {task.customJobDescription && (
          <div className="employee-task-info-wide">
            <dt>{t('Custom job description')}</dt>
            <dd className="employee-task-notes" dir="auto">
              {task.customJobDescription}
            </dd>
          </div>
        )}
        <div>
          <dt>{t('Assigned employee')}</dt>
          <dd>{task.employee.publicName}</dd>
        </div>
        <div>
          <dt>{t('Assigned by')}</dt>
          <dd>{task.assignedBy || t('Account unavailable')}</dd>
        </div>
        <div>
          <dt>{t('Starts · Cairo time')}</dt>
          <dd>
            <time dateTime={task.startAt}>{timeLabel(task.startAt)}</time>
          </dd>
        </div>
        <div>
          <dt>{t('Ends · Cairo time')}</dt>
          <dd>
            <time dateTime={task.endAt}>{timeLabel(task.endAt)}</time>
          </dd>
        </div>
        {task.expiresAt && (
          <div>
            <dt>{t('Expiry date · Cairo time')}</dt>
            <dd>
              <time dateTime={task.expiresAt}>{timeLabel(task.expiresAt)}</time>
            </dd>
          </div>
        )}
        <div className="employee-task-info-wide">
          <dt>{t('Address')}</dt>
          <dd className="employee-task-address">
            <Icon name="mapPin" />
            <span>{task.address || t('Not recorded')}</span>
          </dd>
        </div>
        <div className="employee-task-info-wide">
          <dt>{t('Notes')}</dt>
          <dd className="employee-task-notes">
            {task.notes || t('No additional notes.')}
          </dd>
        </div>
        {task.startedAt && (
          <div>
            <dt>{t('Work started · Cairo time')}</dt>
            <dd>
              <time dateTime={task.startedAt}>{timeLabel(task.startedAt)}</time>
            </dd>
          </div>
        )}
        {task.finishedAt && (
          <div>
            <dt>{t('Work finished · Cairo time')}</dt>
            <dd>
              <time dateTime={task.finishedAt}>
                {timeLabel(task.finishedAt)}
              </time>
            </dd>
          </div>
        )}
        {['stop', 'cancel'].includes(task.lastAction) && (
          <div className="employee-task-info-wide">
            <dt>{t('Last work action')}</dt>
            <dd>{t('Returned to Waiting')}</dd>
          </div>
        )}
        <div>
          <dt>{t('Created · Cairo time')}</dt>
          <dd>
            {task.createdAt ? (
              <time dateTime={task.createdAt}>{timeLabel(task.createdAt)}</time>
            ) : (
              'Not recorded'
            )}
          </dd>
        </div>
      </dl>
      <TaskCompletionReport
        report={task.completionReport}
        confirmation={task.customerConfirmation}
      />
    </>
  )
}
