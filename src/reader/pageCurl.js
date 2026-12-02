/**
 * Kaagaz page turn.
 *
 * A turning "leaf" is a 3D card hinged at the spine. Its front shows the page
 * being lifted, its back shows the page that will land on the other side.
 * While it moves, light catches the crest of the bend, the page it uncovers
 * sits in its shadow, and the page it lands on darkens just before contact.
 *
 * The engine is framework-free: callers hand it page snapshots (DOM nodes)
 * and it animates or follows a drag via set(t).
 */

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function el(tag, style = {}, cls = '') {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  Object.assign(n.style, style)
  return n
}

/** Clone a rendered page, copying canvas pixels and dropping heavy layers. */
export function snapshotPage(pageEl) {
  const clone = pageEl.cloneNode(true)
  const src = pageEl.querySelectorAll('canvas')
  const dst = clone.querySelectorAll('canvas')
  src.forEach((c, i) => {
    const d = dst[i]
    if (!d) return
    d.width = c.width
    d.height = c.height
    try { d.getContext('2d').drawImage(c, 0, 0) } catch { /* tainted or empty */ }
  })
  clone.querySelectorAll('.kz-text, .kz-page-skeleton, .kz-pin-pop, .corner-hotspot, .ink-sel-bar').forEach((n) => n.remove())
  clone.removeAttribute('data-page')
  Object.assign(clone.style, { position: 'absolute', left: '0', top: '0', margin: '0', width: `${pageEl.offsetWidth}px`, height: `${pageEl.offsetHeight}px`, animation: 'none', transform: 'none', boxShadow: 'none' })
  return clone
}

/** Wrap a node in a box of w×h, showing the slice that starts at offsetX. */
export function cropFace(node, offsetX, w, h) {
  const box = el('div', { position: 'absolute', inset: '0', overflow: 'hidden', width: `${w}px`, height: `${h}px` })
  const inner = el('div', { position: 'absolute', left: `${-offsetX}px`, top: '0' })
  inner.append(node)
  box.append(inner)
  return box
}

/** Duplicate a snapshot, keeping canvas pixels (a DOM node can only live in one place). */
function cloneSnap(node) {
  const c = node.cloneNode(true)
  const a = node.querySelectorAll('canvas')
  c.querySelectorAll('canvas').forEach((d, i) => { d.width = a[i].width; d.height = a[i].height; try { d.getContext('2d').drawImage(a[i], 0, 0) } catch { /* ignore */ } })
  return c
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const easeOut = (t) => 1 - Math.pow(1 - t, 3)

/**
 * startTurn({ stage, dir, mode, rects, oldFaces, apply, prepareNew, revert, settle })
 *  - rects: { left?, right?, page? } boxes relative to stage ({x, y, w, h})
 *  - oldFaces: { left?, right?, page? } snapshot nodes of the pages on screen now
 *  - apply(): swap the real pages to their new state (synchronously or not)
 *  - prepareNew(): Promise<{ left?, right?, page? }> snapshots of the new pages
 *  - revert(): undo apply() when a drag is released early; settle(): Promise after revert
 * Returns { set(t), play(ms), finish(commit), cancelled }.
 */
export function startTurn({ stage, dir, mode, rects, oldFaces, apply, prepareNew, revert, settle, radius = 4 }) {
  const spread = mode === 'spread'
  const next = dir === 'next'
  const arriving = !spread && !next // single-page "previous": the page swings back in from the left
  const geo = spread ? (next ? rects.right : rects.left) : rects.page
  const W = geo.w
  const H = geo.h

  const overlay = el('div', { position: 'absolute', left: '0', top: '0', width: `${stage.scrollWidth}px`, height: `${stage.scrollHeight}px`, pointerEvents: 'none', zIndex: '30', perspective: `${Math.max(1800, W * 4)}px`, perspectiveOrigin: `${(spread ? rects.left.x + rects.left.w : geo.x)}px ${geo.y + H / 2}px` }, 'kz-curl-layer')

  // Static page that stays visible until the leaf covers it
  let staticFace = null
  if (spread) {
    const r = next ? rects.left : rects.right
    staticFace = el('div', { position: 'absolute', left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, overflow: 'hidden', borderRadius: next ? `${radius}px 1px 1px ${radius}px` : `1px ${radius}px ${radius}px 1px` })
    staticFace.append(cropFace(next ? oldFaces.left : oldFaces.right, 0, r.w, r.h))
    overlay.append(staticFace)
  } else if (arriving) {
    staticFace = el('div', { position: 'absolute', left: `${geo.x}px`, top: `${geo.y}px`, width: `${W}px`, height: `${H}px`, overflow: 'hidden', borderRadius: `${radius}px` })
    staticFace.append(cropFace(oldFaces.page, 0, W, H))
    overlay.append(staticFace)
  }

  // Shadow on the page being uncovered (or, when arriving, the page being covered)
  const revealRect = spread ? geo : geo
  const reveal = el('div', { position: 'absolute', left: `${revealRect.x}px`, top: `${revealRect.y}px`, width: `${W}px`, height: `${H}px`, opacity: '0', background: `linear-gradient(${spread && !next ? 270 : 90}deg, rgba(0,0,0,.55), rgba(0,0,0,.18) 35%, rgba(0,0,0,0) 75%)`, mixBlendMode: 'multiply' })
  overlay.append(reveal)

  // Shadow on the page the leaf is about to land on (spread only)
  let land = null
  if (spread) {
    const r = next ? rects.left : rects.right
    land = el('div', { position: 'absolute', left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, opacity: '0', background: `linear-gradient(${next ? 270 : 90}deg, rgba(0,0,0,.5), rgba(0,0,0,0) 55%)`, mixBlendMode: 'multiply' })
    overlay.append(land)
  }

  // The leaf
  const leaf = el('div', {
    position: 'absolute', left: `${geo.x}px`, top: `${geo.y}px`, width: `${W}px`, height: `${H}px`,
    transformStyle: 'preserve-3d', transformOrigin: spread && !next ? 'right center' : 'left center', willChange: 'transform',
  }, 'kz-leaf')
  const faceStyle = { position: 'absolute', inset: '0', backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden', overflow: 'hidden', background: '#f3e6c8' }
  const front = el('div', { ...faceStyle, borderRadius: spread ? (next ? `1px ${radius}px ${radius}px 1px` : `${radius}px 1px 1px ${radius}px`) : `${radius}px` })
  const back = el('div', { ...faceStyle, transform: 'rotateY(180deg)', borderRadius: spread ? (next ? `${radius}px 1px 1px ${radius}px` : `1px ${radius}px ${radius}px 1px`) : `${radius}px`, background: '#efe0bd' })
  const frontShade = el('div', { position: 'absolute', inset: '0', pointerEvents: 'none', opacity: '0' })
  const backShade = el('div', { position: 'absolute', inset: '0', pointerEvents: 'none', opacity: '0' })
  const frontGloss = el('div', { position: 'absolute', inset: '0', pointerEvents: 'none', opacity: '0', mixBlendMode: 'screen' })

  const hingeLeft = !(spread && !next)
  // light falls from the upper left; the crest of the bend catches it
  frontShade.style.background = `linear-gradient(${hingeLeft ? 90 : 270}deg, rgba(0,0,0,.28), rgba(0,0,0,.06) 40%, rgba(0,0,0,.22))`
  frontGloss.style.background = `linear-gradient(${hingeLeft ? 90 : 270}deg, rgba(255,255,255,0) 55%, rgba(255,248,230,.55) 78%, rgba(255,255,255,0) 92%)`
  backShade.style.background = `linear-gradient(${hingeLeft ? 270 : 90}deg, rgba(0,0,0,.45), rgba(0,0,0,.12) 45%, rgba(255,255,255,.08))`

  function setFrontContent(node) {
    front.replaceChildren()
    if (node) front.append(cropFace(node, 0, W, H))
    front.append(frontShade, frontGloss)
  }
  function setBackContent(node) {
    back.replaceChildren()
    if (node) back.append(cropFace(node, 0, W, H))
    back.append(backShade)
  }
  /** Back of a single page: paper with the faint show-through of its own print. */
  function paperBack(node) {
    const wrap = el('div', { position: 'absolute', inset: '0', background: 'linear-gradient(90deg,#e9d9b6,#efe0bd 30%,#f1e3c3)' })
    if (node) {
      const ghost = cropFace(cloneSnap(node), 0, W, H)
      Object.assign(ghost.style, { transform: 'scaleX(-1)', opacity: '0.07', filter: 'grayscale(1)' })
      wrap.append(ghost)
    }
    return wrap
  }

  if (spread) {
    setFrontContent(next ? oldFaces.right : oldFaces.left)
    setBackContent(null)
  } else if (next) {
    setFrontContent(oldFaces.page)
    setBackContent(paperBack(oldFaces.page))
  } else {
    setFrontContent(null)
    setBackContent(paperBack(null))
  }
  leaf.append(front, back)
  overlay.append(leaf)
  stage.append(overlay)

  let t = 0
  let ready = false
  let destroyed = false

  function render() {
    if (destroyed) return
    // progress of the leaf from lying on its start side (0) to the far side (1)
    const p = arriving ? 1 - t : t
    const s = Math.sin(Math.PI * p)
    let angle
    if (spread) angle = next ? -180 * p : 180 * p
    else angle = -180 * p
    const lift = s * Math.min(60, W * 0.08)
    const bend = (next || arriving ? -1 : 1) * s * 2.2
    leaf.style.transform = `translateZ(${lift.toFixed(1)}px) rotateY(${angle.toFixed(2)}deg) skewY(${bend.toFixed(2)}deg)`
    frontShade.style.opacity = (0.15 + 0.85 * Math.min(1, p * 1.3)).toFixed(3)
    frontGloss.style.opacity = (s * 0.9).toFixed(3)
    backShade.style.opacity = (Math.max(0, 1 - p) * 0.95).toFixed(3)
    const shadow = `0 ${(6 + s * 18).toFixed(0)}px ${(12 + s * 40).toFixed(0)}px rgba(0,0,0,${(0.12 + s * 0.3).toFixed(2)})`
    front.style.boxShadow = shadow
    back.style.boxShadow = shadow
    reveal.style.opacity = (arriving ? Math.min(1, p * 1.4) * (1 - p * 0.3) : s * 0.95 * (1 - p * 0.6)).toFixed(3)
    if (land) land.style.opacity = (p > 0.45 ? Math.max(0, (1 - p) * 1.9) : 0).toFixed(3)
    // once the leaf passes the spine, the static face it lands on is hidden by it
    if (staticFace && spread) staticFace.style.visibility = p >= 0.999 ? 'hidden' : 'visible'
  }

  const readyPromise = (async () => {
    await apply()
    const faces = await prepareNew()
    if (destroyed) return
    if (spread) setBackContent(next ? faces.left : faces.right)
    else if (arriving) { setFrontContent(faces.page); setBackContent(paperBack(faces.page)) }
    ready = true
    render()
  })()

  render()

  function animateTo(target, ms) {
    return new Promise((resolve) => {
      if (reduceMotion()) { t = target; render(); resolve(); return }
      const from = t
      const start = performance.now()
      const dur = Math.max(80, ms * Math.abs(target - from))
      const curve = from === 0 ? ease : easeOut
      function frame(now) {
        if (destroyed) return resolve()
        const k = Math.min(1, (now - start) / dur)
        t = from + (target - from) * curve(k)
        render()
        if (k < 1) requestAnimationFrame(frame)
        else resolve()
      }
      requestAnimationFrame(frame)
    })
  }

  function destroy() {
    destroyed = true
    overlay.remove()
  }

  return {
    set(v) { t = Math.max(0, Math.min(1, v)); render() },
    get progress() { return t },
    async play(ms = 720) {
      await readyPromise
      await animateTo(1, ms)
      destroy()
    },
    async finish(commit, ms = 620) {
      await readyPromise
      if (commit) {
        await animateTo(1, ms)
        destroy()
      } else {
        await animateTo(0, ms * 0.8)
        await revert?.()
        await settle?.()
        destroy()
      }
    },
    destroy,
    get ready() { return ready },
  }
}

/** Box of an element relative to a positioned ancestor, accounting for scroll. */
export function relRect(elm, stage) {
  const a = elm.getBoundingClientRect()
  const b = stage.getBoundingClientRect()
  return { x: a.left - b.left + stage.scrollLeft, y: a.top - b.top + stage.scrollTop, w: a.width, h: a.height }
}

/**
 * Horizontal drag-to-turn. Mouse/pen start only on corner hotspots
 * (data-turn="next|prev"); touch starts anywhere on the stage.
 */
export function attachTurnGesture(stage, { begin, enabled = () => true, width = () => 600 }) {
  let g = null
  function down(e) {
    if (!enabled() || e.button > 0) return
    const hot = e.target.closest?.('[data-turn]')
    if (e.pointerType === 'mouse' && !hot) return
    if (e.pointerType !== 'mouse' && e.target.closest?.('button, a, input, textarea, .kz-pin, .keepsake-corner, [contenteditable]')) return
    g = { x: e.clientX, y: e.clientY, id: e.pointerId, hot: hot?.dataset.turn || null, ctrl: null, started: false, t0: performance.now(), lastX: e.clientX, lastT: performance.now(), v: 0 }
    if (hot) { e.preventDefault(); startNow(hot.dataset.turn, e) }
  }
  function startNow(dir, e) {
    g.started = true
    g.dir = dir
    try { stage.setPointerCapture(e.pointerId) } catch { /* ignore */ }
    g.ctrl = begin(dir)
    if (!g.ctrl) g = null
  }
  function move(e) {
    if (!g || e.pointerId !== g.id) return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (!g.started) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.3) {
        if (Math.abs(dy) > 16) g = null
        return
      }
      if (window.getSelection()?.toString()) { g = null; return }
      startNow(dx < 0 ? 'next' : 'prev', e)
      if (!g) return
    }
    const now = performance.now()
    g.v = (e.clientX - g.lastX) / Math.max(1, now - g.lastT)
    g.lastX = e.clientX
    g.lastT = now
    const w = width()
    const dist = g.dir === 'next' ? -dx : dx
    g.ctrl?.set(Math.max(0, Math.min(1, dist / (w * 0.95))))
  }
  function up(e) {
    if (!g || e.pointerId !== g.id) return
    const cur = g
    g = null
    if (!cur.started || !cur.ctrl) return
    const fling = cur.dir === 'next' ? cur.v < -0.45 : cur.v > 0.45
    const t = cur.ctrl.progress
    const tap = performance.now() - cur.t0 < 260 && Math.abs(e.clientX - cur.x) < 8
    cur.ctrl.finish(tap || fling || t > 0.33)
  }
  stage.addEventListener('pointerdown', down)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  return () => {
    stage.removeEventListener('pointerdown', down)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
  }
}
