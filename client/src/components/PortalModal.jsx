import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useEffect, useRef } from 'react'
import Icon from './PortalIcon.jsx'

export default function PortalModal({ title, busy, onClose, children, id }) {
  useLanguage()

  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    const previousFocus = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (previousFocus?.isConnected)
        previousFocus.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      id={id}
      ref={ref}
      className="admin-modal calendar-modal"
      aria-labelledby="calendar-modal-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="modal-heading">
        <h2 id="calendar-modal-title">{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label={t('Close dialog')}
          disabled={busy}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  )
}
