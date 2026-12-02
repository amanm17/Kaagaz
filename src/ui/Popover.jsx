import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEscapeLayer } from './layers'

/**
 * Anchored popover. `anchor` is a DOM element (or a {x,y} point / DOMRect).
 * side: 'bottom' | 'top' | 'right' | 'left'. Closes on outside click / Escape.
 */
export default function Popover({ open, anchor, side = 'bottom', align = 'start', onClose, children, className = '', offset = 10, title, style }) {
  const ref = useRef(null)
  const [pos, setPos] = useState(null)
  useEscapeLayer(() => onClose?.(), open)

  useLayoutEffect(() => {
    if (!open || !anchor) return
    function place() {
      const el = ref.current
      if (!el) return
      const a = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y, width: 0, height: 0, ...anchor }
      const w = el.offsetWidth
      const h = el.offsetHeight
      const vw = window.innerWidth
      const vh = window.innerHeight
      let s = side
      if (s === 'bottom' && a.bottom + offset + h > vh - 8 && a.top - offset - h > 8) s = 'top'
      if (s === 'top' && a.top - offset - h < 8) s = 'bottom'
      if (s === 'right' && a.right + offset + w > vw - 8) s = 'left'
      if (s === 'left' && a.left - offset - w < 8) s = 'right'
      let left
      let top
      if (s === 'bottom' || s === 'top') {
        top = s === 'bottom' ? a.bottom + offset : a.top - offset - h
        left = align === 'center' ? a.left + a.width / 2 - w / 2 : align === 'end' ? a.right - w : a.left
      } else {
        left = s === 'right' ? a.right + offset : a.left - offset - w
        top = align === 'center' ? a.top + a.height / 2 - h / 2 : align === 'end' ? a.bottom - h : a.top
      }
      left = Math.max(8, Math.min(vw - w - 8, left))
      top = Math.max(8, Math.min(vh - h - 8, top))
      const origin = { bottom: 'top center', top: 'bottom center', right: 'center left', left: 'center right' }[s]
      setPos({ left, top, origin })
    }
    place()
    const ro = new ResizeObserver(place)
    if (ref.current) ro.observe(ref.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { ro.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [open, anchor, side, align, offset])

  useEffect(() => {
    if (!open) return
    function onDown(e) {
      if (ref.current?.contains(e.target)) return
      if (anchor?.contains?.(e.target)) return
      onClose?.()
    }
    const t = window.setTimeout(() => document.addEventListener('pointerdown', onDown, true), 0)
    return () => { window.clearTimeout(t); document.removeEventListener('pointerdown', onDown, true) }
  }, [open, anchor, onClose])

  if (!open) return null
  return createPortal(
    <div
      ref={ref}
      className={`popover ${className}`}
      role="dialog"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, '--origin': pos?.origin, opacity: pos ? undefined : 0, pointerEvents: pos ? undefined : 'none', ...style }}
    >
      {title && <div className="popover-title">{title}</div>}
      {children}
    </div>,
    document.body,
  )
}

/** Hook: manage an anchored popover's open state + anchor element. */
export function usePopover() {
  const [anchor, setAnchor] = useState(null)
  return {
    open: !!anchor,
    anchor,
    toggle: (e) => { const el = e.currentTarget; setAnchor((cur) => (cur ? null : el)) },
    openAt: (el) => setAnchor(el),
    close: () => setAnchor(null),
  }
}
