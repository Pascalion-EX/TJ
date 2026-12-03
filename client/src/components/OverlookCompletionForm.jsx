import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { jobTitleLabel } from '../lib/calendar.js'
import { useState } from 'react'
import PortalModal from './PortalModal.jsx'
import {
  OVERLOOK_TEXT_FIELDS,
  OVERLOOK_ACCEPTANCE_OPTIONS,
  MAX_OVERLOOK_NOTES_LENGTH,
} from '../../../shared/overlook-report.js'
import './fixing-report.css'

export default function OverlookCompletionForm({
  task,
  busy,
  error,
  onClose,
  onSubmit,
}) {
  useLanguage()

  const [values, setValues] = useState(() => ({
    ...Object.fromEntries(OVERLOOK_TEXT_FIELDS.map(({ key }) => [key, ''])),
    price: '',
    customerAcceptance: '',
    rejectionNotes: '',
  }))
  const update = (event) => {
    const { name, value } = event.target
    setValues((current) => ({
      ...current,
      [name]: value,
      ...(name === 'customerAcceptance' && value === 'Yes'
        ? { rejectionNotes: '' }
        : {}),
    }))
  }

  return (
    <PortalModal
      title={t('Overlook completion report')}
      id="overlook-completion"
      busy={busy}
      onClose={onClose}
    >
      <p className="muted report-intro">
        {t('Complete the report for ')}
        {jobTitleLabel(task.title)}
        {t(
          ' to finish this job, then share the QR code with the customer to review and confirm the report.',
        )}
      </p>
      <form
        className="overlook-report-form"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit({
            ...values,
            price: Number(values.price),
            rejectionNotes:
              values.customerAcceptance === 'No' ? values.rejectionNotes : '',
          })
        }}
      >
        <fieldset disabled={busy}>
          <legend>{t('Recommendations and price')}</legend>
          <div className="report-fields">
            <label>
              {t('Price')}
              <input
                dir="ltr"
                name="price"
                type="number"
                inputMode="numeric"
                min="0"
                max={Number.MAX_SAFE_INTEGER}
                step="1"
                required
                autoFocus
                value={values.price}
                onChange={update}
              />
            </label>
            {OVERLOOK_TEXT_FIELDS.map(
              ({ key, label, maxLength, multiline }) => (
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
                    />
                  )}
                </label>
              ),
            )}
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>{t('Customer acceptance')}</legend>
          <div className="overlook-acceptance-options">
            {OVERLOOK_ACCEPTANCE_OPTIONS.map((value) => (
              <label key={value}>
                <input
                  dir="auto"
                  type="radio"
                  name="customerAcceptance"
                  value={value}
                  required
                  checked={values.customerAcceptance === value}
                  onChange={update}
                />
                {t(value)}
              </label>
            ))}
          </div>
          {values.customerAcceptance === 'No' && (
            <label className="overlook-rejection-notes">
              {t('Why did the customer not agree?')}
              <textarea
                dir="auto"
                name="rejectionNotes"
                required
                maxLength={MAX_OVERLOOK_NOTES_LENGTH}
                rows={3}
                placeholder={t(
                  'Explain why the customer did not accept the recommendation.',
                )}
                value={values.rejectionNotes}
                onChange={update}
              />
            </label>
          )}
        </fieldset>
        {error && (
          <p className="admin-alert error" role="alert">
            {t(error)}
          </p>
        )}
        {busy && (
          <p className="muted" role="status">
            {t('Saving overlook report…')}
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
