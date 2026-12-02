import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEscapeLayer } from './layers'

/* ------------------------------------------------------------------ */
/* Toasts — short confirmations, optionally with an Undo action        */
/* ------------------------------------------------------------------ */

const ToastCtx = createContext(() => {})

export function useToast() {
  return useContext(ToastCtx)
}

/* ------------------------------------------------------------------ */
/* Dialogs — replaces window.prompt / confirm / alert                  */
/* ------------------------------------------------------------------ */

const DialogCtx = createContext(null)

export function useDialog() {
  return useContext(DialogCtx)
}

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const [dialog, setDialog] = useState(null)
  const idRef = useRef(0)

  const dismiss = useCallback((id) => {
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)))
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 240)
  }, [])

  const toast = useCallback((message, opts = {}) => {
    if (!message) return
    const id = ++idRef.current
    setToasts((list) => [...list.slice(-2), { id, message, action: opts.action }])
    window.setTimeout(() => dismiss(id), opts.duration || (opts.action ? 6000 : 2600))
    return id
  }, [dismiss])

  const api = useMemo(() => ({
    confirm: (o) => new Promise((resolve) => setDialog({ kind: 'confirm', ...o, resolve })),
    prompt: (o) => new Promise((resolve) => setDialog({ kind: 'prompt', ...o, resolve })),
    alert: (o) => new Promise((resolve) => setDialog({ kind: 'alert', ...o, resolve })),
  }), [])

  function close(value) {
    dialog?.resolve(value)
    setDialog(null)
  }

  return (
    <DialogCtx.Provider value={api}>
      <ToastCtx.Provider value={toast}>
        {children}
        {dialog && <DialogView dialog={dialog} onClose={close} />}
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.leaving ? 'leaving' : ''}`}>
              <span>{t.message}</span>
              {t.action && (
                <button onClick={() => { t.action.onClick(); dismiss(t.id) }}>{t.action.label}</button>
              )}
            </div>
          ))}
        </div>
      </ToastCtx.Provider>
    </DialogCtx.Provider>
  )
}

function DialogView({ dialog, onClose }) {
  const [value, setValue] = useState(dialog.value || '')
  const inputRef = useRef(null)
  const cancelValue = dialog.kind === 'confirm' ? false : null

  useEffect(() => {
    const t = window.setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select?.() }, 30)
    return () => window.clearTimeout(t)
  }, [])

  function submit(e) {
    e?.preventDefault()
    if (dialog.kind === 'prompt') {
      if (!value.trim() && dialog.required !== false) return
      onClose(value.trim())
    } else onClose(true)
  }

  return (
    <Modal onClose={() => onClose(cancelValue)} labelledBy="dialog-title">
      <form onSubmit={submit}>
        <h2 id="dialog-title">{dialog.title}</h2>
        {dialog.body && <p>{dialog.body}</p>}
        {dialog.kind === 'prompt' && (
          <label className="field">
            {dialog.label && <span>{dialog.label}</span>}
            <input ref={inputRef} className="input" value={value} placeholder={dialog.placeholder} onChange={(e) => setValue(e.target.value)} />
          </label>
        )}
        <div className="modal-actions">
          {dialog.kind !== 'alert' && (
            <button type="button" className="btn-plain" onClick={() => onClose(cancelValue)}>{dialog.cancelLabel || 'Cancel'}</button>
          )}
          <button ref={dialog.kind === 'prompt' ? undefined : inputRef} type="submit" className={`btn small ${dialog.danger ? 'danger' : 'primary'}`}>
            <span>{dialog.confirmLabel || (dialog.kind === 'prompt' ? 'Save' : 'OK')}</span>
          </button>
        </div>
      </form>
    </Modal>
  )
}

const ModalCtx = createContext(null)

/** Close the surrounding modal with its exit animation. */
export function useModalClose() {
  return useContext(ModalCtx)
}

export function Modal({ children, onClose, wide = false, labelledBy, className = '' }) {
  const ref = useRef(null)
  const [closing, setClosing] = useState(false)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const requestClose = useCallback(() => {
    setClosing((was) => {
      if (!was) window.setTimeout(() => closeRef.current?.(), 220)
      return true
    })
  }, [])
  useEscapeLayer(() => requestClose())
  useEffect(() => {
    const prev = document.activeElement
    function onKey(e) {
      if (e.key === 'Tab' && ref.current) {
        const items = ref.current.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
        if (!items.length) return
        const first = items[0]
        const last = items[items.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    window.addEventListener('keydown', onKey, true)
    // keep the page behind still while the dialog is open
    const root = document.documentElement
    const prevOverflow = root.style.overflow
    root.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey, true); root.style.overflow = prevOverflow; prev?.focus?.({ preventScroll: true }) }
  }, [])

  return createPortal(
    <ModalCtx.Provider value={requestClose}>
      <div className={`modal-scrim ${closing ? 'closing' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose() }}>
        <div ref={ref} className={`modal ${wide ? 'wide' : ''} ${closing ? 'closing' : ''} ${className}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
          {children}
        </div>
      </div>
    </ModalCtx.Provider>,
    document.body,
  )
}
