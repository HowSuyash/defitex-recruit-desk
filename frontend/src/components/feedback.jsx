import { useCallback, useMemo, useRef, useState } from 'react'
import { FeedbackContext } from './feedbackContext'
import Icon from './Icon'
import { Modal } from './ui'

/*
 * App-wide feedback: toasts for "it worked / it failed", and a confirm dialog
 * that replaces window.confirm. Both come from one provider at the top of the app.
 */
const TOAST_ICON = { success: 'check-circle', error: 'x-circle', info: 'info' }

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const [dialog, setDialog] = useState(null)
  const nextId = useRef(1)

  const dismiss = useCallback((id) => {
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)))
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 180)
  }, [])

  const toast = useCallback(
    (message, { tone = 'success', title, duration = 4200 } = {}) => {
      const id = nextId.current++
      setToasts((list) => [...list.slice(-3), { id, message, tone, title }])
      if (duration) setTimeout(() => dismiss(id), duration)
      return id
    },
    [dismiss],
  )

  // confirm({ title, message, confirmLabel, tone }) -> Promise<boolean>
  const confirm = useCallback(
    (options) =>
      new Promise((resolve) => {
        setDialog({ ...options, resolve })
      }),
    [],
  )

  const close = (answer) => {
    dialog?.resolve(answer)
    setDialog(null)
  }

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm])

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone} ${t.leaving ? 'leaving' : ''}`} role={t.tone === 'error' ? 'alert' : 'status'}>
            <Icon name={TOAST_ICON[t.tone] ?? 'info'} size={16} />
            <div className="toast-body">
              {t.title && <strong>{t.title}</strong>}
              {t.message}
            </div>
            <button className="icon-button" onClick={() => dismiss(t.id)} aria-label="Dismiss">
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>
      {dialog && (
        <Modal
          title={dialog.title}
          icon={dialog.icon ?? (dialog.tone === 'danger' ? 'alert' : 'info')}
          tone={dialog.tone}
          onClose={() => close(false)}
          footer={
            <>
              <button onClick={() => close(false)}>Cancel</button>
              <button className={dialog.tone === 'danger' ? 'danger solid' : 'primary'} onClick={() => close(true)} autoFocus>
                {dialog.confirmLabel ?? 'Confirm'}
              </button>
            </>
          }
        >
          {dialog.message && <p>{dialog.message}</p>}
        </Modal>
      )}
    </FeedbackContext.Provider>
  )
}

