import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { TASK_STATUS_LABELS } from '../../../shared/tasks.js'
import './task-status.css'

export default function TaskStatus({ status = 'waiting' }) {
  useLanguage()

  return (
    <span className={`task-status task-status-${status}`}>
      {t(TASK_STATUS_LABELS[status]) || t(TASK_STATUS_LABELS.waiting)}
    </span>
  )
}
