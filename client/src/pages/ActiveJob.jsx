import { t, setPageTitle } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { jobTitleLabel } from '../lib/calendar.js'
import LanguageButton from '../components/LanguageButton.jsx'
import { useEffect, useState } from 'react'
import PortalModal from '../components/PortalModal.jsx'
import TaskInfo from '../components/TaskInfo.jsx'
import TaskStatus from '../components/TaskStatus.jsx'
import TrackingControls from '../components/TrackingControls.jsx'
import FixingCompletionForm from '../components/FixingCompletionForm.jsx'
import EquipmentCompletionForm from '../components/EquipmentCompletionForm.jsx'
import OverlookCompletionForm from '../components/OverlookCompletionForm.jsx'
import {
  completionReportType,
  SMALL_HORSEPOWER_SUBTYPE,
} from '../../../shared/tasks.js'
import { useEmployeeWork } from '../lib/employee-work.js'
import './employee.css'
import './active-job.css'

const completionForms = {
  Fixing: FixingCompletionForm,
  Installation: EquipmentCompletionForm,
  Overlook: OverlookCompletionForm,
  [SMALL_HORSEPOWER_SUBTYPE]: EquipmentCompletionForm,
}

export default function ActiveJob() {
  useLanguage()

  const {
    activeTask: task,
    busy,
    actionError,
    error,
    act,
    refresh,
  } = useEmployeeWork()
  const [showCompletion, setShowCompletion] = useState(false)
  const [returnStep, setReturnStep] = useState(null)
  const CompletionForm = completionForms[completionReportType(task)]
  const requiresReport = Boolean(CompletionForm)
  useEffect(() => {
    setPageTitle('TJ | Job in progress')
  }, [])
  return (
    <div className="admin-shell role-portal active-work-shell">
      <main className="employee-workspace active-workspace">
        <header className="active-work-heading">
          <div className="active-work-language">
            <LanguageButton />
          </div>
          <p className="eyebrow">{t('CURRENT JOB')}</p>
          <TaskStatus status="in_progress" />
          <h1>{jobTitleLabel(task.title)}</h1>
          <p className="muted">
            {t(
              'Finish this job or return it to Waiting before picking another task.',
            )}
          </p>
        </header>
        <TrackingControls task={task} />
        <section
          className="active-work-details"
          aria-label={t('Current job details')}
        >
          <TaskInfo task={task} />
        </section>
        {!returnStep && (actionError || error) && (
          <div className="admin-alert error" role="alert">
            {t(actionError) || t(error)}
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={refresh}
            >
              {t('Refresh status')}
            </button>
          </div>
        )}
        <footer
          className="active-work-actions"
          aria-label={t('Job actions')}
          aria-busy={busy}
        >
          {busy && (
            <p className="active-work-saving" role="status">
              {t('Updating job status…')}
            </p>
          )}
          <button
            type="button"
            className="primary-button"
            disabled={busy}
            onClick={() =>
              requiresReport ? setShowCompletion(true) : act(task, 'finish')
            }
          >
            {requiresReport ? t('Complete report') : t('Finish job')}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => setReturnStep('confirm')}
          >
            {t('Return job to Waiting')}
          </button>
        </footer>
      </main>
      {returnStep && (
        <PortalModal
          id="return-job-dialog"
          title={t('Return job to Waiting?')}
          busy={busy}
          onClose={() => setReturnStep(null)}
        >
          <p>
            {t(
              'This ends the current work session and stops location sharing. The assignment stays on your list and can be started again.',
            )}
          </p>
          {busy && <p role="status">{t('Updating job status…')}</p>}
          {returnStep === 'submitted' && actionError && (
            <p className="admin-alert error" role="alert">
              {t(actionError)}
            </p>
          )}
          <div className="modal-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => setReturnStep(null)}
            >
              {t('Keep working')}
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={() => {
                setReturnStep('submitted')
                void act(task, 'stop')
              }}
            >
              {t('Return job to Waiting')}
            </button>
          </div>
        </PortalModal>
      )}
      {showCompletion && CompletionForm && (
        <CompletionForm
          key={task._id}
          task={task}
          busy={busy}
          error={actionError}
          onClose={() => setShowCompletion(false)}
          onSubmit={(report, photos) => act(task, 'finish', { report, photos })}
        />
      )}
    </div>
  )
}
