import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { StickyNote } from 'lucide-react'
import { colorCss, normalizeStyle, rectsForPage, markAtPoint, normRects } from './marks'
import { snapshotPage, startTurn, relRect, attachTurnGesture } from './pageCurl'
import InkLayer from '../lib/ink/InkLayer'
import { Keepsake, bookmarkPresets } from '../data/botanicals.jsx'

function waitFor(pred, timeout = 1200) {
  return new Promise((resolve) => {
    const start = performance.now()
    const tick = () => {
      if (pred() || performance.now() - start > timeout) resolve()
      else requestAnimationFrame(tick)
    }
    tick()
  })
}

/**
 * Fixed-layout reader body: PDF pages, comic pages and images.
 * Annotations are normalized rects so they survive zoom and resize.
 */

/** Text selection, mark clicks and touch selection on fixed-layout pages. */
function useSelectionHandling(stageRef, { tool, marks, onTextSelect, onMarkClick }) {
  const handleMouseUp = useCallback((e) => {
    if (tool !== 'select') return
    if (e.target.closest?.('[data-turn], .keepsake-corner')) return
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed && sel.rangeCount) {
      const range = sel.getRangeAt(0)
      const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement
      const pageEl = startEl?.closest?.('.kz-page')
      if (!pageEl || !stageRef.current.contains(pageEl)) return
      const rects = rectsForPage(range, pageEl)
      const text = sel.toString().replace(/\s+/g, ' ').trim()
      if (!rects.length || !text) return
      onTextSelect?.({ page: Number(pageEl.dataset.page), rects, text, anchor: range.getBoundingClientRect() })
      return
    }
    const pageEl = e.target.closest?.('.kz-page')
    if (!pageEl || e.target.closest('.kz-pin')) return
    const b = pageEl.getBoundingClientRect()
    const x = (e.clientX - b.left) / b.width
    const y = (e.clientY - b.top) / b.height
    const pageNo = Number(pageEl.dataset.page)
    const hit = markAtPoint(marks.filter((m) => m.page === pageNo), x, y)
    if (hit) onMarkClick?.(hit, { x: e.clientX, y: e.clientY, width: 0, height: 0, left: e.clientX, right: e.clientX, top: e.clientY - 6, bottom: e.clientY + 6 })
  }, [tool, marks, onTextSelect, onMarkClick])

  // Touch selection ends without a mouseup: watch selectionchange
  useEffect(() => {
    if (!window.matchMedia?.('(hover: none)').matches) return
    let t
    const onSel = () => {
      window.clearTimeout(t)
      t = window.setTimeout(() => {
        const sel = window.getSelection()
        if (!sel || sel.isCollapsed || !stageRef.current?.contains(sel.anchorNode)) return
        handleMouseUp({ target: sel.anchorNode.parentElement })
      }, 450)
    }
    document.addEventListener('selectionchange', onSel)
    return () => { window.clearTimeout(t); document.removeEventListener('selectionchange', onSel) }
  }, [handleMouseUp])

  return handleMouseUp
}

const NO_INK = []
export const INK_W = 720

const FixedView = forwardRef(function FixedView({
  doc, pages, direction, effect, zoom, pageTheme, brightness, marks, pins, bookmarks, finishedAt, totalPages,
  tool, draftColor, selectedMarkId, searchQuery, onTextSelect, onMarkClick, onAreaMark, onPinPlace, onPinClick, onZoomGesture,
  onDragTurn, onKeepsakeClick, ink, onInkCommit, inkPrefs, inkActive, onPen,
}, ref) {
  const stageRef = useRef(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [sizes, setSizes] = useState({})
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  const readySet = useRef(new Set())
  const active = useRef(null)
  const propsRef = useRef({})
  propsRef.current = { onDragTurn, tool, zoom, effect }

  const markReady = useCallback((p) => { readySet.current.add(p) }, [])
  const markPending = useCallback((p) => { readySet.current.delete(p) }, [])

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setBox({ w: Math.floor(width), h: Math.floor(height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    let alive = true
    Promise.all(pages.map(async (p) => [p, await doc.getPageSize(p)])).then((list) => {
      if (alive) setSizes((s) => ({ ...s, ...Object.fromEntries(list) }))
    })
    return () => { alive = false }
  }, [doc, pages])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    function onWheel(e) {
      if (!e.ctrlKey) return
      e.preventDefault()
      onZoomGesture?.(-e.deltaY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [onZoomGesture])

  /* ---------------- page turns ---------------- */
  const pageEls = () => Array.from(stageRef.current?.querySelectorAll('.page-group .kz-page') || [])
  const waitPages = async (oldKey) => {
    await waitFor(() => pagesRef.current.join('-') !== oldKey, 700)
    await waitFor(() => pagesRef.current.every((p) => readySet.current.has(p)), 1800)
  }

  const begin = useCallback((dir, apply, revert) => {
    active.current?.destroy()
    const stage = stageRef.current
    const els = pageEls()
    if (!stage || !els.length) { apply(); return null }
    const mode = els.length === 2 ? 'spread' : 'single'
    const rects = mode === 'spread' ? { left: relRect(els[0], stage), right: relRect(els[1], stage) } : { page: relRect(els[0], stage) }
    const oldFaces = mode === 'spread' ? { left: snapshotPage(els[0]), right: snapshotPage(els[1]) } : { page: snapshotPage(els[0]) }
    const oldKey = pagesRef.current.join('-')
    const ctrl = startTurn({
      stage, dir, mode, rects, oldFaces,
      apply: async () => { apply(); await waitPages(oldKey) },
      prepareNew: async () => {
        const n = pageEls()
        const a = n[0] ? snapshotPage(n[0]) : null
        const b = n[1] ? snapshotPage(n[1]) : a
        return { left: a, right: b, page: a }
      },
      revert: async () => { const k = pagesRef.current.join('-'); revert?.(); await waitPages(k) },
    })
    active.current = ctrl
    return ctrl
  }, [])

  useImperativeHandle(ref, () => ({
    /** Animated turn for keys, buttons and taps. */
    turn(dir, apply) {
      const ctrl = begin(dir, apply)
      ctrl?.play()
    },
  }), [begin])

  // Drag a corner (mouse) or swipe (touch) to turn
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    return attachTurnGesture(stage, {
      enabled: () => propsRef.current.tool === 'select' && propsRef.current.zoom.mode === 'page',
      width: () => (pageEls()[0]?.getBoundingClientRect().width || 500),
      begin: (dir) => {
        const plan = propsRef.current.onDragTurn?.(dir)
        if (!plan) return null
        if (propsRef.current.effect !== 'curl') { plan.apply(); return null }
        return begin(dir, plan.apply, plan.revert)
      },
    })
  }, [begin])

  const handleMouseUp = useSelectionHandling(stageRef, { tool, marks, onTextSelect, onMarkClick })

  const spread = pages.length > 1
  const gap = spread ? 0 : 0
  const narrow = box.w < 600
  const padX = narrow ? 10 : 28
  const padY = narrow ? 14 : 34
  function scaleFor(p) {
    const s = sizes[p]
    if (!s || !box.w) return 0
    const availW = (box.w - padX * 2 - gap) / (spread ? 2 : 1)
    const availH = box.h - padY * 2
    const fitPage = Math.min(availW / s.width, availH / s.height)
    if (zoom.mode === 'width') return Math.max(0.2, availW / s.width)
    if (zoom.mode === 'custom') return Math.max(0.2, fitPage * zoom.value)
    return Math.max(0.2, fitPage)
  }

  const overflowing = zoom.mode !== 'page'
  const animClass = effect === 'slide' ? `fx-slide dir-${direction || 'none'}` : ''

  return (
    <div
      ref={stageRef}
      className={`fixed-stage ${overflowing ? 'scrollable' : ''} tool-${tool} theme-${pageTheme}`}
      onMouseUp={handleMouseUp}
      style={{ '--pad-x': `${padX}px`, '--pad-y': `${padY}px` }}
    >
      <div key={effect === 'slide' ? pages.join('-') : 'group'} className={`page-group ${spread ? 'spread' : ''} ${animClass}`}>
        {pages.map((p, i) => (
          <FixedPage
            key={p}
            doc={doc}
            pageNo={p}
            scale={scaleFor(p)}
            side={spread ? (i === 0 ? 'left' : 'right') : 'single'}
            brightness={brightness}
            marks={marks.filter((m) => m.page === p)}
            pins={pins.filter((n) => n.page === p)}
            keepsakes={bookmarks.filter((b) => b.page === p)}
            isLast={p === totalPages}
            isFirst={p === 1}
            finishedAt={finishedAt}
            tool={tool}
            turnable={tool === 'select' && zoom.mode === 'page'}
            draftColor={draftColor}
            selectedMarkId={selectedMarkId}
            searchQuery={searchQuery}
            onAreaMark={onAreaMark}
            onPinPlace={onPinPlace}
            onPinClick={onPinClick}
            onKeepsakeClick={onKeepsakeClick}
            inkStrokes={ink?.[p] || NO_INK}
            onInkCommit={onInkCommit}
            inkPrefs={inkPrefs}
            inkActive={inkActive}
            onPen={onPen}
            onReady={markReady}
            onPending={markPending}
          />
        ))}
        {spread && <div className="spread-gutter" />}
      </div>
    </div>
  )
})

export default FixedView

const FixedPage = memo(function FixedPage({
  doc, pageNo, scale, side, brightness, marks, pins, keepsakes, isLast, isFirst, finishedAt, tool, turnable, draftColor, selectedMarkId,
  searchQuery, onAreaMark, onPinPlace, onPinClick, onKeepsakeClick, onReady, onPending, inkStrokes, onInkCommit, inkPrefs, inkActive, onPen,
}) {
  const pageRef = useRef(null)
  const canvasRef = useRef(null)
  const imgRef = useRef(null)
  const textRef = useRef(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [size, setSize] = useState(null)
  const [draft, setDraft] = useState(null)
  const dragRef = useRef(null)

  useEffect(() => {
    if (!scale) return
    let task = null
    let alive = true
    setReady(false)
    setError('')
    onPending?.(pageNo)
    ;(async () => {
      try {
        const base = await doc.getPageSize(pageNo)
        if (!alive) return
        setSize({ width: Math.floor(base.width * scale), height: Math.floor(base.height * scale) })
        task = await doc.renderPage(pageNo, { canvas: canvasRef.current, textLayer: textRef.current, image: imgRef.current, scale })
        await task.promise
        if (alive) { setReady(true); onReady?.(pageNo) }
      } catch (err) {
        if (err?.name === 'RenderingCancelledException' || !alive) return
        console.error(err)
        setError('This page could not be drawn. Try zooming or reopening the book.')
        setReady(true)
        onReady?.(pageNo)
      }
    })()
    return () => { alive = false; task?.cancel?.() }
  }, [doc, pageNo, scale, onReady, onPending])

  useEffect(() => {
    const layer = textRef.current
    if (!layer || !ready) return
    layer.querySelectorAll('.kz-search-hit').forEach((el) => el.classList.remove('kz-search-hit'))
    const q = (searchQuery || '').trim().toLowerCase()
    if (q.length < 2) return
    layer.querySelectorAll('span').forEach((span) => { if (span.textContent.toLowerCase().includes(q)) span.classList.add('kz-search-hit') })
  }, [searchQuery, ready])

  function point(e) {
    const b = pageRef.current.getBoundingClientRect()
    return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) }
  }
  function onPointerDown(e) {
    if (tool !== 'area') return
    e.preventDefault()
    pageRef.current.setPointerCapture(e.pointerId)
    const p = point(e)
    dragRef.current = p
    setDraft({ left: p.x, top: p.y, width: 0, height: 0 })
  }
  function onPointerMove(e) {
    if (tool !== 'area' || !dragRef.current) return
    const a = dragRef.current
    const b = point(e)
    setDraft({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) })
  }
  function onPointerUp(e) {
    if (tool === 'area' && dragRef.current) {
      const rect = draft
      dragRef.current = null
      setDraft(null)
      if (rect && rect.width > 0.01 && rect.height > 0.006) onAreaMark?.(pageNo, rect, e)
    }
  }
  function onClick(e) {
    if (tool === 'pin' && !e.target.closest('.kz-pin, .keepsake-corner')) {
      const p = point(e)
      onPinPlace?.(pageNo, p.x, p.y, { left: e.clientX, top: e.clientY, right: e.clientX, bottom: e.clientY, width: 0, height: 0 })
    }
  }

  const isImage = doc.format !== 'pdf'
  const dim = brightness < 0 ? Math.abs(brightness) / 100 : 0
  const outer = side === 'left' ? 'left' : 'right'

  return (
    <div
      ref={pageRef}
      className={`kz-page ${side} ${ready ? 'ready' : 'loading'}`}
      data-page={pageNo}
      style={size ? { width: size.width, height: size.height } : { width: 300, height: 420 }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onClick={onClick}
    >
      {isImage ? <img ref={imgRef} className="kz-page-img" alt={`Page ${pageNo}`} draggable={false} /> : <canvas ref={canvasRef} />}
      <div className="kz-marks" aria-hidden="true">
        {marks.map((m) => normRects(m).map((rr, i) => {
          const style = { left: `${rr.left * 100}%`, top: `${rr.top * 100}%`, width: `${rr.width * 100}%`, height: `${rr.height * 100}%`, '--mark': colorCss(m.color) }
          return <span key={`${m.id}-${i}`} className={`kz-mark ${m.kind === 'underline' ? `ul ul-${normalizeStyle(m.style)}` : 'hl'} ${m.area ? 'area' : ''} ${selectedMarkId === m.id ? 'selected' : ''}`} style={style} />
        }))}
        {draft && <span className="kz-mark hl area draft" style={{ left: `${draft.left * 100}%`, top: `${draft.top * 100}%`, width: `${draft.width * 100}%`, height: `${draft.height * 100}%`, '--mark': colorCss(draftColor) }} />}
      </div>
      {!isImage && <div ref={textRef} className="textLayer kz-text" />}
      {dim > 0 && <div className="kz-dim" style={{ opacity: dim }} />}

      {keepsakes.length > 0 && (
        <div className={`keepsake-corners ${outer}`}>
          {keepsakes.slice(0, 3).map((b, i) => (
            <button
              key={b.id}
              className="keepsake-corner"
              style={{ '--i': i }}
              onClick={(e) => { e.stopPropagation(); onKeepsakeClick?.(b, e.currentTarget) }}
              aria-label={`Bookmark: ${b.title}`}
              data-tip={b.title}
            >
              <Keepsake preset={bookmarkPresets.find((p) => p.id === b.flowerPreset)} imageUrl={b.imageUrl} size={58} />
            </button>
          ))}
        </div>
      )}

      {inkPrefs && (
        <InkLayer strokes={inkStrokes} onCommit={(st) => onInkCommit(pageNo, st)} prefs={inkPrefs} active={inkActive} unitWidth={INK_W} onPen={onPen} />
      )}

      {pins.map((n) => (
        <button
          key={n.id}
          className={`kz-pin note-${n.color || 'amber'}`}
          style={{ left: `${n.x * 100}%`, top: `${n.y * 100}%` }}
          onClick={(e) => { e.stopPropagation(); onPinClick?.(n, e.currentTarget) }}
          aria-label="Open pinned note"
          data-tip={n.content.length > 40 ? `${n.content.slice(0, 40)}…` : n.content}
          data-tip-side="top"
        >
          <StickyNote size={14} />
        </button>
      ))}

      {turnable && side !== 'left' && !isLast && <span className="corner-hotspot next" data-turn="next" aria-hidden="true"><i /></span>}
      {turnable && side !== 'right' && !isFirst && <span className="corner-hotspot prev" data-turn="prev" aria-hidden="true"><i /></span>}

      {finishedAt && isLast && (
        <div className="kz-finished"><strong>Finished</strong><span>{new Date(finishedAt).toLocaleDateString()}</span></div>
      )}
      {!ready && <div className="kz-page-skeleton skeleton" />}
      {error && <div className="kz-page-error">{error}</div>}
    </div>
  )
})

/* ================================================================== */
/* Scroll: every page in one continuous, smoothly scrolling column     */
/* ================================================================== */

const GAP = 18 // px between pages
const OVERSCAN = 1.5 // screens of pages kept drawn above and below the view

/**
 * Continuous vertical reading for PDFs, comics and images. Pages sit one
 * under another like a long document; only those near the view are drawn,
 * so a 900-page PDF scrolls as lightly as a 9-page one.
 */
const LETTER = { width: 612, height: 792 }
const sameView = (a, b) => a.top === b.top && a.h === b.h

export const ScrollView = forwardRef(function ScrollView({
  doc, page, total, zoom, pageTheme, brightness, marks, pins, bookmarks, finishedAt,
  tool, draftColor, selectedMarkId, searchQuery, onTextSelect, onMarkClick, onAreaMark, onPinPlace, onPinClick, onZoomGesture,
  onKeepsakeClick, ink, onInkCommit, inkPrefs, inkActive, onPen, onPageChange,
}, ref) {
  const stageRef = useRef(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [sizes, setSizes] = useState({})
  const [view, setView] = useState({ top: 0, h: 0 })
  const reported = useRef(page)
  const anchor = useRef({ page, frac: 0 }) // where we are, kept across zoom and resize
  const restoring = useRef(true)

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setBox({ w: Math.floor(width), h: Math.floor(height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // page sizes: the ones near the view first, then the rest quietly in the background
  const wanted = useRef(new Set())
  const fetchSizes = useCallback(async (list) => {
    const need = list.filter((p) => p >= 1 && p <= total && !wanted.current.has(p))
    if (!need.length) return
    need.forEach((p) => wanted.current.add(p))
    const got = await Promise.all(need.map(async (p) => [p, await doc.getPageSize(p)]))
    setSizes((s) => ({ ...s, ...Object.fromEntries(got) }))
  }, [doc, total])
  useEffect(() => {
    fetchSizes([1, page, page + 1, page + 2])
    if (doc.format !== 'pdf') return // comics: sizes come as pages are reached (each needs its image)
    let alive = true
    ;(async () => {
      for (let p = 1; p <= total && alive; p += 40) {
        await fetchSizes(Array.from({ length: 40 }, (_, i) => p + i))
        await new Promise((r) => setTimeout(r, 30))
      }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, total])

  // layout: each page's scale, height and top
  const narrow = box.w < 600
  const padX = narrow ? 8 : 32
  const padY = narrow ? 14 : 28
  // a stable stand-in until a page's real size arrives (a fresh object each render would re-run the layout forever)
  const fallback = sizes[page] || sizes[1] || LETTER
  const layout = useMemo(() => {
    const out = new Array(total + 1)
    const avail = Math.max(200, box.w - padX * 2)
    const column = zoom.mode === 'width' ? avail : Math.min(avail, 920)
    let y = padY
    for (let p = 1; p <= total; p++) {
      const s = sizes[p] || fallback
      let scale = column / s.width
      if (zoom.mode === 'custom') scale *= zoom.value
      const h = Math.floor(s.height * scale)
      out[p] = { top: y, h, w: Math.floor(s.width * scale), scale }
      y += h + GAP
    }
    out[0] = { height: y - GAP + padY, width: Math.max(...out.slice(1).map((o) => o.w), 0) + padX * 2 }
    return out
  }, [sizes, fallback, total, box.w, padX, padY, zoom.mode, zoom.value])

  const pageAt = useCallback((y) => {
    let lo = 1, hi = total
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (layout[mid].top <= y) lo = mid
      else hi = mid - 1
    }
    return lo
  }, [layout, total])

  const scrollToPage = useCallback((p, { smooth = true, frac = 0 } = {}) => {
    const el = stageRef.current
    const at = layout[clampPage(p, total)]
    if (!el || !at) return
    const top = Math.max(0, at.top - (frac ? 0 : padY) + frac * at.h)
    el.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' })
  }, [layout, total, padY])

  // keep our place when the layout changes (zoom, window size, sizes arriving);
  // left alone when nothing above us moved, so momentum scrolling is never interrupted
  const placed = useRef(null)
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el || !box.w) return
    const { page: p, frac } = anchor.current
    const at = layout[clampPage(p, total)]
    const key = at && `${p}:${at.top}:${at.h}`
    if (at && (restoring.current || key !== placed.current)) {
      el.scrollTop = Math.max(0, at.top + frac * (at.h + GAP) - (restoring.current ? padY : 0))
    }
    placed.current = key
    restoring.current = false
    const next = { top: el.scrollTop, h: el.clientHeight }
    setView((v) => (sameView(v, next) ? v : next))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout])

  // reading position: the page under the upper third of the view
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const top = el.scrollTop
        setView({ top, h: el.clientHeight })
        const p = pageAt(top + el.clientHeight * 0.33)
        // the anchor is the page at the top of the view, so zooming keeps your line in place
        const topPage = pageAt(top)
        const tAt = layout[topPage]
        if (tAt) {
          anchor.current = { page: topPage, frac: Math.max(0, (top - tAt.top) / (tAt.h + GAP)) }
          placed.current = `${topPage}:${tAt.top}:${tAt.h}`
        }
        if (p !== reported.current) { reported.current = p; onPageChange?.(p) }
        fetchSizes([p - 2, p - 1, p, p + 1, p + 2, p + 3])
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => { el.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf) }
  }, [layout, pageAt, onPageChange, fetchSizes])

  // jumps from outside (contents, scrubber, search, bookmarks, keys)
  useEffect(() => {
    if (page === reported.current) return
    reported.current = page
    anchor.current = { page, frac: 0 }
    scrollToPage(page, { smooth: Math.abs(page - pageAt(stageRef.current?.scrollTop || 0)) <= 3 })
  }, [page, scrollToPage, pageAt])

  useImperativeHandle(ref, () => ({
    /** One screen down or up, keeping a few lines of overlap so nothing is missed. */
    scrollScreen(dir) {
      const el = stageRef.current
      if (el) el.scrollBy({ top: (dir === 'next' ? 1 : -1) * el.clientHeight * 0.88, behavior: 'smooth' })
    },
    scrollToPage,
  }), [scrollToPage])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e) => { if (e.ctrlKey) { e.preventDefault(); onZoomGesture?.(-e.deltaY) } }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [onZoomGesture])

  const handleMouseUp = useSelectionHandling(stageRef, { tool, marks, onTextSelect, onMarkClick })

  const lo = pageAt(Math.max(0, view.top - view.h * OVERSCAN))
  const hi = pageAt(view.top + view.h * (1 + OVERSCAN))
  const drawn = []
  for (let p = lo; p <= hi; p++) drawn.push(p)

  return (
    <div
      ref={stageRef}
      className={`scroll-stage tool-${tool} theme-${pageTheme}`}
      onMouseUp={handleMouseUp}
      tabIndex={-1}
    >
      <div className="scroll-column" style={{ height: layout[0].height, width: zoom.mode === 'custom' ? layout[0].width : '100%' }}>
        {drawn.map((p) => {
          const at = layout[p]
          return (
            <div key={p} className="scroll-slot" style={{ top: at.top, height: at.h, width: at.w }}>
              <FixedPage
                doc={doc}
                pageNo={p}
                scale={at.scale}
                side="single"
                brightness={brightness}
                marks={marks.filter((m) => m.page === p)}
                pins={pins.filter((n) => n.page === p)}
                keepsakes={bookmarks.filter((b) => b.page === p)}
                isLast={p === total}
                isFirst={p === 1}
                finishedAt={finishedAt}
                tool={tool}
                turnable={false}
                draftColor={draftColor}
                selectedMarkId={selectedMarkId}
                searchQuery={searchQuery}
                onAreaMark={onAreaMark}
                onPinPlace={onPinPlace}
                onPinClick={onPinClick}
                onKeepsakeClick={onKeepsakeClick}
                inkStrokes={ink?.[p] || NO_INK}
                onInkCommit={onInkCommit}
                inkPrefs={inkPrefs}
                inkActive={inkActive}
                onPen={onPen}
              />
              <span className="scroll-page-no" aria-hidden="true">{p}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
})

function clampPage(p, total) { return Math.min(total, Math.max(1, p)) }
