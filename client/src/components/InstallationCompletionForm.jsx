import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useState } from 'react'
import PortalModal from './PortalModal.jsx'
import { INSTALLATION_TEXT_FIELDS } from '../../../shared/installation-report.js'
import './fixing-report.css'

export default function InstallationCompletionForm({
  task,
  busy,
  error,
  onClose,
  onSubmit,
}) {
  useLanguage()

  const [values, setValues] = useState(() =>
    Object.fromEntries(INSTALLATION_TEXT_FIELDS.map(({ key }) => [key, ''])),
  )
  const update = (event) =>
    setValues((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }))

  return (
    <PortalModal
      title={t('Installation completion report')}
      id="installation-completion"
      busy={busy}
      onClose={onClose}
    >
      <p className="muted report-intro">
        {t('Complete the report for ')}
        {task.title}
        {t(
          ' to finish this job, then share the QR code with the customer to review and confirm the installation.',
        )}
      </p>
      <form
        className="installation-report-form"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit(values)
        }}
      >
        <fieldset disabled={busy}>
          <legend>{t('Installation details')}</legend>
          <div className="report-fields">
            {INSTALLATION_TEXT_FIELDS.map(
              ({ key, label, maxLength, multiline, placeholder }) => (
                <label
                  key={key}
                  className={multiline ? 'report-wide' : undefined}
                >
                  {t(label)}
                  {multiline ? (
                    <textarea
                      dir="auto"
                      name={key}
                      required
                      maxLength={maxLength}
                      rows={3}
                      value={values[key]}
                      placeholder={t(placeholder)}
                      onChange={update}
                    />
                  ) : (
                    <input
                      dir="auto"
                      name={key}
                      type="text"
                      required
                      maxLength={maxLength}
                      value={values[key]}
                      onChange={update}
                      autoComplete="off"
                      autoFocus={key === 'space'}
                    />
                  )}
                </label>
              ),
            )}
          </div>
        </fieldset>
        {error && (
          <p className="admin-alert error" role="alert">
            {t(error)}
          </p>
        )}
        {busy && (
          <p className="muted" role="status">
            {t('Saving installation report…')}
          </p>
        )}
        <div className="modal-actions report-submit-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={onClose}
          >
            {t('Back to job')}
          </button>
          <button className="primary-button" disabled={busy}>
            {busy ? t('Submitting…') : t('Submit report and finish job')}
          </button>
        </div>
      </form>
    </PortalModal>
  )
}
