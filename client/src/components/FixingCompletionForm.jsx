import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { jobTitleLabel } from '../lib/calendar.js'
import { useCallback, useState } from 'react'
import PortalModal from './PortalModal.jsx'
import {
  FIXING_TEXT_FIELDS,
  MAX_FIXING_PARTS,
  MAX_REPORT_AMOUNT,
  MAX_PHOTOS_PER_STAGE,
  MAX_PHOTO_BYTES,
  PHOTO_STAGES,
  partsTotal,
} from '../../../shared/fixing-report.js'
import './fixing-report.css'

function PhotoPreview({ file, onRemove, disabled, stage }) {
  useLanguage()

  const previewRef = useCallback(
    (node) => {
      if (!node) return
      const url = URL.createObjectURL(file)
      node.src = url
      return () => URL.revokeObjectURL(url)
    },
    [file],
  )
  return (
    <div className="report-photo-preview">
      <img
        ref={previewRef}
        alt={t('{stage} repair: {name}', { stage: t(stage), name: file.name })}
      />
      <button
        type="button"
        className="text-button danger-text"
        disabled={disabled}
        onClick={onRemove}
      >
        {t('Remove ')}
        <span className="report-file-name">{file.name}</span>
      </button>
    </div>
  )
}

export default function FixingCompletionForm({
  task,
  busy,
  error,
  onClose,
  onSubmit,
}) {
  useLanguage()

  const [values, setValues] = useState(() => ({
    ...Object.fromEntries(
      FIXING_TEXT_FIELDS.map(({ key }) => [
        key,
        key === 'address' ? task.address || '' : '',
      ]),
    ),
    amountPaid: '',
    notes: '',
    parts: [],
  }))
  const [photos, setPhotos] = useState({ before: [], after: [] })
  const [photoErrors, setPhotoErrors] = useState({ before: '', after: '' })
  const update = (event) =>
    setValues((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }))

  function selectPhotos(stage, event) {
    const selected = [...event.target.files]
    event.target.value = ''
    let message = ''
    if (selected.length > MAX_PHOTOS_PER_STAGE)
      message = 'Choose up to three photos for each stage.'
    else if (
      selected.some(
        (file) =>
          file.size > MAX_PHOTO_BYTES ||
          !['image/jpeg', 'image/png', 'image/webp'].includes(file.type),
      )
    )
      message = 'Choose JPEG, PNG, or WebP photos, up to 8 MB each.'
    setPhotoErrors((current) => ({ ...current, [stage]: message }))
    if (!message) setPhotos((current) => ({ ...current, [stage]: selected }))
  }

  function updatePart(index, key, value) {
    setValues((current) => ({
      ...current,
      parts: current.parts.map((part, position) =>
        position === index ? { ...part, [key]: value } : part,
      ),
    }))
  }

  function submit(event) {
    event.preventDefault()
    if (!Object.values(photoErrors).some(Boolean)) onSubmit(values, photos)
  }

  return (
    <PortalModal
      title={t('Fixing completion report')}
      id="fixing-completion"
      busy={busy}
      onClose={onClose}
    >
      <p className="muted report-intro">
        {t('Complete the report for ')}
        {jobTitleLabel(task.title)}
        {t(' to finish this job. Photos and extra notes are optional.')}
      </p>
      <form className="fixing-report-form" onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy}>
          <legend>{t('Customer and device')}</legend>
          <div className="report-fields">
            {FIXING_TEXT_FIELDS.filter(({ key }) => key !== 'deviceStatus').map(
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
                      aria-label={t(label)}
                      required
                      maxLength={maxLength}
                      value={values[key]}
                      onChange={update}
                      rows={2}
                    />
                  ) : (
                    <input
                      dir="auto"
                      name={key}
                      required
                      maxLength={maxLength}
                      value={values[key]}
                      onChange={update}
                      placeholder={
                        key === 'horsepower'
                          ? t('e.g. 1.5 HP, or Not applicable')
                          : undefined
                      }
                      autoComplete={key === 'customerName' ? 'name' : 'off'}
                      autoFocus={key === 'customerName'}
                    />
                  )}
                </label>
              ),
            )}
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>{t('Parts used')}</legend>
          <p className="muted report-help">
            {t(
              'Add each part and its price. Leave the list empty if no parts were used. Use the same currency for all amounts.',
            )}
          </p>
          {values.parts.map((part, index) => (
            <div className="report-part" key={index}>
              <label>
                {t('Part ')}
                {index + 1}
                <input
                  dir="auto"
                  required
                  maxLength={140}
                  value={part.name}
                  onChange={(event) =>
                    updatePart(index, 'name', event.target.value)
                  }
                />
              </label>
              <label>
                {t('Price')}
                <input
                  dir="ltr"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max={MAX_REPORT_AMOUNT}
                  step="0.01"
                  required
                  value={part.price}
                  onChange={(event) =>
                    updatePart(index, 'price', event.target.value)
                  }
                />
              </label>
              <button
                type="button"
                className="text-button danger-text"
                aria-label={t('Remove part {value0}', { value0: index + 1 })}
                onClick={() =>
                  setValues((current) => ({
                    ...current,
                    parts: current.parts.filter(
                      (_, position) => position !== index,
                    ),
                  }))
                }
              >
                {t('Remove')}
              </button>
            </div>
          ))}
          <div className="report-parts-summary">
            <button
              type="button"
              className="secondary-button"
              disabled={busy || values.parts.length >= MAX_FIXING_PARTS}
              onClick={() =>
                setValues((current) => ({
                  ...current,
                  parts: [...current.parts, { name: '', price: '' }],
                }))
              }
            >
              {t('Add part')}
            </button>
            <span>
              {t('Total parts cost:')}{' '}
              <strong>{partsTotal(values.parts).toFixed(2)}</strong>
            </span>
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>{t('Before and after photos (optional)')}</legend>
          <p className="muted report-help">
            {t(
              'Up to three photos for each stage. JPEG, PNG, or WebP, up to 8 MB each. Choose files again to replace a selection.',
            )}
          </p>
          <div className="report-fields">
            {PHOTO_STAGES.map((stage) => (
              <div className="report-photo-group" key={stage}>
                <label>
                  {stage === 'before' ? t('Before fixing') : t('After fixing')}
                  <input
                    dir="auto"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={(event) => selectPhotos(stage, event)}
                  />
                </label>
                {photoErrors[stage] && (
                  <p className="report-field-error" role="alert">
                    {t(photoErrors[stage])}
                  </p>
                )}
                <div className="report-photo-grid">
                  {photos[stage].map((file, index) => (
                    <PhotoPreview
                      key={`${file.name}:${file.lastModified}:${index}`}
                      file={file}
                      disabled={busy}
                      stage={stage}
                      onRemove={() =>
                        setPhotos((current) => ({
                          ...current,
                          [stage]: current[stage].filter(
                            (_, position) => position !== index,
                          ),
                        }))
                      }
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>{t('Result and payment')}</legend>
          <div className="report-fields">
            <label>
              {t('Amount paid')}
              <input
                dir="ltr"
                name="amountPaid"
                type="number"
                inputMode="decimal"
                min="0"
                max={MAX_REPORT_AMOUNT}
                step="0.01"
                required
                value={values.amountPaid}
                onChange={update}
              />
            </label>
            <label className="report-wide">
              {t('Device status after fixing')}
              <textarea
                dir="auto"
                name="deviceStatus"
                required
                maxLength={1000}
                rows={3}
                placeholder={t(
                  'Describe how the device is working after the repair.',
                )}
                value={values.deviceStatus}
                onChange={update}
              />
            </label>
            <label className="report-wide">
              {t('Extra notes (optional)')}
              <textarea
                dir="auto"
                name="notes"
                maxLength={2000}
                rows={3}
                value={values.notes}
                onChange={update}
              />
            </label>
          </div>
        </fieldset>
        {error && (
          <p className="admin-alert error" role="alert">
            {t(error)}
          </p>
        )}
        {busy && (
          <p className="muted" role="status">
            {t('Saving report and photos…')}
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
          <button
            className="primary-button"
            disabled={busy || Object.values(photoErrors).some(Boolean)}
          >
            {busy ? t('Submitting…') : t('Submit report and finish job')}
          </button>
        </div>
      </form>
    </PortalModal>
  )
}
