import { t, setPageTitle, formatNumber } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useAuth } from '../lib/auth.js'
import { hasRole } from '../../../shared/roles.js'
import { permissionsFor } from '../../../shared/role-permissions.js'
import {
  calculateJobPayment,
  isJobCost,
  MAX_JOB_COST,
} from '../../../shared/job-payment.js'
import {
  FIXING_MAINTENANCE_TYPES,
  JOB_TITLES,
  MAX_CUSTOM_JOB_DESCRIPTION_LENGTH,
  TASK_STATUS_LABELS,
  taskTypeOptions,
} from '../../../shared/tasks.js'
import {
  calendarTime,
  daySlot,
  employeeTone,
  eventOnDay,
  eventTimeLabel,
  INPUT_FORMAT,
  jobTitleLabel,
  monthDays,
  slotRange,
  taskAddressUrl,
  taskTypeLabel,
} from '../lib/calendar.js'
import Icon from '../components/PortalIcon.jsx'
import PortalModal from '../components/PortalModal.jsx'
import TaskStatus from '../components/TaskStatus.jsx'
import TaskCompletionReport from '../components/TaskCompletionReport.jsx'
import './calendar.css'

function TaskAddress({ address }) {
  useLanguage()

  const url = taskAddressUrl(address)
  if (!url) return null
  return (
    <a
      className="task-address"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('Open {address} in Maps (opens in a new tab)', {
        address: address,
      })}
    >
      <Icon name="mapPin" />
      <bdi>{address}</bdi>
    </a>
  )
}

function useAvailability(
  slot,
  revision,
  onError,
  { enabled = true, includeJobPayment = false } = {},
) {
  let range, validationError
  try {
    range = slotRange(slot)
  } catch (error) {
    validationError = error.message
  }
  const key = range ? `${range.startAt}:${range.endAt}` : ''
  const [result, setResult] = useState(null)
  const startAt = range?.startAt
  const endAt = range?.endAt
  useEffect(() => {
    if (!enabled || !startAt || !endAt) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const query = new URLSearchParams({ startAt, endAt })
      if (includeJobPayment) query.set('jobPayment', 'true')
      api(`/mod/availability?${query}`, {
        signal: controller.signal,
        cache: 'no-store',
      })
        .then((data) => {
          if (!controller.signal.aborted) setResult({ key, ...data })
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            onError(error)
            setResult({ key, error: error.message })
          }
        })
    }, 200)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [startAt, endAt, key, revision, onError, enabled, includeJobPayment])
  if (validationError)
    return { loading: false, error: validationError, available: [], busy: [] }
  if (result?.key !== key) return { loading: true, available: [], busy: [] }
  return { loading: false, available: [], busy: [], ...result }
}

const paymentAmount = (amount) =>
  formatNumber(amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const paymentRate = (percentage) =>
  formatNumber(percentage / 100, { style: 'percent' })

function TimeFields({ slot, onChange, disabled = false, prefix = '' }) {
  useLanguage()

  return (
    <div className="calendar-time-fields">
      <label>
        {t('Start time')}
        <input
          dir="ltr"
          aria-label={t('{prefix}Start time', { prefix: t(prefix) })}
          type="datetime-local"
          value={slot.start}
          required
          disabled={disabled}
          onChange={(event) => onChange({ ...slot, start: event.target.value })}
        />
      </label>
      <label>
        {t('End time')}
        <input
          dir="ltr"
          aria-label={t('{prefix}End time', { prefix: t(prefix) })}
          type="datetime-local"
          value={slot.end}
          required
          disabled={disabled}
          onChange={(event) => onChange({ ...slot, end: event.target.value })}
        />
      </label>
    </div>
  )
}

function NewEvent({ initial, onClose, onCreated, onSessionError }) {
  useLanguage()

  const [slot, setSlot] = useState(initial.slot)
  const [employeeId, setEmployeeId] = useState(initial.employeeId || '')
  const [title, setTitle] = useState('')
  const [type, setType] = useState('')
  const [maintenanceType, setMaintenanceType] = useState('')
  const [customJobDescription, setCustomJobDescription] = useState('')
  const [address, setAddress] = useState('')
  const [baseCost, setBaseCost] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const availability = useAvailability(slot, revision, onSessionError, {
    includeJobPayment: true,
  })
  const employee = availability.available.find(
    (employee) => employee._id === employeeId,
  )
  const payment =
    employee && baseCost !== '' && isJobCost(Number(baseCost))
      ? calculateJobPayment(
          Number(baseCost),
          employee.monthlyJobCount >= employee.jobsPerMonth
            ? employee.extraPaymentPercentage
            : 0,
        )
      : null

  async function submit(event) {
    event.preventDefault()
    if (!employee) {
      setError('Choose an employee who is available for the entire event.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const body = {
        title,
        type,
        address,
        baseCost: Number(baseCost),
        notes,
        employeeId,
        ...slotRange(slot),
      }
      if (type === 'custom' && customJobDescription.trim())
        body.customJobDescription = customJobDescription.trim()
      if (type === 'Fixing' && maintenanceType)
        body.maintenanceType = maintenanceType
      const { event } = await api('/mod/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      onCreated(event)
    } catch (error) {
      onSessionError(error)
      setError(error.message)
      if (error.status === 409) setRevision((value) => value + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <PortalModal title={t('Create event')} busy={busy} onClose={onClose}>
      <p className="muted modal-intro">
        {t(
          'Schedule a job and assign an available employee. All times are Cairo time.',
        )}
      </p>
      <form onSubmit={submit}>
        <fieldset className="user-fields" disabled={busy}>
          <label>
            {t('Job title')}
            <select
              name="title"
              autoFocus
              value={title}
              onChange={(event) => {
                setTitle(event.target.value)
                setType('')
                setMaintenanceType('')
                setCustomJobDescription('')
              }}
              required
            >
              <option value="">{t('Choose a job title')}</option>
              {JOB_TITLES.map((title) => (
                <option key={title} value={title}>
                  {jobTitleLabel(title)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Task type')}
            <select
              name="type"
              value={type}
              onChange={(event) => {
                setType(event.target.value)
                setMaintenanceType('')
              }}
              disabled={!title}
              required
            >
              <option value="">{t('Choose a task type')}</option>
              {Object.entries(taskTypeOptions(title)).map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
          {type === 'Fixing' && (
            <label>
              {t('Maintenance type (optional)')}
              <select
                name="maintenanceType"
                value={maintenanceType}
                onChange={(event) => setMaintenanceType(event.target.value)}
              >
                <option value="">{t('Choose a maintenance type')}</option>
                {Object.entries(FIXING_MAINTENANCE_TYPES).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ),
                )}
              </select>
            </label>
          )}
          {type === 'custom' && (
            <label>
              {t('Custom job description (optional)')}
              <textarea
                name="customJobDescription"
                dir="auto"
                value={customJobDescription}
                onChange={(event) =>
                  setCustomJobDescription(event.target.value)
                }
                maxLength={MAX_CUSTOM_JOB_DESCRIPTION_LENGTH}
                rows={3}
              />
            </label>
          )}
          <label>
            {t('Address')}
            <input
              dir="auto"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              required
              maxLength={500}
              autoComplete="street-address"
              placeholder={t('Street, building, area, and city')}
            />
          </label>
          {address.trim() && (
            <div className="field-hint">
              <TaskAddress address={address.trim()} />
            </div>
          )}
          <TimeFields
            slot={slot}
            onChange={setSlot}
            disabled={busy}
            prefix="Event "
          />
          <label>
            {t('Assigned employee')}
            <select
              aria-label={t('Assigned employee')}
              value={employeeId}
              onChange={(event) => setEmployeeId(event.target.value)}
              required
              disabled={
                busy || availability.loading || Boolean(availability.error)
              }
            >
              <option value="">
                {availability.loading
                  ? t('Checking availability…')
                  : t('Choose an available employee')}
              </option>
              <optgroup label="Available">
                {availability.available.map((employee) => (
                  <option key={employee._id} value={employee._id}>
                    {employee.publicName}
                  </option>
                ))}
              </optgroup>
              {availability.busy.length > 0 && (
                <optgroup label="Busy">
                  {availability.busy.map(({ employee }) => (
                    <option disabled key={employee._id} value={employee._id}>
                      {employee.publicName}
                      {t(' — busy')}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          {!availability.loading && !availability.error && (
            <p className="field-hint">
              {availability.available.length}
              {t(' available ·')} {availability.busy.length}
              {t(' busy during this time')}
            </p>
          )}
          {!availability.loading &&
            !availability.error &&
            !availability.available.length &&
            !availability.busy.length && (
              <p className="field-hint">
                {t(
                  'No employees yet. A Director can create an Employee account in the Director panel.',
                )}
              </p>
            )}
          {availability.busy.length > 0 && (
            <div className="form-conflicts">
              <strong>{t('Already scheduled')}</strong>
              {availability.busy.map(({ employee, events }) => (
                <p key={employee._id}>
                  {employee.publicName}:{' '}
                  {events
                    .map(
                      (event) =>
                        `${jobTitleLabel(event.title)} (${eventTimeLabel(event)})`,
                    )
                    .join(', ')}
                </p>
              ))}
            </div>
          )}
          <label>
            {t('Base job cost')}
            <input
              name="baseCost"
              type="number"
              min={0}
              max={MAX_JOB_COST}
              step="0.01"
              value={baseCost}
              onChange={(event) => setBaseCost(event.target.value)}
              required
            />
          </label>
          <div className="job-payment-preview" aria-live="polite">
            {employee?.extraPaymentPercentage > 0 && (
              <p>
                {t('{count} assigned this month · {limit} before extra pay', {
                  count: formatNumber(employee.monthlyJobCount),
                  limit: formatNumber(employee.jobsPerMonth),
                })}
              </p>
            )}
            {payment && (
              <dl>
                <div>
                  <dt>
                    {t('Extra payment ({percentage})', {
                      percentage: paymentRate(payment.extraPaymentPercentage),
                    })}
                  </dt>
                  <dd>{paymentAmount(payment.extraPayment)}</dd>
                </div>
                <div>
                  <dt>{t('Estimated total to pay')}</dt>
                  <dd>{paymentAmount(payment.totalPayment)}</dd>
                </div>
              </dl>
            )}
          </div>
          <label>
            {t('Notes (optional)')}
            <textarea
              dir="auto"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={2000}
              rows={3}
              placeholder={t('Details the team should know')}
            />
          </label>
        </fieldset>
        {(error || availability.error) && (
          <p className="admin-alert error" role="alert">
            {t(error) || t(availability.error)}
          </p>
        )}
        {availability.error && (
          <button
            className="text-button"
            type="button"
            onClick={() => setRevision((value) => value + 1)}
          >
            {t('Retry availability')}
          </button>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={onClose}
          >
            {t('Cancel')}
          </button>
          <button
            className="primary-button"
            disabled={
              busy ||
              availability.loading ||
              !employee ||
              Boolean(availability.error)
            }
          >
            {busy ? t('Creating…') : t('Create event')}
          </button>
        </div>
      </form>
    </PortalModal>
  )
}

function EventEditForm({ busy, changed, error, onCancel, onSubmit, children }) {
  useLanguage()

  return (
    <form className="event-edit-form" onSubmit={onSubmit}>
      <div className="calendar-time-fields">{children}</div>
      {error && (
        <p className="admin-alert error" role="alert">
          {t(error)}
        </p>
      )}
      <div className="event-edit-actions">
        <button
          type="button"
          className="secondary-button"
          disabled={busy}
          onClick={onCancel}
        >
          {t('Cancel')}
        </button>
        <button
          type="submit"
          className="primary-button"
          disabled={busy || !changed}
        >
          {busy ? t('Saving…') : t('Save changes')}
        </button>
      </div>
    </form>
  )
}

function EventDetails({
  event,
  onClose,
  onDeleted,
  onUpdated,
  onSessionError,
  seeAvailability,
  canCancel,
  canEditEndTime,
  canEditStatus,
}) {
  useLanguage()

  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState(null)
  const [savedField, setSavedField] = useState('')
  const editInput = useRef(null)
  const editButton = useRef(null)
  const editingStatus = canEditStatus && draft?.field === 'status'
  const editingEndTime = canEditEndTime && draft?.field === 'endAt'
  const editing = editingStatus || editingEndTime
  const slot = {
    start: calendarTime(event.startAt).toFormat(INPUT_FORMAT, {
      locale: 'en',
      numberingSystem: 'latn',
    }),
    end: calendarTime(event.endAt).toFormat(INPUT_FORMAT, {
      locale: 'en',
      numberingSystem: 'latn',
    }),
  }
  const availability = useAvailability(slot, 0, onSessionError, {
    enabled: seeAvailability,
  })

  useEffect(() => {
    if (!editing) return
    const button = editButton.current
    editInput.current?.focus()
    return () => {
      if (button?.isConnected) button.focus()
    }
  }, [editing])

  function closeEditor() {
    setDraft(null)
    setError('')
  }

  function toggleEditor(field, value, button) {
    if (draft?.field === field) {
      closeEditor()
      return
    }
    editButton.current = button
    setConfirm(false)
    setError('')
    setSavedField('')
    setDraft({ field, value })
  }

  function changeDraft(change) {
    setDraft({ ...draft, value: change.target.value })
  }

  async function saveEdit(submission) {
    submission.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body = editingStatus
        ? { status: draft.value }
        : { endAt: slotRange({ ...slot, end: draft.value }).endAt }
      const { event: updated } = await api(
        `/mod/events/${event._id}${editingStatus ? '/status' : ''}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      )
      onUpdated(updated)
      setSavedField(draft.field)
      closeEditor()
    } catch (error) {
      onSessionError(error)
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    setBusy(true)
    setError('')
    try {
      await api(`/mod/events/${event._id}`, { method: 'DELETE' })
      onDeleted(event)
    } catch (error) {
      onSessionError(error)
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <PortalModal
      title={jobTitleLabel(event.title)}
      busy={busy}
      onClose={onClose}
    >
      <dl className="event-details">
        <div>
          <dt>{t('Status')}</dt>
          <dd>
            <div className="event-field-value">
              <TaskStatus status={event.status} />
              {canEditStatus && (
                <button
                  type="button"
                  className="text-button"
                  aria-expanded={editingStatus}
                  disabled={busy || editingEndTime}
                  onClick={(click) =>
                    toggleEditor('status', event.status, click.currentTarget)
                  }
                >
                  {t('Edit status')}
                </button>
              )}
            </div>
            {editingStatus && (
              <EventEditForm
                busy={busy}
                changed={draft.value !== event.status}
                error={error}
                onCancel={closeEditor}
                onSubmit={saveEdit}
              >
                <label>
                  {t('New status')}
                  <select
                    ref={editInput}
                    value={draft.value}
                    disabled={busy}
                    onChange={changeDraft}
                  >
                    {Object.entries(TASK_STATUS_LABELS).map(
                      ([value, label]) => (
                        <option key={value} value={value}>
                          {t(label)}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              </EventEditForm>
            )}
            {savedField === 'status' && (
              <p className="admin-alert success" role="status">
                {t('Job status updated.')}
              </p>
            )}
          </dd>
        </div>
        {event.startedAt && (
          <div>
            <dt>{t('Work started · Cairo time')}</dt>
            <dd>
              {calendarTime(event.startedAt).toFormat(
                'cccc, d LLLL yyyy · HH:mm',
              )}
            </dd>
          </div>
        )}
        {event.finishedAt && (
          <div>
            <dt>{t('Work finished · Cairo time')}</dt>
            <dd>
              {calendarTime(event.finishedAt).toFormat(
                'cccc, d LLLL yyyy · HH:mm',
              )}
            </dd>
          </div>
        )}
        {['stop', 'cancel'].includes(event.lastAction) && (
          <div>
            <dt>{t('Last work action')}</dt>
            <dd>{t('Returned to Waiting')}</dd>
          </div>
        )}
        <div>
          <dt>{t('Task type')}</dt>
          <dd>{taskTypeLabel(event)}</dd>
        </div>
        {event.customJobDescription && (
          <div>
            <dt>{t('Custom job description')}</dt>
            <dd className="event-notes" dir="auto">
              {event.customJobDescription}
            </dd>
          </div>
        )}
        <div>
          <dt>{t('Address')}</dt>
          <dd>
            {event.address ? (
              <TaskAddress address={event.address} />
            ) : (
              'Not recorded'
            )}
          </dd>
        </div>
        <div>
          <dt>{t('Assigned employee')}</dt>
          <dd>
            {event.employee.publicName}
            {event.employee.removed ? t(' (account removed)') : ''}
          </dd>
        </div>
        <div>
          <dt>{t('Starts · Cairo time')}</dt>
          <dd>
            {calendarTime(event.startAt).toFormat('cccc, d LLLL yyyy · HH:mm')}
          </dd>
        </div>
        <div>
          <dt>{t('Ends · Cairo time')}</dt>
          <dd>
            <div className="event-field-value">
              <time dateTime={event.endAt}>
                {calendarTime(event.endAt).toFormat(
                  'cccc, d LLLL yyyy · HH:mm',
                )}
              </time>
              {canEditEndTime && (
                <button
                  type="button"
                  className="text-button"
                  aria-expanded={editingEndTime}
                  disabled={busy || editingStatus}
                  onClick={(click) =>
                    toggleEditor('endAt', slot.end, click.currentTarget)
                  }
                >
                  {t('Edit end time')}
                </button>
              )}
            </div>
            {editingEndTime && (
              <EventEditForm
                busy={busy}
                changed={draft.value !== slot.end}
                error={error}
                onCancel={closeEditor}
                onSubmit={saveEdit}
              >
                <label>
                  {t('New end time · Cairo time')}
                  <input
                    ref={editInput}
                    type="datetime-local"
                    dir="ltr"
                    value={draft.value}
                    required
                    disabled={busy}
                    onChange={changeDraft}
                  />
                </label>
              </EventEditForm>
            )}
            {savedField === 'endAt' && (
              <p className="admin-alert success" role="status">
                {t('End time updated.')}
              </p>
            )}
          </dd>
        </div>
        {event.expiresAt && (
          <div>
            <dt>{t('Expiry date · Cairo time')}</dt>
            <dd>
              <time dateTime={event.expiresAt}>
                {calendarTime(event.expiresAt).toFormat(
                  'cccc, d LLLL yyyy · HH:mm',
                )}
              </time>
            </dd>
          </div>
        )}
        {event.payment && (
          <>
            <div>
              <dt>{t('Base job cost')}</dt>
              <dd>{paymentAmount(event.payment.baseCost)}</dd>
            </div>
            <div>
              <dt>
                {t('Extra payment ({percentage})', {
                  percentage: paymentRate(event.payment.extraPaymentPercentage),
                })}
              </dt>
              <dd>{paymentAmount(event.payment.extraPayment)}</dd>
            </div>
            <div>
              <dt>{t('Total to pay')}</dt>
              <dd>{paymentAmount(event.payment.totalPayment)}</dd>
            </div>
          </>
        )}
        {event.notes && (
          <div>
            <dt>{t('Notes')}</dt>
            <dd className="event-notes">{event.notes}</dd>
          </div>
        )}
      </dl>
      <TaskCompletionReport
        report={event.completionReport}
        confirmation={event.customerConfirmation}
      />
      {seeAvailability && (
        <div className="detail-availability">
          <strong>{t('Other employees available at this time')}</strong>
          {availability.loading ? (
            <p role="status">{t('Checking availability…')}</p>
          ) : availability.error ? (
            <p role="alert">{t(availability.error)}</p>
          ) : (
            <p>
              {availability.available
                .map((employee) => employee.publicName)
                .join(', ') || t('No other employees are available.')}
            </p>
          )}
        </div>
      )}
      {error && !editing && (
        <p className="admin-alert error" role="alert">
          {t(error)}
        </p>
      )}
      {canCancel && confirm && (
        <p className="cancel-question">
          {t('Cancel this event and free the employee’s time?')}
        </p>
      )}
      <div className="modal-actions">
        <button className="secondary-button" disabled={busy} onClick={onClose}>
          {t('Close')}
        </button>
        {canCancel &&
          !editing &&
          (confirm ? (
            <button
              className="danger-button"
              disabled={busy || event.status === 'in_progress'}
              onClick={cancel}
            >
              {busy ? t('Cancelling…') : t('Yes, cancel event')}
            </button>
          ) : (
            <button
              className="text-button danger-text"
              disabled={event.status === 'in_progress'}
              onClick={() => setConfirm(true)}
            >
              {t('Cancel event')}
            </button>
          ))}
      </div>
    </PortalModal>
  )
}

function AvailabilityPanel({
  slot,
  onSlotChange,
  revision,
  onRetry,
  onError,
  onAssign,
  onDetails,
  standalone = false,
}) {
  useLanguage()
  const availability = useAvailability(slot, revision, onError)
  const Heading = standalone ? 'h1' : 'h2'
  return (
    <aside
      className="availability-card"
      id="team-availability"
      tabIndex={-1}
      aria-labelledby="availability-title"
    >
      <div className="availability-heading">
        <span className="availability-symbol">
          <Icon name="users" />
        </span>
        <div>
          <Heading id="availability-title">{t('Team availability')}</Heading>
          <p className="muted">{t('Find someone for this time.')}</p>
        </div>
      </div>
      <TimeFields slot={slot} onChange={onSlotChange} prefix="Availability " />
      <p className="availability-rule">
        {t(
          'Availability is based on scheduled jobs. All times are Cairo time.',
        )}
      </p>
      {availability.loading ? (
        <p className="availability-loading" role="status">
          {t('Checking employees…')}
        </p>
      ) : availability.error ? (
        <div className="admin-alert error" role="alert">
          {t(availability.error)}
          <button className="text-button" onClick={onRetry}>
            {t('Retry')}
          </button>
        </div>
      ) : (
        <>
          <div className="availability-section-label">
            <span className="status-dot" />
            {t('Available')}
            <span>{availability.available.length}</span>
          </div>
          {availability.available.length ? (
            availability.available.map((employee) => (
              <div className="availability-person" key={employee._id}>
                <span className={`avatar ${employeeTone(employee._id)}`}>
                  {employee.publicName.slice(0, 1).toUpperCase()}
                </span>
                <div>
                  <strong>{employee.publicName}</strong>
                  <span>{t('Free for the full time slot')}</span>
                </div>
                {onAssign && (
                  <button
                    className="text-button assign-button"
                    onClick={() => onAssign(employee._id)}
                    aria-label={t('Assign {publicName}', {
                      publicName: employee.publicName,
                    })}
                  >
                    {t('Assign')}
                    <Icon name="plus" />
                  </button>
                )}
              </div>
            ))
          ) : (
            <p className="availability-empty">
              {t('No employees available for this time.')}
            </p>
          )}
          <div className="availability-section-label busy-label">
            <span className="status-dot" />
            {t('Already on a job')}
            <span>{availability.busy.length}</span>
          </div>
          {availability.busy.length ? (
            availability.busy.map(({ employee, events }) => (
              <div className="busy-person" key={employee._id}>
                <div className="availability-person">
                  <span className={`avatar ${employeeTone(employee._id)}`}>
                    {employee.publicName.slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <strong>{employee.publicName}</strong>
                    <span>{t('Busy during this time')}</span>
                  </div>
                  <span className="busy-tag">{t('Busy')}</span>
                </div>
                {onDetails && events.length > 0 && (
                  <div className="busy-jobs">
                    {events.map((event) => (
                      <div key={event._id}>
                        <button onClick={() => onDetails(event)}>
                          <strong>{jobTitleLabel(event.title)}</strong>
                          <TaskStatus status={event.status} />
                          <span>
                            {eventTimeLabel(event)}
                            {event.type && ` · ${taskTypeLabel(event)}`}
                          </span>
                        </button>
                        <TaskAddress address={event.address} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          ) : (
            <p className="availability-empty">{t('No overlapping jobs.')}</p>
          )}
          {!availability.available.length && !availability.busy.length && (
            <p className="availability-rule">
              {t('A Director can add Employee accounts in the Director panel.')}
            </p>
          )}
        </>
      )}
    </aside>
  )
}

function useCalendarAccessError() {
  const { clearSession, refreshAccess } = useAuth()
  return useCallback(
    (error) => {
      if (error.status === 401)
        clearSession('Please sign in again to continue.')
      else if (error.status === 403) void refreshAccess()
    },
    [clearSession, refreshAccess],
  )
}

export function AvailabilityPage() {
  const [slot, setSlot] = useState(() => daySlot(calendarTime().toISODate()))
  const [revision, setRevision] = useState(0)
  const onError = useCalendarAccessError()
  useEffect(() => setPageTitle('TJ | Team availability'), [])

  return (
    <main className="scheduler standalone-availability">
      <AvailabilityPanel
        slot={slot}
        onSlotChange={setSlot}
        revision={revision}
        onRetry={() => setRevision((value) => value + 1)}
        onError={onError}
        standalone
      />
    </main>
  )
}

export default function ModeratorCalendar() {
  useLanguage()

  const today = calendarTime().toISODate()
  const [selectedDay, setSelectedDay] = useState(today)
  const [monthExpanded, setMonthExpanded] = useState(false)
  const [slot, setSlot] = useState(() => daySlot(today))
  const [revision, setRevision] = useState(0)
  const [poll, setPoll] = useState(0)
  const [snapshot, setSnapshot] = useState(null)
  const [editor, setEditor] = useState(null)
  const [details, setDetails] = useState(null)
  const [notice, setNotice] = useState(null)
  const { session } = useAuth()
  const { seeAvailability } = permissionsFor(session.user)
  const canEditEndTime = hasRole(session.user, 'Moderator')
  const canEditStatus = hasRole(session.user)
  const canCreate = seeAvailability && canEditEndTime
  const canCancel = hasRole(session.user, 'Moderator', 'upperEmployee')
  const visibleMonth = calendarTime(selectedDay).startOf('month')
  const days = monthDays(selectedDay)
  const from = days[0].toUTC().toISO()
  const to = days[41].plus({ days: 1 }).toUTC().toISO()
  const key = `${from}:${to}:${revision}:${poll}`
  const loading = snapshot?.from !== from || snapshot?.to !== to
  const events = loading ? [] : snapshot.events || []
  const error = !loading && snapshot.error
  const selectedEvents = events.filter((event) =>
    eventOnDay(event, selectedDay),
  )
  const createDate = slot.start ? calendarTime(slot.start) : null
  const monthCount = events.filter(
    (event) =>
      calendarTime(event.startAt) < visibleMonth.plus({ months: 1 }) &&
      calendarTime(event.endAt) > visibleMonth,
  ).length

  useEffect(() => {
    setPageTitle('TJ | Moderator calendar')
    const refresh = () => {
      if (document.visibilityState === 'visible') setPoll((value) => value + 1)
    }
    const timer = window.setInterval(refresh, 10000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const onSessionError = useCalendarAccessError()

  useEffect(() => {
    const controller = new AbortController()
    api(`/mod/events?${new URLSearchParams({ from, to })}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((data) => {
        if (!controller.signal.aborted) setSnapshot({ key, from, to, ...data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          onSessionError(error)
          setSnapshot((previous) => ({
            ...(error.status !== 403 &&
            previous?.from === from &&
            previous?.to === to
              ? previous
              : {}),
            key,
            from,
            to,
            error: error.message,
          }))
        }
      })
    return () => controller.abort()
  }, [from, to, key, onSessionError])
  function selectDay(day, { keepMonthOpen = false } = {}) {
    if (!keepMonthOpen) setMonthExpanded(false)
    setSelectedDay(day)
    setSlot(daySlot(day))
  }
  function changeMonth(offset) {
    const day = visibleMonth.plus({ months: offset }).toISODate()
    selectDay(day, { keepMonthOpen: true })
  }
  function created(event) {
    const day = calendarTime(event.startAt).toISODate()
    setSelectedDay(day)
    setSlot({
      start: calendarTime(event.startAt).toFormat(INPUT_FORMAT, {
        locale: 'en',
        numberingSystem: 'latn',
      }),
      end: calendarTime(event.endAt).toFormat(INPUT_FORMAT, {
        locale: 'en',
        numberingSystem: 'latn',
      }),
    })
    setEditor(null)
    setRevision((value) => value + 1)
    setNotice({ event })
  }

  function updated(event) {
    setDetails(event)
    setSnapshot((previous) =>
      previous?.events
        ? {
            ...previous,
            events: previous.events.map((item) =>
              item._id === event._id ? event : item,
            ),
          }
        : previous,
    )
    setRevision((value) => value + 1)
  }

  return (
    <main className="scheduler">
      <div className="page-heading">
        <h1>{t('Team calendar')}</h1>
        {canCreate && (
          <button
            className="primary-button"
            onClick={() => setEditor({ slot })}
          >
            <Icon name="plus" />
            {createDate?.isValid
              ? t('Schedule job for {date}', {
                  date: createDate.toFormat('d LLL yyyy'),
                })
              : t('Create event')}
          </button>
        )}
      </div>
      <div className="schedule-overview">
        <span>
          <strong>{loading ? '—' : monthCount}</strong>
          {t(' jobs this month')}
        </span>
        <span>
          <strong>{loading ? '—' : selectedEvents.length}</strong>
          {t(' on the selected day')}
        </span>
        <span className="schedule-zone">
          <Icon name="clock" />
          {t('Cairo time · Africa/Cairo')}
        </span>
      </div>
      {notice && (
        <div className="admin-alert success" role="status">
          <div>
            {notice.cancelled
              ? t(
                  '{title} cancelled. The employee’s time is available again.',
                  {
                    title: jobTitleLabel(notice.event.title),
                  },
                )
              : t('{title} scheduled for {publicName}.', {
                  title: jobTitleLabel(notice.event.title),
                  publicName: notice.event.employee.publicName,
                })}
            {!notice.cancelled && notice.event.payment && (
              <div>
                {t('{amount} extra payment · {total} total to pay', {
                  amount: paymentAmount(notice.event.payment.extraPayment),
                  total: paymentAmount(notice.event.payment.totalPayment),
                })}
              </div>
            )}
          </div>
          <button
            className="icon-button"
            aria-label={t('Dismiss notification')}
            onClick={() => setNotice(null)}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      <div className="scheduler-layout">
        <div className="calendar-column">
          <section
            className={`calendar-card ${monthExpanded ? 'calendar-expanded' : ''}`}
            aria-label={t('Job calendar')}
          >
            <div className="calendar-toolbar">
              <div className="month-navigation">
                <button
                  className="icon-button"
                  aria-label={t('Previous month')}
                  onClick={() => changeMonth(-1)}
                >
                  <Icon name="chevronLeft" />
                </button>
                <h2>{visibleMonth.toFormat('LLLL yyyy')}</h2>
                <button
                  className="icon-button"
                  aria-label={t('Next month')}
                  onClick={() => changeMonth(1)}
                >
                  <Icon name="chevronRight" />
                </button>
              </div>
              <label className="calendar-mobile-date">
                <span className="sr-only">{t('Go to date')}</span>
                <input
                  dir="ltr"
                  type="date"
                  value={selectedDay}
                  onChange={(event) => {
                    if (event.target.value) selectDay(event.target.value)
                  }}
                />
              </label>
              <div className="calendar-toolbar-actions">
                <button
                  className="secondary-button calendar-today"
                  onClick={() => selectDay(today)}
                >
                  {t('Today')}
                </button>
                <button
                  type="button"
                  className="secondary-button calendar-mobile-toggle"
                  aria-expanded={monthExpanded}
                  aria-controls="team-month-grid"
                  onClick={() => setMonthExpanded((value) => !value)}
                >
                  {monthExpanded ? t('Hide month') : t('Show month')}
                </button>
                <button
                  className="icon-button calendar-refresh"
                  aria-label={t('Refresh calendar')}
                  onClick={() => setRevision((value) => value + 1)}
                >
                  <Icon name="refresh" />
                </button>
              </div>
            </div>
            {loading && (
              <p className="calendar-load" role="status">
                {t('Loading calendar…')}
              </p>
            )}
            {error && (
              <div className="admin-alert error" role="alert">
                {t(error)}
                <button
                  className="text-button"
                  onClick={() => setRevision((value) => value + 1)}
                >
                  {t('Try again')}
                </button>
              </div>
            )}
            <a
              className="calendar-agenda-skip sr-only focus:not-sr-only"
              href="#daily-agenda"
            >
              {t('Skip to daily agenda')}
            </a>
            <div
              role="grid"
              aria-label={visibleMonth.toFormat('LLLL yyyy')}
              className="month-grid"
              id="team-month-grid"
            >
              <div className="calendar-weekdays" role="row">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(
                  (day) => (
                    <span key={day} role="columnheader">
                      {t(day)}
                    </span>
                  ),
                )}
              </div>
              {Array.from({ length: 6 }, (_, week) => (
                <div className="calendar-week" role="row" key={week}>
                  {days.slice(week * 7, week * 7 + 7).map((day) => {
                    const date = day.toISODate()
                    const jobs = events.filter((event) =>
                      eventOnDay(event, date),
                    )
                    return (
                      <div
                        key={date}
                        role="gridcell"
                        aria-selected={date === selectedDay}
                        className={`calendar-day ${day.month !== visibleMonth.month ? 'outside-month' : ''} ${date === selectedDay ? 'selected-day' : ''}`}
                      >
                        <button
                          className={`day-number ${date === today ? 'is-today' : ''}`}
                          aria-label={t('{date}: {count} jobs', {
                            date: day.toFormat('cccc, d LLLL yyyy'),
                            count: formatNumber(jobs.length),
                          })}
                          aria-pressed={date === selectedDay}
                          onClick={() => selectDay(date)}
                        >
                          {formatNumber(day.day)}
                          <span className="calendar-mobile-job-count">
                            {jobs.length
                              ? t('{count} jobs', {
                                  count: formatNumber(jobs.length),
                                })
                              : ''}
                          </span>
                        </button>
                        <div className="day-events">
                          {jobs.slice(0, 2).map((event) => (
                            <button
                              className={`calendar-job ${employeeTone(event.employee._id)}`}
                              key={event._id}
                              aria-label={t('View {title}, {publicName}', {
                                title: jobTitleLabel(event.title),
                                publicName: event.employee.publicName,
                              })}
                              onClick={() => {
                                if (date !== selectedDay) selectDay(date)
                                setDetails(event)
                              }}
                            >
                              <span>
                                {calendarTime(event.startAt).toISODate() ===
                                date
                                  ? calendarTime(event.startAt).toFormat(
                                      'HH:mm',
                                    )
                                  : '↳'}
                              </span>
                              <strong>{jobTitleLabel(event.title)}</strong>
                            </button>
                          ))}
                          {jobs.length > 2 && (
                            <button
                              className="more-jobs"
                              onClick={() => selectDay(date)}
                            >
                              +{jobs.length - 2}
                              {t(' more')}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </section>
          <section
            className="calendar-agenda"
            id="daily-agenda"
            tabIndex={-1}
            aria-labelledby="agenda-title"
          >
            <div className="agenda-heading">
              <div>
                <h2 id="agenda-title">
                  {calendarTime(selectedDay).toFormat('cccc, d LLLL')}
                </h2>
                {seeAvailability && (
                  <a
                    className="calendar-availability-link"
                    href="#team-availability"
                  >
                    {t('Check team availability')}
                  </a>
                )}
              </div>
              <span className="count-badge">
                {selectedEvents.length}{' '}
                {selectedEvents.length === 1 ? t('job') : t('jobs')}
              </span>
            </div>
            {loading ? (
              <p className="agenda-empty">{t('Loading jobs…')}</p>
            ) : error ? (
              <p className="agenda-empty">
                {t('Jobs could not be loaded. Try refreshing the calendar.')}
              </p>
            ) : selectedEvents.length ? (
              selectedEvents.map((event) => (
                <div className="agenda-event" key={event._id}>
                  <button
                    className="agenda-event-summary"
                    onClick={() => setDetails(event)}
                  >
                    <span
                      className={`agenda-marker ${employeeTone(event.employee._id)}`}
                    />
                    <span className="agenda-event-body">
                      <strong>{jobTitleLabel(event.title)}</strong>
                      <TaskStatus status={event.status} />
                      <span>
                        {eventTimeLabel(event)} · {event.employee.publicName}
                        {event.type && ` · ${taskTypeLabel(event)}`}
                      </span>
                    </span>
                    <span aria-hidden="true">↗</span>
                  </button>
                  <TaskAddress address={event.address} />
                </div>
              ))
            ) : (
              <div className="agenda-empty">
                <Icon name="calendar" />
                <p>{t('No jobs scheduled for this day.')}</p>
                {canCreate && (
                  <button
                    className="text-button"
                    onClick={() => setEditor({ slot: daySlot(selectedDay) })}
                  >
                    {t('Create the first event →')}
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
        {seeAvailability && (
          <AvailabilityPanel
            slot={slot}
            onSlotChange={setSlot}
            revision={`${revision}:${poll}`}
            onRetry={() => setRevision((value) => value + 1)}
            onError={onSessionError}
            onAssign={
              canCreate
                ? (employeeId) => setEditor({ slot, employeeId })
                : undefined
            }
            onDetails={setDetails}
          />
        )}
      </div>
      {canCreate && editor && (
        <NewEvent
          initial={editor}
          onClose={() => setEditor(null)}
          onCreated={created}
          onSessionError={onSessionError}
        />
      )}
      {details && (
        <EventDetails
          key={details._id}
          seeAvailability={seeAvailability}
          canCancel={canCancel}
          canEditEndTime={canEditEndTime}
          canEditStatus={canEditStatus}
          event={events.find((event) => event._id === details._id) || details}
          onClose={() => setDetails(null)}
          onUpdated={updated}
          onSessionError={onSessionError}
          onDeleted={(event) => {
            setDetails(null)
            setRevision((value) => value + 1)
            setNotice({ event, cancelled: true })
          }}
        />
      )}
    </main>
  )
}
