import { useEffect, useRef } from 'react'

/**
 * A single stack of dismissable layers (modals, popovers). Escape closes only
 * the topmost one, so stacked overlays never close each other by accident.
 */
const stack = []
let listening = false

function onKey(e) {
  if (e.key !== 'Escape' || !stack.length) return
  const top = stack[stack.length - 1]
  e.preventDefault()
  e.stopPropagation()
  top.current?.()
}

export function useEscapeLayer(onClose, active = true) {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => {
    if (!active) return
    stack.push(ref)
    if (!listening) { window.addEventListener('keydown', onKey, true); listening = true }
    return () => {
      const i = stack.lastIndexOf(ref)
      if (i !== -1) stack.splice(i, 1)
    }
  }, [active])
}
