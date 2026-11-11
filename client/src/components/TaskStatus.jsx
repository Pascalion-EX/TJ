import { TASK_STATUS_LABELS } from '../../../shared/tasks.js'
import './task-status.css'

export default function TaskStatus({ status = 'waiting' }) {
  return (
    <span className={`task-status task-status-${status}`}>
      {TASK_STATUS_LABELS[status] || TASK_STATUS_LABELS.waiting}
    </span>
  )
}
