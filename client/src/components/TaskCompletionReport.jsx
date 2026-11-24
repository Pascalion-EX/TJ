import { t, getLocale, formatNumber } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { apiUrl } from '../lib/api.js'
import { calendarTime } from '../lib/calendar.js'
import {
  FIXING_TEXT_FIELDS,
  PHOTO_STAGES,
  partsTotal,
} from '../../../shared/fixing-report.js'
import { INSTALLATION_TEXT_FIELDS } from '../../../shared/installation-report.js'
import { OVERLOOK_TEXT_FIELDS } from '../../../shared/overlook-report.js'
import { SMALL_HORSEPOWER_FIELDS } from '../../../shared/small-horsepower-report.js'
import { SMALL_HORSEPOWER_SUBTYPE } from '../../../shared/tasks.js'
import './fixing-report.css'
import CustomerConfirmation from './CustomerConfirmation.jsx'
import CustomerReviewPhoto from './CustomerReviewPhoto.jsx'

const amount = (value) =>
  Number(value).toLocaleString(getLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

const reportFields = {
  Fixing: FIXING_TEXT_FIELDS,
  Installation: INSTALLATION_TEXT_FIELDS,
  Overlook: OVERLOOK_TEXT_FIELDS,
  [SMALL_HORSEPOWER_SUBTYPE]: SMALL_HORSEPOWER_FIELDS,
}

export default function TaskCompletionReport({ report, confirmation, review }) {
  useLanguage()

  if (!report) return null
  const type = report.type || 'Fixing'
  const fixing = type === 'Fixing'
  const overlook = type === 'Overlook'
  const title =
    type === SMALL_HORSEPOWER_SUBTYPE
      ? t('Small horsepower devices completion report')
      : t(`${type} completion report`)
  const fields = reportFields[type] || FIXING_TEXT_FIELDS
  return (
    <section className="completion-report" aria-label={title}>
      <h3>{title}</h3>
      {report.submittedAt && (
        <p className="muted">
          {t('Submitted')}{' '}
          {calendarTime(report.submittedAt).toFormat('d LLL yyyy · HH:mm')}
          {t(' · Cairo time')}
        </p>
      )}
      <dl className="report-fields report-details">
        {overlook && (
          <div>
            <dt>{t('Price')}</dt>
            <dd>{Number(report.price).toLocaleString(getLocale())}</dd>
          </div>
        )}
        {fields.map(({ key, label, multiline, type }) => (
          <div key={key} className={multiline ? 'report-wide' : undefined}>
            <dt>{t(label)}</dt>
            <dd dir="auto">
              {type === 'number' ? formatNumber(report[key]) : report[key]}
            </dd>
          </div>
        ))}
        {overlook && (
          <>
            <div>
              <dt>{t('Customer acceptance')}</dt>
              <dd>{t(report.customerAcceptance)}</dd>
            </div>
            {report.customerAcceptance === 'No' && (
              <div className="report-wide">
                <dt>{t('Why did the customer not agree?')}</dt>
                <dd>{report.rejectionNotes}</dd>
              </div>
            )}
          </>
        )}
        {fixing && (
          <>
            <div>
              <dt>{t('Amount paid')}</dt>
              <dd>{amount(report.amountPaid)}</dd>
            </div>
            <div>
              <dt>{t('Total parts cost')}</dt>
              <dd>{amount(partsTotal(report.parts))}</dd>
            </div>
            <div className="report-wide">
              <dt>{t('Extra notes')}</dt>
              <dd>{report.notes || t('No additional notes.')}</dd>
            </div>
          </>
        )}
      </dl>
      {fixing && (
        <>
          <h4>{t('Parts used')}</h4>
          {report.parts.length ? (
            <ul className="report-parts-list">
              {report.parts.map((part, index) => (
                <li key={index}>
                  <span>{part.name}</span>
                  <strong>{amount(part.price)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t('No parts used.')}</p>
          )}
          <div className="report-fields">
            {PHOTO_STAGES.map((stage) => {
              const photos = report.photos.filter(
                (photo) => photo.stage === stage,
              )
              return (
                <div key={stage}>
                  <h4>
                    {stage === 'before'
                      ? t('Before fixing')
                      : t('After fixing')}
                  </h4>
                  {photos.length ? (
                    <div className="report-photo-grid">
                      {photos.map((photo, index) =>
                        review ? (
                          <CustomerReviewPhoto
                            key={photo.photoId}
                            photoId={photo.photoId}
                            review={review}
                            alt={t('{value0} fixing, photo {value1}', {
                              value0:
                                stage === 'before' ? t('Before') : t('After'),
                              value1: index + 1,
                            })}
                          />
                        ) : (
                          <a
                            key={photo.photoId}
                            href={apiUrl(`/task-photos/${photo.photoId}`)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <img
                              crossOrigin="use-credentials"
                              src={apiUrl(`/task-photos/${photo.photoId}`)}
                              alt={t('{value0} fixing, photo {value1}', {
                                value0:
                                  stage === 'before' ? t('Before') : t('After'),
                                value1: index + 1,
                              })}
                              loading="lazy"
                            />
                          </a>
                        ),
                      )}
                    </div>
                  ) : (
                    <p className="muted">{t('No photos uploaded.')}</p>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
      <CustomerConfirmation confirmation={confirmation} />
    </section>
  )
}
