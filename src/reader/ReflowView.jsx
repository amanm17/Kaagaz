import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import {
  clearKaagazHighlights, ensureHighlightStyles, highlightName, offsetAtPoint, offsetsFromRange, rangeFromOffsets, supportsHighlights,
} from './marks'
import { startTurn, relRect, attachTurnGesture } from './pageCurl'
import InkLayer from '../lib/ink/InkLayer'
import { strokeBox } from '../lib/ink/ink'

const MARGINS = { narrow: 32, normal: 64, wide: 120 }

/**
 * Reflowable reader body (EPUB, Markdown, plain text). Chapters are laid out
 * in CSS columns and turned like pages. Marks are drawn with the CSS Custom
 * Highlight API, so the book's DOM is never rewritten.
 */
const EMPTY = []

const ReflowView = forwardRef(function ReflowView({ doc, initial, prefs, spread, effect, marks, selectedMarkId, onLocation, onSelect, onMarkClick, onReady, ink, onInkCommit, inkPrefs, inkActive, onPen, children }, ref) {
  const viewportRef = useRef(null)
  const contentRef = useRef(null)
  const stageRef = useRef(null)
  const sheetRef = useRef(null)
  const curlRef = useRef(null)
  const state = useRef({ chapter: -1, page: 0, pages: 1, step: 1, loading: false })
  const marksRef = useRef(marks)
  const [chapter, setChapter] = useState(-1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  marksRef.current = marks

  useEffect(() => { ensureHighlightStyles(); return () => clearKaagazHighlights() }, [])

  const [inkTick, setInkTick] = useState(0)
  const inkGesture = useRef(false)
  const report = useCallback(() => {
    setInkTick((t) => t + 1)
    const s = state.current
    onLocation?.({ chapter: s.chapter, page: s.page, pages: s.pages, ratio: s.pages > 1 ? s.page / s.pages : 0 })
  }, [onLocation])

  const applyMarks = useCallback(() => {
    if (!supportsHighlights()) return
    const root = contentRef.current
    for (const name of Array.from(CSS.highlights.keys())) if (name.startsWith('kz-hl') || name.startsWith('kz-ul') || name === 'kz-selected') CSS.highlights.delete(name)
    if (!root) return
    const groups = new Map()
    for (const m of marksRef.current) {
      if (m.chapter !== state.current.chapter || m.start == null) continue
      const range = rangeFromOffsets(root, m.start, m.end)
      if (!range) continue
      const name = highlightName(m)
      if (!groups.has(name)) groups.set(name, new Highlight())
      groups.get(name).add(range)
      if (m.id === selectedMarkId) {
        CSS.highlights.set('kz-selected', new Highlight(range.cloneRange()))
      }
    }
    groups.forEach((hl, name) => CSS.highlights.set(name, hl))
  }, [selectedMarkId])

  useEffect(() => { applyMarks() }, [marks, applyMarks])

  const setPage = useCallback((p, animate = true) => {
    const s = state.current
    s.page = Math.max(0, Math.min(s.pages - 1, p))
    const el = contentRef.current
    if (!el) return
    el.style.transition = animate && effect !== 'none' ? '' : 'none'
    el.style.transform = `translateX(${-s.page * s.step}px)`
    if (!animate || effect === 'none') void el.offsetWidth
    report()
  }, [effect, report])

  const paginate = useCallback(() => {
    const vp = viewportRef.current
    const el = contentRef.current
    if (!vp || !el) return
    const gap = MARGINS[prefs.margins] ?? 64
    const W = vp.clientWidth
    const colW = spread ? (W - gap) / 2 : W
    el.style.columnWidth = `${colW}px`
    el.style.columnGap = `${gap}px`
    el.style.height = `${vp.clientHeight}px`
    const step = W + gap
    const pages = Math.max(1, Math.round((el.scrollWidth + gap) / step))
    state.current.step = step
    state.current.pages = pages
  }, [prefs.margins, spread])

  const pageOfRect = useCallback((rect) => {
    const el = contentRef.current
    const base = el.getBoundingClientRect()
    const x = rect.left - base.left + 1
    return Math.max(0, Math.floor(x / state.current.step))
  }, [])

  const loadChapter = useCallback(async (ch, target = {}) => {
    const count = doc.chapters.length
    if (ch < 0 || ch >= count) return false
    const s = state.current
    const el = contentRef.current
    if (ch !== s.chapter) {
      s.loading = true
      setLoading(true)
      setError('')
      try {
        const { html } = await doc.loadChapter(ch)
        el.innerHTML = html || '<p class="kz-empty-chapter">This section is empty.</p>'
      } catch (err) {
        console.error(err)
        setError('This chapter could not be opened.')
        el.innerHTML = ''
      }
      s.chapter = ch
      setChapter(ch)
      // wait for images (bounded) + fonts so the column count is right
      const imgs = Array.from(el.querySelectorAll('img'))
      await Promise.race([
        Promise.all(imgs.map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r })))),
        new Promise((r) => setTimeout(r, 1200)),
      ])
      await document.fonts?.ready
      s.loading = false
      setLoading(false)
    }
    paginate()
    let page = 0
    if (target.end) page = s.pages - 1
    else if (typeof target.ratio === 'number') page = Math.round(target.ratio * s.pages)
    else if (target.anchor) {
      const node = el.querySelector(`[id="${CSS.escape(target.anchor)}"]`)
      if (node) page = pageOfRect(node.getBoundingClientRect())
    } else if (typeof target.offset === 'number') {
      const range = rangeFromOffsets(el, target.offset, target.offset + (target.length || 1))
      if (range) {
        page = pageOfRect(range.getBoundingClientRect())
        if (target.flash && supportsHighlights()) {
          CSS.highlights.set('kz-search', new Highlight(range))
          window.setTimeout(() => CSS.highlights.delete('kz-search'), 2600)
        }
      }
    }
    setPage(page, !!target.animate)
    applyMarks()
    return true
  }, [doc, paginate, pageOfRect, setPage, applyMarks])

  // Initial open
  useEffect(() => {
    let alive = true
    ;(async () => {
      await loadChapter(Math.min(initial?.chapter || 0, doc.chapters.length - 1), { ratio: initial?.ratio || 0 })
      if (alive) onReady?.()
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc])

  // Re-paginate on size/typography changes, keeping the reading position
  useLayoutEffect(() => {
    const vp = viewportRef.current
    if (!vp) return
    let frame = 0
    const relayout = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const s = state.current
        if (s.chapter < 0 || s.loading) return
        const ratio = s.pages > 1 ? s.page / s.pages : 0
        paginate()
        setPage(Math.round(ratio * s.pages), false)
      })
    }
    const ro = new ResizeObserver(relayout)
    ro.observe(vp)
    relayout()
    return () => { ro.disconnect(); cancelAnimationFrame(frame) }
  }, [paginate, setPage, prefs.font, prefs.size, prefs.lineHeight, prefs.justify, prefs.margins, spread])

  /* ---------------- handwriting anchored to the text ----------------
   * Each stroke is pinned to the character nearest to it and stored in em
   * offsets from that character, so circles and margin notes follow their
   * words when the text size, typeface or page width changes. */
  const fs = prefs.size
  const geometry = useCallback(() => {
    const sheet = sheetRef.current, vp = viewportRef.current, root = contentRef.current
    if (!sheet || !vp || !root) return null
    const sR = sheet.getBoundingClientRect()
    const vR = vp.getBoundingClientRect()
    const cR = root.getBoundingClientRect()
    const k = sheet.offsetWidth / (sR.width || 1)
    const vpX = (vR.left - sR.left) * k
    const vpW = vp.clientWidth
    const gap = parseFloat(root.style.columnGap) || 0
    const colW = spread ? (vpW - gap) / 2 : vpW
    // the text column a sheet x falls in: [left, right]
    const column = (x) => (spread && x > vpX + colW + gap / 2 ? [vpX + colW + gap, vpX + vpW] : [vpX, vpX + colW])
    return { sheet, root, sR, vR, cR, k, vpX, vpY: (vR.top - sR.top) * k, column }
  }, [spread])

  const anchorPoint = useCallback((g, offset) => {
    const range = rangeFromOffsets(g.root, offset, offset + 1)
    if (!range) return null
    const r = range.getClientRects()[0] || range.getBoundingClientRect()
    if (!r || (!r.width && !r.height && !r.left && !r.top)) return null
    const s = state.current
    return [g.vpX + (r.left - g.cR.left) * g.k - s.page * s.step, g.vpY + (r.top - g.cR.top) * g.k]
  }, [])

  const projected = useRef(new Map())
  const [localInk, setLocalInk] = useState([])
  const chapterInk = ink?.[chapter] || EMPTY
  useLayoutEffect(() => {
    const g = geometry()
    const map = new Map()
    const out = []
    if (g && chapter >= 0 && !loading) {
      const W = g.sheet.offsetWidth
      for (const src of chapterInk) {
        const at = anchorPoint(g, src.a)
        if (!at || at[0] < -40 || at[0] > W + 40) continue
        // margin notes stay in the margin beside their line; strokes over the text follow their word
        const col = g.column(at[0])
        const bx = src.m === 'L' ? col[0] : src.m === 'R' ? col[1] : at[0]
        const local = { id: src.id, t: src.t, c: src.c, s: src.s * fs, pr: src.pr, st: src.st, p: src.p.map(([dx, dy, pr]) => [bx + (src.m ? dx : dx * fs), at[1] + dy * fs, pr]) }
        map.set(src.id, { local, src })
        out.push(local)
      }
    }
    projected.current = map
    setLocalInk(out)
  }, [chapterInk, inkTick, chapter, loading, fs, geometry, anchorPoint])

  const commitInk = useCallback((next) => {
    const g = geometry()
    if (!g) return
    const map = projected.current
    const hidden = chapterInk.filter((x) => !map.has(x.id))
    const out = [...hidden]
    for (const st of next) {
      const known = map.get(st.id)
      if (known && known.local === st) { out.push(known.src); continue }
      // anchor to the character nearest the stroke's centre
      const b = strokeBox(st)
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2
      const clientX = Math.min(g.vR.right - 2, Math.max(g.vR.left + 2, g.sR.left + cx / g.k))
      const clientY = Math.min(g.vR.bottom - 2, Math.max(g.vR.top + 2, g.sR.top + cy / g.k))
      let off = offsetAtPoint(g.root, clientX, clientY)
      if (off == null) {
        for (const [fx, fy] of [[0.5, 0.5], [0.1, 0.1], [0.5, 0.1], [0.1, 0.5]]) {
          off = offsetAtPoint(g.root, g.vR.left + g.vR.width * fx, clientY === g.vR.top + 2 ? g.vR.top + g.vR.height * fy : clientY)
          if (off != null) break
        }
      }
      if (off == null) off = 0
      const at = anchorPoint(g, off) || [g.vpX, g.vpY]
      const col = g.column(cx)
      const m = cx < col[0] ? 'L' : cx > col[1] ? 'R' : null
      const bx = m === 'L' ? col[0] : m === 'R' ? col[1] : at[0]
      const r3 = (n) => Math.round(n * 1000) / 1000
      out.push({ id: st.id, t: st.t, c: st.c, s: st.s / fs, pr: st.pr, st: st.st, a: off, ...(m ? { m } : {}), p: st.p.map(([x, y, pr]) => [m ? Math.round((x - bx) * 10) / 10 : r3((x - at[0]) / fs), r3((y - at[1]) / fs), pr]) })
    }
    onInkCommit?.(state.current.chapter, out)
  }, [geometry, anchorPoint, chapterInk, fs, onInkCommit])

  /** What turning one page in `dir` means right now (null at either end of the book). */
  const planTurn = useCallback((dir) => {
    const s = state.current
    if (s.loading) return null
    const from = { chapter: s.chapter, ratio: s.pages > 1 ? s.page / s.pages : 0, page: s.page }
    if (dir === 'next') {
      if (s.page < s.pages - 1) return { apply: () => setPage(from.page + 1, false), revert: () => setPage(from.page, false), animate: () => setPage(from.page + 1) }
      if (s.chapter < doc.chapters.length - 1) return { apply: () => loadChapter(from.chapter + 1, { ratio: 0 }), revert: () => loadChapter(from.chapter, { ratio: from.ratio }), animate: () => loadChapter(from.chapter + 1, { ratio: 0 }) }
      return null
    }
    if (s.page > 0) return { apply: () => setPage(from.page - 1, false), revert: () => setPage(from.page, false), animate: () => setPage(from.page - 1) }
    if (s.chapter > 0) return { apply: () => loadChapter(from.chapter - 1, { end: true }), revert: () => loadChapter(from.chapter, { ratio: from.ratio }), animate: () => loadChapter(from.chapter - 1, { end: true }) }
    return null
  }, [doc, loadChapter, setPage])

  /** Start a curl over the sheet; the caller plays it or drives it by drag. */
  const beginCurl = useCallback((dir, plan) => {
    curlRef.current?.destroy()
    const stage = stageRef.current
    const sheet = sheetRef.current
    if (!stage || !sheet) { plan.apply(); return null }
    const r = relRect(sheet, stage)
    const half = r.w / 2
    const snap = () => {
      const c = sheet.cloneNode(true)
      c.querySelectorAll('.reflow-loading, .corner-hotspot, .ink-sel-bar').forEach((n) => n.remove())
      Object.assign(c.style, { position: 'absolute', left: '0', top: '0', width: `${r.w}px`, height: `${r.h}px`, margin: '0', boxShadow: 'none', transition: 'none' })
      return c
    }
    const halfOf = (node, off) => {
      const wrap = document.createElement('div')
      Object.assign(wrap.style, { position: 'absolute', left: `${-off}px`, top: '0', width: `${r.w}px`, height: `${r.h}px` })
      wrap.append(node)
      return wrap
    }
    const old = snap()
    const ctrl = startTurn({
      stage,
      dir,
      mode: spread ? 'spread' : 'single',
      radius: 6,
      rects: spread ? { left: { x: r.x, y: r.y, w: half, h: r.h }, right: { x: r.x + half, y: r.y, w: half, h: r.h } } : { page: r },
      oldFaces: spread ? { left: halfOf(old, 0), right: halfOf(snap(), half) } : { page: old },
      apply: async () => { await plan.apply() },
      prepareNew: async () => {
        // the ink for the new page is laid out after React renders; wait a frame
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        return spread ? { left: halfOf(snap(), 0), right: halfOf(snap(), half) } : { page: snap() }
      },
      revert: async () => { await plan.revert() },
    })
    curlRef.current = ctrl
    return ctrl
  }, [spread])

  const turn = useCallback(async (dir) => {
    const plan = planTurn(dir)
    if (!plan) return
    if (effect === 'curl') beginCurl(dir, plan)?.play(760)
    else await plan.animate()
  }, [planTurn, beginCurl, effect])

  const goNext = useCallback(() => turn('next'), [turn])
  const goPrev = useCallback(() => turn('prev'), [turn])

  // Drag a corner or swipe the page to turn it
  const gestureRef = useRef({})
  gestureRef.current = { planTurn, beginCurl, effect }
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    return attachTurnGesture(stage, {
      width: () => (sheetRef.current?.getBoundingClientRect().width || 600) / (spread ? 2 : 1),
      begin: (dir) => {
        const { planTurn: plan, beginCurl: curl, effect: fx } = gestureRef.current
        const p = plan(dir)
        if (!p) return null
        if (fx !== 'curl') { p.animate(); return null }
        return curl(dir, p)
      },
    })
  }, [spread])

  // Touch selection ends without a mouseup
  useEffect(() => {
    if (!window.matchMedia?.('(hover: none)').matches) return
    let t
    const onSel = () => {
      window.clearTimeout(t)
      t = window.setTimeout(() => {
        const sel = window.getSelection()
        const root = contentRef.current
        if (!sel || sel.isCollapsed || !sel.rangeCount || !root?.contains(sel.anchorNode)) return
        const range = sel.getRangeAt(0)
        const { start, end } = offsetsFromRange(root, range)
        const text = sel.toString().replace(/\s+/g, ' ').trim()
        if (text && end > start) onSelect?.({ chapter: state.current.chapter, start, end, text, anchor: range.getBoundingClientRect() })
      }, 450)
    }
    document.addEventListener('selectionchange', onSel)
    return () => { window.clearTimeout(t); document.removeEventListener('selectionchange', onSel) }
  }, [onSelect])

  useImperativeHandle(ref, () => ({
    next: goNext,
    prev: goPrev,
    goTo(ch, target = {}) { return loadChapter(ch, target) },
    goToRatio(ch, ratio) { return loadChapter(ch, { ratio }) },
    current() { return { ...state.current } },
    async nextChapter() { const s = state.current; if (s.chapter < doc.chapters.length - 1) await loadChapter(s.chapter + 1, { ratio: 0 }) },
    async prevChapter() { const s = state.current; await loadChapter(s.page > 0 ? s.chapter : Math.max(0, s.chapter - 1), { ratio: 0 }) },
    clearSelection() { window.getSelection()?.removeAllRanges() },
  }), [doc, loadChapter, goNext, goPrev])

  function handleMouseUp(e) {
    if (inkGesture.current || inkActive) { inkGesture.current = false; return }
    const root = contentRef.current
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed && sel.rangeCount) {
      const range = sel.getRangeAt(0)
      if (!root.contains(range.commonAncestorContainer)) return
      const { start, end } = offsetsFromRange(root, range)
      const text = sel.toString().replace(/\s+/g, ' ').trim()
      if (text && end > start) onSelect?.({ chapter: state.current.chapter, start, end, text, anchor: range.getBoundingClientRect() })
      return
    }
    const link = e.target.closest?.('[data-kz-href]')
    if (link) {
      const [ch, anchor] = link.getAttribute('data-kz-href').split('#')
      loadChapter(Number(ch), { anchor: anchor || null, animate: true })
      return
    }
    if (e.target.closest?.('a[href], [data-turn], .keepsake-corner')) return
    const off = offsetAtPoint(root, e.clientX, e.clientY)
    if (off != null) {
      const hit = marksRef.current.find((m) => m.chapter === state.current.chapter && m.start <= off && off < m.end)
      if (hit) {
        const range = rangeFromOffsets(root, hit.start, hit.end)
        const rects = range ? Array.from(range.getClientRects()) : []
        const near = rects.find((r) => e.clientY >= r.top - 4 && e.clientY <= r.bottom + 4) || range?.getBoundingClientRect()
        onMarkClick?.(hit, near || { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 })
        return
      }
    }
    // Tap the outer edges to turn pages
    const vp = viewportRef.current.getBoundingClientRect()
    const rel = (e.clientX - vp.left) / vp.width
    if (rel < 0.12) goPrev()
    else if (rel > 0.88) goNext()
  }

  const style = {
    '--rf-font': prefs.font === 'sans' ? 'var(--sans)' : prefs.font === 'newsreader' ? '"Newsreader Variable", Georgia, serif' : prefs.font === 'mono' ? 'ui-monospace, "SF Mono", Menlo, monospace' : 'Georgia, "Times New Roman", serif',
    '--rf-size': `${prefs.size}px`,
    '--rf-lh': prefs.lineHeight,
    '--rf-align': prefs.justify ? 'justify' : 'start',
    '--rf-pad': `${(MARGINS[prefs.margins] ?? 64) / 2}px`,
  }

  return (
    <div ref={stageRef} className={`reflow-stage theme-${prefs.pageTheme}`} style={style}>
      <div ref={sheetRef} className={`reflow-sheet ${spread ? 'spread' : ''}`}>
        <div ref={viewportRef} className="reflow-viewport" onMouseUp={handleMouseUp}>
          <div ref={contentRef} className={`reflow-content fx-${effect}`} lang="" />
        </div>
        {spread && <div className="spread-gutter" />}
        {loading && <div className="reflow-loading"><span className="skeleton" /><span className="skeleton" /><span className="skeleton short" /></div>}
        {error && <div className="kz-page-error">{error}</div>}
        {chapter >= 0 && <div className="reflow-running-head">{doc.chapters[chapter]?.title}</div>}
        <span className="corner-hotspot next" data-turn="next" aria-hidden="true"><i /></span>
        <span className="corner-hotspot prev" data-turn="prev" aria-hidden="true"><i /></span>
        {children}
        {inkPrefs && (
          <InkLayer
            strokes={localInk}
            onCommit={commitInk}
            prefs={inkPrefs}
            active={inkActive}
            unitWidth={0}
            onPen={onPen}
            onBegin={() => { inkGesture.current = true }}
          />
        )}
      </div>
    </div>
  )
})

export default ReflowView
