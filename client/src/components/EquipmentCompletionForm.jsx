import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { jobTitleLabel } from '../lib/calendar.js'
import { useState } from 'react'
import PortalModal from './PortalModal.jsx'
import { INSTALLATION_TEXT_FIELDS } from '../../../shared/installation-report.js'
import { SMALL_HORSEPOWER_FIELDS } from '../../../shared/small-horsepower-report.js'
import {
  completionReportType,
  SMALL_HORSEPOWER_SUBTYPE,
} from '../../../shared/tasks.js'
import './fixing-report.css'

export default function EquipmentCompletionForm({
  task,
  busy,
  error,
  onClose,
  onSubmit,
}) {
  useLanguage()

  const smallHorsepower =
    completionReportType(task) === SMALL_HORSEPOWER_SUBTYPE
  const fields = smallHorsepower
    ? SMALL_HORSEPOWER_FIELDS
    : INSTALLATION_TEXT_FIELDS
  const [values, setValues] = useState(() =>
    Object.fromEntries(fields.map(({ key }) => [key, ''])),
  )
  const update = (event) =>
    setValues((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }))

  return (
    <PortalModal
      title={
        smallHorsepower
          ? t('Device completion report')
          : t('Installation completion report')
      }
      id={
        smallHorsepower
          ? 'small-horsepower-completion'
          : 'installation-completion'
      }
      busy={busy}
      onClose={onClose}
    >
      <p className="muted report-intro">
        {t('Complete the report for ')}
        {jobTitleLabel(task.title)}
        {smallHorsepower
          ? t(
              ' to finish this job, then share the QR code with the customer to review and confirm the report.',
            )
          : t(
              ' to finish this job, then share the QR code with the customer to review and confirm the installation.',
            )}
      </p>
      <form
        className="equipment-report-form"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit(
            Object.fromEntries(
              fields.map(({ key, type }) => [
                key,
                type === 'number' ? Number(values[key]) : values[key],
              ]),
            ),
          )
        }}
      >
        <fieldset disabled={busy}>
          <legend>
            {smallHorsepower ? t('Device details') : t('Installation details')}
          </legend>
          <div className="report-fields">
            {fields.map(
              ({
                key,
                label,
                type = 'text',
                min,
                max,
                maxLength,
                multiline,
                placeholder,
              }) => (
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
                      dir={type === 'number' ? 'ltr' : 'auto'}
                      name={key}
                      type={type}
                      required
                      min={min}
                      max={max}
                      step={type === 'number' ? 1 : undefined}
                      inputMode={type === 'number' ? 'numeric' : undefined}
                      maxLength={maxLength}
                      value={values[key]}
                      onChange={update}
                      autoComplete="off"
                      autoFocus={key === fields[0].key}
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
            {smallHorsepower
              ? t('Saving completion report…')
              : t('Saving installation report…')}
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
