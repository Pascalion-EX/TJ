import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useEffect, useState } from 'react'
import { apiUrl } from '../lib/api.js'
import { reviewHeaders } from '../lib/customer-review.js'

export default function CustomerReviewPhoto({ photoId, alt, review }) {
  useLanguage()

  const [source, setSource] = useState(null)
  const [revision, setRevision] = useState(0)
  const key = `${review.taskId}:${photoId}:${review.token}:${revision}`
  useEffect(() => {
    const controller = new AbortController()
    let objectUrl
    fetch(apiUrl(`/customer-reviews/${review.taskId}/photos/${photoId}`), {
      credentials: 'omit',
      headers: reviewHeaders(review.token),
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Photo unavailable.')
        const blob = await response.blob()
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setSource({ key, url: objectUrl })
      })
      .catch(() => {
        if (!controller.signal.aborted) setSource({ key, error: true })
      })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [review.taskId, review.token, photoId, key])
  if (source?.key !== key)
    return (
      <p className="muted" role="status">
        {t('Loading photo…')}
      </p>
    )
  if (source.error)
    return (
      <button
        className="secondary-button"
        type="button"
        onClick={() => setRevision((value) => value + 1)}
      >
        {t('Retry photo')}
      </button>
    )
  return (
    <a href={source.url} target="_blank" rel="noreferrer">
      <img src={source.url} alt={alt} />
    </a>
  )
}
