import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import '../../styles/ink.css'
import { Trash2, Copy } from 'lucide-react'
import {
  strokePath, strokeId, eraseAt, lassoSelect, selectionBox, moveStrokes, paintOrder, compactPoint, INK_COLORS, HIGHLIGHT_INKS,
} from './ink'

/* Once a stylus has touched the screen, fingers scroll and only the pen writes (palm rejection). */
let penSeen = (() => { try { return localStorage.getItem('kz-pen-seen') === '1' } catch { return false } })()
const markPen = () => { if (!penSeen) { penSeen = true; try { localStorage.setItem('kz-pen-seen', '1') } catch { /* ignore */ } } }
export const hasPen = () => penSeen

const StrokePath = memo(function StrokePath({ s, grain }) {
  const d = useMemo(() => strokePath(s), [s])
  if (s.t === 'highlighter') return <path d={d} fill={s.c} fillOpacity={0.42} style={{ mixBlendMode: 'multiply' }} />
  if (s.t === 'pencil') return <path d={d} fill={s.c} fillOpacity={0.86} filter={`url(#${grain})`} />
  return <path d={d} fill={s.c} />
})

/**
 * A layer of handwriting over a page.
 *  - strokes / onCommit(next): the page's ink; every finished gesture commits once (for undo)
 *  - prefs: tool, colours and sizes (see DEFAULT_INK)
 *  - active: drawing mode is on (mouse, finger and pen draw)
 *  - even when not active, an Apple Pencil / stylus writes straight away if prefs.penAuto
 *  - unitWidth: width of the page in stroke units
 */
export default function InkLayer({ strokes = [], onCommit, prefs, active, unitWidth, onPen, onBegin, className = '' }) {
  const ref = useRef(null)
  const liveRef = useRef(null)
  const grain = `kz-grain-${useId().replace(/:/g, '')}`
  const [working, setWorking] = useState(null) // strokes while erasing or moving
  const [selection, setSelection] = useState([])
  const [lasso, setLasso] = useState(null)
  const [drag, setDrag] = useState(null)
  const [hover, setHover] = useState(null)
  const [k, setK] = useState(1)
  const g = useRef(null)
  const penDown = useRef(false)
  const props = useRef({})
  props.current = { strokes, onCommit, prefs, active, unitWidth, onPen, onBegin, selection }

  // stroke units → CSS px of the layer
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setK(unitWidth ? el.offsetWidth / unitWidth || 1 : 1))
    ro.observe(el)
    return () => ro.disconnect()
  }, [unitWidth])

  useEffect(() => { if (!active) setSelection([]) }, [active])

  const toUnits = useCallback((e) => {
    const r = ref.current.getBoundingClientRect()
    const f = (props.current.unitWidth || ref.current.offsetWidth) / r.width
    return [(e.clientX - r.left) * f, (e.clientY - r.top) * f]
  }, [])

  const paintLive = useCallback(() => {
    const st = g.current
    if (!st || !liveRef.current) return
    st.raf = 0
    if (st.kind === 'draw') liveRef.current.setAttribute('d', strokePath(st.stroke, false))
  }, [])
  const schedule = () => { if (g.current && !g.current.raf) g.current.raf = requestAnimationFrame(paintLive) }

  useEffect(() => {
    const layer = ref.current
    const host = layer?.parentElement
    if (!host) return

    function wants(e) {
      const { active: on, prefs: pf } = props.current
      if (e.target.closest?.('[data-ink-ignore]')) return false
      if (e.pointerType === 'pen') return on || pf.penAuto
      if (!on) return false
      if (e.pointerType === 'touch') return pf.fingerDraws || !penSeen
      return e.button === 0
    }

    function down(e) {
      if (g.current || !wants(e)) return
      if (e.pointerType === 'pen') { markPen(); penDown.current = true; props.current.onPen?.() }
      e.preventDefault()
      e.stopPropagation()
      props.current.onBegin?.()
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur?.()
      const { prefs: pf, strokes: cur, selection: sel } = props.current
      const [x, y] = toUnits(e)
      const barrelEraser = (e.buttons & 32) === 32 || e.button === 5
      let tool = barrelEraser ? 'eraser' : pf.tool

      // dragging an existing lasso selection
      if (sel.length) {
        const b = selectionBox(cur, sel)
        if (b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) {
          g.current = { id: e.pointerId, kind: 'move', x, y, dx: 0, dy: 0 }
          setDrag({ dx: 0, dy: 0 })
          return
        }
        setSelection([])
      }

      if (tool === 'eraser') {
        g.current = { id: e.pointerId, kind: 'erase', size: pf.eraser.size, mode: pf.eraser.mode, list: cur, changed: false }
        eraseMove(x, y)
        return
      }
      if (tool === 'lasso') {
        g.current = { id: e.pointerId, kind: 'lasso', poly: [[x, y]] }
        setLasso([[x, y]])
        return
      }
      const conf = pf[tool] || pf.pen
      const pressured = e.pointerType === 'pen'
      let size = conf.size
      if (tool === 'pencil' && pressured) {
        // tilt the pencil to shade with its side
        const alt = e.altitudeAngle ?? (Math.PI / 2 - Math.min(Math.PI / 2, Math.hypot(e.tiltX || 0, e.tiltY || 0) * Math.PI / 180))
        size *= 1 + Math.max(0, 1 - alt / (Math.PI / 2)) * 2.4
      }
      const stroke = { id: strokeId(), t: tool, c: conf.color, s: Math.round(size * 10) / 10, pr: pressured ? 1 : 0, p: [compactPoint(x, y, pressured ? e.pressure || 0.5 : 0.5)] }
      g.current = { id: e.pointerId, kind: 'draw', stroke, anchor: [x, y], timer: 0 }
      armStraighten()
      if (liveRef.current) {
        liveRef.current.setAttribute('fill', stroke.c)
        liveRef.current.setAttribute('fill-opacity', tool === 'highlighter' ? '0.42' : tool === 'pencil' ? '0.86' : '1')
        liveRef.current.style.mixBlendMode = tool === 'highlighter' ? 'multiply' : 'normal'
        liveRef.current.setAttribute('filter', tool === 'pencil' ? `url(#${grain})` : '')
      }
      schedule()
    }

    // hold still at the end of a stroke to turn it into a straight line
    function armStraighten() {
      const st = g.current
      window.clearTimeout(st.timer)
      st.timer = window.setTimeout(() => {
        const s = g.current
        if (!s || s.kind !== 'draw' || s.stroke.st) return
        const p = s.stroke.p
        const a = p[0], b = p[p.length - 1]
        if (p.length > 4 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 24) {
          s.stroke = { ...s.stroke, st: true }
          schedule()
          navigator.vibrate?.(8)
        }
      }, 560)
    }

    function eraseMove(x, y) {
      const st = g.current
      const next = eraseAt(st.list, x, y, st.size / 2, st.mode)
      if (next !== st.list) { st.list = next; st.changed = true; setWorking(next) }
    }

    function move(e) {
      const st = g.current
      const { active: on, prefs: pf } = props.current
      if (!st) {
        // hover preview for stylus (iPad Pro hover, Wacom) and mouse
        if ((e.pointerType === 'pen' && (on || pf.penAuto)) || (on && e.pointerType === 'mouse')) {
          if (!ref.current.contains(e.target) && !host.contains(e.target)) { setHover(null); return }
          const [x, y] = toUnits(e)
          setHover({ x, y })
        }
        return
      }
      if (e.pointerId !== st.id) return
      e.preventDefault()
      const events = e.getCoalescedEvents?.() || [e]
      for (const ev of events.length ? events : [e]) {
        const [x, y] = toUnits(ev)
        if (st.kind === 'draw') {
          const p = st.stroke.p
          const last = p[p.length - 1]
          if (Math.hypot(x - last[0], y - last[1]) < 0.4) continue
          const pr = st.stroke.pr ? ev.pressure || 0.5 : 0.5
          if (st.stroke.st) st.stroke = { ...st.stroke, p: [p[0], compactPoint(x, y, pr)] }
          else p.push(compactPoint(x, y, pr))
          if (Math.hypot(x - st.anchor[0], y - st.anchor[1]) > 3) { st.anchor = [x, y]; if (!st.stroke.st) armStraighten() }
        } else if (st.kind === 'erase') {
          eraseMove(x, y)
          setHover({ x, y })
        } else if (st.kind === 'lasso') {
          st.poly.push([x, y])
        } else if (st.kind === 'move') {
          st.dx = x - st.x
          st.dy = y - st.y
        }
      }
      if (st.kind === 'draw') schedule()
      else if (st.kind === 'lasso') setLasso([...st.poly])
      else if (st.kind === 'move') setDrag({ dx: st.dx, dy: st.dy })
    }

    function up(e) {
      const st = g.current
      if (!st || e.pointerId !== st.id) return
      g.current = null
      penDown.current = false
      window.clearTimeout(st.timer)
      cancelAnimationFrame(st.raf)
      const { strokes: cur, onCommit: commit } = props.current
      if (st.kind === 'draw') {
        if (e.type === 'pointercancel' && st.stroke.p.length < 3) { liveRef.current?.setAttribute('d', ''); return }
        commit([...cur, st.stroke])
        // keep the live path until React has painted the committed one
        requestAnimationFrame(() => requestAnimationFrame(() => liveRef.current?.setAttribute('d', '')))
      } else if (st.kind === 'erase') {
        if (st.changed) commit(st.list)
        setWorking(null)
        setHover(null)
      } else if (st.kind === 'lasso') {
        const ids = lassoSelect(cur, st.poly)
        setLasso(null)
        setSelection(ids)
      } else if (st.kind === 'move') {
        setDrag(null)
        if (Math.abs(st.dx) + Math.abs(st.dy) > 0.5) commit(moveStrokes(cur, props.current.selection, st.dx, st.dy))
      }
    }

    // iOS: stop the pencil from scrolling the page or starting Scribble (handwriting → text)
    function touchstart(e) {
      const { active: on, prefs: pf } = props.current
      const stylus = Array.from(e.changedTouches || []).some((t) => t.touchType === 'stylus')
      if ((stylus || penDown.current) && (on || pf.penAuto) && !e.target.closest?.('[data-ink-ignore]')) e.preventDefault()
    }
    const leave = () => setHover(null)

    host.addEventListener('pointerdown', down, true)
    host.addEventListener('touchstart', touchstart, { capture: true, passive: false })
    host.addEventListener('pointerleave', leave)
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      host.removeEventListener('pointerdown', down, true)
      host.removeEventListener('touchstart', touchstart, { capture: true })
      host.removeEventListener('pointerleave', leave)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toUnits, paintLive, grain])

  const shown = working || strokes
  const ordered = useMemo(() => paintOrder(shown), [shown])
  const box = selection.length ? selectionBox(strokes, selection) : null
  const tool = prefs.tool
  const touchAction = active && (prefs.fingerDraws || !penSeen) ? 'none' : 'pan-x pan-y pinch-zoom'
  const cursorSize = tool === 'eraser' || g.current?.kind === 'erase' ? prefs.eraser.size : tool === 'lasso' ? 0 : (prefs[tool]?.size || 3)
  const palette = selection.length ? (strokes.find((s) => s.id === selection[0])?.t === 'highlighter' ? HIGHLIGHT_INKS : INK_COLORS) : []

  function selAction(kind, value) {
    const cur = props.current.strokes
    if (kind === 'delete') { onCommit(cur.filter((s) => !selection.includes(s.id))); setSelection([]) }
    if (kind === 'copy') {
      const copies = cur.filter((s) => selection.includes(s.id)).map((s) => ({ ...s, id: strokeId(), p: s.p.map(([x, y, p]) => [x + 16, y + 16, p]) }))
      onCommit([...cur, ...copies])
      setSelection(copies.map((s) => s.id))
    }
    if (kind === 'color') onCommit(cur.map((s) => (selection.includes(s.id) ? { ...s, c: value } : s)))
  }

  return (
    <div
      ref={ref}
      className={`ink-layer ${active ? 'is-active' : ''} tool-${tool} ${className}`}
      style={{ pointerEvents: active ? 'auto' : 'none', touchAction }}
      aria-hidden={!active}
    >
      <svg className="ink-svg" width="100%" height="100%">
        <defs>
          <filter id={grain} x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="2" seed="7" result="noise" />
            <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.6 1.35" result="grain" />
            <feComposite in="SourceGraphic" in2="grain" operator="in" />
          </filter>
        </defs>
        <g transform={`scale(${k})`}>
          {ordered.map((s) => (
            <g key={s.id} transform={drag && selection.includes(s.id) ? `translate(${drag.dx} ${drag.dy})` : undefined}>
              <StrokePath s={s} grain={grain} />
            </g>
          ))}
          <path ref={liveRef} d="" />
          {lasso && lasso.length > 1 && <polyline className="ink-lasso" points={lasso.map((p) => p.join(',')).join(' ')} />}
          {box && (
            <rect className="ink-sel" x={box.x0 - 6 + (drag?.dx || 0)} y={box.y0 - 6 + (drag?.dy || 0)} width={box.x1 - box.x0 + 12} height={box.y1 - box.y0 + 12} rx={8} />
          )}
          {hover && active !== undefined && cursorSize > 0 && !g.current?.kind?.match(/draw|lasso|move/) && (
            <circle
              className={`ink-cursor ${tool === 'eraser' || g.current?.kind === 'erase' ? 'eraser' : ''}`}
              cx={hover.x}
              cy={hover.y}
              r={Math.max(1.5, cursorSize / 2)}
              style={tool !== 'eraser' ? { fill: prefs[tool]?.color } : undefined}
            />
          )}
        </g>
      </svg>
      {box && !drag && (
        <div className="ink-sel-bar" data-ink-ignore style={{ left: ((box.x0 + box.x1) / 2) * k, top: Math.max(0, box.y0 * k - 52) }}>
          {palette.slice(0, 6).map((c) => (
            <button key={c.key} className="ink-dot" style={{ '--c': c.key }} aria-label={c.label} onClick={() => selAction('color', c.key)} />
          ))}
          <span className="ink-sel-sep" />
          <button className="icon-btn sm" aria-label="Duplicate" data-tip="Duplicate" onClick={() => selAction('copy')}><Copy /></button>
          <button className="icon-btn sm" aria-label="Delete" data-tip="Delete" onClick={() => selAction('delete')}><Trash2 /></button>
        </div>
      )}
    </div>
  )
}
