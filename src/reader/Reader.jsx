import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, ListTree, Search, Highlighter, Bookmark, BookmarkCheck, Type, Timer, MoreHorizontal, ChevronLeft, ChevronRight,
  MousePointer2, SquareDashed, StickyNote, Camera, Maximize2, Minimize2, CheckCircle2, Keyboard, Command, Download, Undo2, Redo2,
  Trash2, Pencil, ZoomIn, ZoomOut, Columns2, Square, BookOpenText, Shirt, Sun, Layers, X, PenLine, Hourglass, Clock3, ScrollText,
} from 'lucide-react'
import { db, getSetting, saveSetting } from '../db/indexedDb'
import { openDocument, makeThumbnail } from '../lib/docs'
import { blobToDataUrl, compressImage, clamp } from '../lib/files'
import { formatLabel } from '../lib/importBooks'
import { useDialog, useToast } from '../ui/feedback'
import Popover, { usePopover } from '../ui/Popover'
import CommandPalette, { ShortcutsHelp } from '../ui/CommandPalette'
import { useHotkeys, MOD } from '../ui/hotkeys'
import { bookmarkPresets } from '../data/botanicals.jsx'
import FixedView, { ScrollView } from './FixedView'
import ReflowView from './ReflowView'
import SelectionMenu from './SelectionMenu'
import { ContentsPanel, SearchPanel, MarksPanel } from './panels'
import { DisplayControls, TimerControls, DEFAULT_PREFS, fmtTime, BookmarkPicker, JacketPicker } from './controls'
import { recordStudy, flushStudy, studySummary, fmtDuration } from '../lib/study'
import { JACKETS, jacketClass, jacketStyle } from '../lib/jackets'
import { Keepsake } from '../data/botanicals.jsx'
import DeskBackdrop from '../ui/DeskBackdrop'
import { einkCommands } from '../eink/EinkSwitch'
import { useEink, useEinkDark, einkRefresh } from '../eink/eink'
import { saveFile, setFullscreen } from '../lib/desktop'
import InkToolbar, { useInkPrefs } from '../lib/ink/InkToolbar'
import { colorCss, normalizeStyle, normRects } from './marks'
import '../styles/reader.css'

const TABLES = { highlights: db.highlights, notes: db.notes, bookmarks: db.bookmarks }

export default function Reader({ bookId, onHome }) {
  const dialog = useDialog()
  const toast = useToast()

  const [book, setBook] = useState(null)
  const [doc, setDoc] = useState(null)
  const [error, setError] = useState('')
  const [prefs, setPrefsState] = useState(DEFAULT_PREFS)
  const [desk, setDeskState] = useState(null)
  const [zoom, setZoom] = useState({ mode: 'page', value: 1 })

  const [page, setPage] = useState(1)
  const [direction, setDirection] = useState(null)
  const [reflowLoc, setReflowLoc] = useState({ chapter: 0, page: 0, pages: 1, ratio: 0 })
  const reflowRef = useRef(null)
  const scrollRef = useRef(null)
  const fixedRef = useRef(null)
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))

  const [marks, setMarks] = useState([])
  const [notes, setNotes] = useState([])
  const [bookmarks, setBookmarks] = useState([])
  const [toc, setToc] = useState([])

  const [panel, setPanel] = useState(null)
  const [marksTab, setMarksTab] = useState('highlights')
  const [tool, setTool] = useState('select')
  const [markColor, setMarkColor] = useState('amber')
  const [selTarget, setSelTarget] = useState(null)
  const [pinEdit, setPinEdit] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchSeed, setSearchSeed] = useState('')

  const [undoStack, setUndoStack] = useState([])
  const [redoStack, setRedoStack] = useState([])

  const [focusMode, setFocusMode] = useState(false)
  const [chromeHidden, setChromeHidden] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [scrub, setScrub] = useState(null)

  const [session, setSession] = useState(0)
  const [totalTime, setTotalTime] = useState(0)
  const [todayBase, setTodayBase] = useState(0)
  const [session0, setSession0] = useState(0)
  const sessionRef = useRef(0)
  const [bmTarget, setBmTarget] = useState(null)
  const [focusAuto, setFocusAuto] = useState(false)
  const [focus, setFocus] = useState({ minutes: 25, remaining: 25 * 60, running: false })
  // the clock has two jobs: track how long this book is read, or count down a timer
  const [clockMode, setClockModeState] = useState('spent')
  const [tracking, setTracking] = useState(true)
  const [trackAuto, setTrackAuto] = useState(true)
  const trackingRef = useRef(true)
  trackingRef.current = tracking
  sessionRef.current = session
  const studiedToday = todayBase + session - session0
  const lastActive = useRef(Date.now())
  const endToastShown = useRef(false)
  const turned = useRef(false)

  /* ---------------- handwriting on pages ---------------- */
  const [inkPrefs, setInkPrefs] = useInkPrefs()
  const [inkMode, setInkMode] = useState(false)
  const [inkBar, setInkBar] = useState(false)
  const [ink, setInk] = useState({})
  const inkRef = useRef({})
  inkRef.current = ink
  const inkHist = useRef({ undo: [], redo: [] })
  const [, setInkVersion] = useState(0)
  const inkTimers = useRef({})

  useEffect(() => {
    db.inks.where('bookId').equals(bookId).toArray().then((rows) => setInk(Object.fromEntries(rows.map((r) => [r.n, r.strokes]))))
  }, [bookId])

  const writeInk = useCallback((n, strokes) => {
    setInk((m) => ({ ...m, [n]: strokes }))
    window.clearTimeout(inkTimers.current[n])
    inkTimers.current[n] = window.setTimeout(() => {
      const key = `${bookId}:${n}`
      if (strokes.length) db.inks.put({ id: key, bookId, n, strokes, updatedAt: Date.now() })
      else db.inks.delete(key)
    }, 400)
  }, [bookId])

  const commitInk = useCallback((n, strokes) => {
    inkHist.current.undo.push({ n, before: inkRef.current[n] || [], after: strokes })
    if (inkHist.current.undo.length > 200) inkHist.current.undo.shift()
    inkHist.current.redo = []
    setInkVersion((v) => v + 1)
    writeInk(n, strokes)
  }, [writeInk])

  const inkStep = useCallback((from, to, key) => {
    const step = inkHist.current[from].pop()
    if (!step) return
    inkHist.current[to].push(step)
    setInkVersion((v) => v + 1)
    writeInk(step.n, step[key])
  }, [writeInk])
  const inkUndo = useCallback(() => inkStep('undo', 'redo', 'before'), [inkStep])
  const inkRedo = useCallback(() => inkStep('redo', 'undo', 'after'), [inkStep])
  const toggleInk = useCallback(() => {
    setInkMode((on) => { setInkBar(!on); return !on })
    setTool('select')
    setSelTarget(null)
  }, [])
  const openInkBar = useCallback(() => setInkBar(true), [])

  const display = usePopover()
  const timerPop = usePopover()
  const more = usePopover()
  const toolPop = usePopover()
  const jacketPop = usePopover()

  const layout = doc?.layout
  const fixed = layout === 'fixed'
  const total = fixed ? doc?.pageCount || 1 : 0
  const phone = viewport.w < 700
  // Scroll: PDFs, comics and images as one continuous, vertically scrolling document
  const scrollMode = fixed && prefs.flow === 'scroll'
  const spread = !phone && !scrollMode && (prefs.spread === 'auto' ? viewport.w > viewport.h && viewport.w >= 1000 : !!prefs.spread)

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => { window.removeEventListener('resize', onResize); window.removeEventListener('orientationchange', onResize) }
  }, [])

  /* ---------------------------------------------------------------- */
  /* Boot                                                             */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    let alive = true
    let opened = null
    ;(async () => {
      try {
        const [b, f, saved, bs] = await Promise.all([
          db.books.get(bookId),
          db.files.get(bookId),
          getSetting('readerPrefs', null),
          db.bookSettings.get(bookId),
        ])
        if (!b || !f?.blob) throw new Error('The book file is missing from this device. Please add it again.')
        const p = { ...DEFAULT_PREFS, ...(saved || {}), reflow: { ...DEFAULT_PREFS.reflow, ...(saved?.reflow || {}) } }
        if (!saved) {
          // carry over settings from the previous Kaagaz build
          const [viewMode, flip, brightness] = await Promise.all([getSetting('viewMode', null), getSetting('flipMode', true), getSetting('brightness', 0)])
          if (viewMode === 'spread') p.spread = true
          p.effect = flip ? 'curl' : 'none'
          p.brightness = Math.min(0, Number(brightness) || 0)
        }
        const d = await openDocument(f.blob, b.format || 'pdf')
        opened = d
        if (!alive) { d.destroy?.(); return }
        setPrefsState(p)
        setDeskState(bs?.jacket || b.jacket || null)
        setTotalTime(bs?.timeSpent || 0)
        studySummary().then((sum) => setTodayBase(sum.today))
        const [auto, mode, tAuto] = await Promise.all([getSetting('focusAutoStart', false), getSetting('clockMode', 'spent'), getSetting('trackAuto', true)])
        setFocusAuto(auto)
        setClockModeState(mode)
        setTrackAuto(tAuto)
        setTracking(!!tAuto)
        const mins = bs?.focusMinutes || (await getSetting('focusMinutes', 25))
        setFocus({ minutes: mins, remaining: mins * 60, running: !!auto })
        setBook(b)
        setDoc(d)
        if (d.layout === 'fixed') {
          const start = clamp(b.lastPage || 1, 1, d.pageCount)
          setPage(start)
          d.getOutline().then((o) => alive && setToc(o))
          if (!b.totalPages || b.totalPages !== d.pageCount) db.books.update(bookId, { totalPages: d.pageCount })
          if (start > 1) toast(`Welcome back — page ${start} of ${d.pageCount}.`)
        } else {
          setToc(d.toc)
          if (b.location?.chapter || b.location?.ratio) toast('Welcome back — right where you left off.')
        }
        if (!b.thumbnail) makeThumbnail(d).then((t) => t && db.books.update(bookId, { thumbnail: t }))
      } catch (err) {
        console.error(err)
        if (alive) setError(err?.message || 'This book could not be opened.')
      }
    })()
    return () => { alive = false; opened?.destroy?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId])

  const loadMarks = useCallback(async () => {
    const [h, n, bm, assets] = await Promise.all([
      db.highlights.where('bookId').equals(bookId).toArray(),
      db.notes.where('bookId').equals(bookId).toArray(),
      db.bookmarks.where('bookId').equals(bookId).toArray(),
      db.assets.where('bookId').equals(bookId).toArray(),
    ])
    const sortKey = (x) => (x.chapter != null ? x.chapter * 1e7 + (x.start ?? Math.round((x.location?.ratio || 0) * 1e6)) : (x.page || 0) * 1e7 + Math.round((x.rects?.[0]?.top ?? x.y ?? 0) * 1e6))
    setMarks(h.sort((a, b) => sortKey(a) - sortKey(b)))
    setNotes(n.sort((a, b) => sortKey(a) - sortKey(b)))
    setBookmarks((old) => {
      old.forEach((b) => b.imageUrl && URL.revokeObjectURL(b.imageUrl))
      return bm
        .map((b) => {
          const asset = assets.find((a) => a.bookmarkId === b.id && a.kind === 'bookmark-image')
          return asset ? { ...b, imageUrl: URL.createObjectURL(asset.blob) } : b
        })
        .sort((a, b) => sortKey(a) - sortKey(b))
    })
  }, [bookId])

  useEffect(() => { loadMarks() }, [loadMarks])

  /* ---------------------------------------------------------------- */
  /* Preferences                                                      */
  /* ---------------------------------------------------------------- */

  const setPrefs = useCallback((patch) => {
    setPrefsState((p) => {
      const next = { ...p, ...patch }
      saveSetting('readerPrefs', next)
      return next
    })
  }, [])

  const setDesk = useCallback((next) => {
    setDeskState(next)
    db.bookSettings.get(bookId).then((cur) => db.bookSettings.put({ ...(cur || {}), bookId, jacket: next, updatedAt: Date.now() }))
  }, [bookId])

  async function customDesk(file) {
    if (!file) return
    const small = await compressImage(file, 1800, 0.82, 'image/jpeg')
    setDesk({ type: 'custom', value: await blobToDataUrl(small || file) })
  }

  const deskType = jacketClass(desk).replace('desk-', '')
  const deskStyle = jacketStyle(desk)
  const darkDesk = true
  const [summary, setSummary] = useState(null)
  const refreshSummary = useCallback(async () => { await flushStudy(); const sum = await studySummary(); setSummary(sum); setTodayBase(sum.today); setSession0(sessionRef.current) }, [])
  const setAutoStart = useCallback((v) => { setFocusAuto(v); saveSetting('focusAutoStart', v) }, [])
  const setClockMode = useCallback((m) => { setClockModeState(m); saveSetting('clockMode', m) }, [])
  const setTrackAutoPref = useCallback((v) => { setTrackAuto(v); saveSetting('trackAuto', v) }, [])
  const resetTimeSpent = useCallback(async () => {
    const ok = await dialog.confirm({ title: 'Reset reading time?', body: `This sets the time spent with “${book?.name || 'this book'}” back to zero. Your daily study log is kept.`, confirmLabel: 'Reset', danger: true })
    if (!ok) return
    await flushStudy()
    const cur = await db.bookSettings.get(bookId)
    await db.bookSettings.put({ ...(cur || {}), bookId, timeSpent: 0, updatedAt: Date.now() })
    await db.books.update(bookId, { timeSpent: 0 })
    setTotalTime(0)
    toast('Reading time reset.')
  }, [bookId, book, dialog, toast])

  /* ---------------------------------------------------------------- */
  /* Navigation                                                       */
  /* ---------------------------------------------------------------- */

  const leftPageOf = useCallback((p) => {
    if (!spread) return p
    if (prefs.spreadCover) return p === 1 ? 1 : p % 2 === 0 ? p : p - 1
    return p % 2 === 1 ? p : p - 1
  }, [spread, prefs.spreadCover])

  const shownPages = useMemo(() => {
    if (!fixed) return []
    const left = leftPageOf(page)
    if (!spread || (prefs.spreadCover && left === 1)) return [left]
    return [left, left + 1].filter((p) => p <= total)
  }, [fixed, page, spread, total, leftPageOf, prefs.spreadCover])

  const pageRef = useRef(page)
  pageRef.current = page
  const goPage = useCallback((target, dir, silent = false) => {
    const to = clamp(target, 1, total)
    const cur = pageRef.current
    if (to === cur) return
    if (silent) setDirection(null)
    else if (leftPageOf(to) !== leftPageOf(cur)) setDirection(dir || (to > cur ? 'next' : 'prev'))
    pageRef.current = to
    setPage(to)
    setSelTarget(null)
  }, [total, leftPageOf])

  const countAt = useCallback((p) => {
    if (!spread) return 1
    const left = leftPageOf(p)
    if (prefs.spreadCover && left === 1) return 1
    return left + 1 <= total ? 2 : 1
  }, [spread, leftPageOf, prefs.spreadCover, total])

  /** The page a turn in `dir` lands on, or null at either end. */
  const targetFor = useCallback((dir) => {
    const left = leftPageOf(pageRef.current)
    if (dir === 'next') {
      const step = !spread ? 1 : prefs.spreadCover && left === 1 ? 1 : 2
      return left + step <= total ? left + step : null
    }
    if (left <= 1) return null
    return spread ? leftPageOf(Math.max(1, left - (prefs.spreadCover && left === 2 ? 1 : 2))) : left - 1
  }, [spread, prefs.spreadCover, leftPageOf, total])

  // e-ink has no animated page turn: the page simply redraws, with the panel's refresh blink
  const [einkMode] = useEink()
  const [einkDark] = useEinkDark()
  const effect = einkMode !== 'off' ? 'none' : prefs.effect

  const turnFixed = useCallback((dir) => {
    const to = targetFor(dir)
    if (to == null) return
    const from = pageRef.current
    if (effect === 'curl' && fixedRef.current && countAt(to) === countAt(from)) fixedRef.current.turn(dir, () => goPage(to, dir, true))
    else goPage(to, dir)
  }, [targetFor, effect, countAt, goPage])

  // on e-ink every turn blinks the page; every sixth one clears the whole panel, like a real e-reader
  const turns = useRef(0)
  const turnKey = scrollMode ? null : fixed ? page : `${reflowLoc.chapter}:${reflowLoc.page}`
  useEffect(() => {
    if (einkMode === 'off' || turnKey == null) return
    turns.current += 1
    if (turns.current === 1) return
    einkRefresh(turns.current % 6 === 0 ? 'full' : 'partial')
  }, [turnKey, einkMode])

  // Scroll reading reports the page you're on as you go
  const onScrollPage = useCallback((p) => {
    turned.current = true
    pageRef.current = p
    setDirection(null)
    setPage(p)
  }, [])

  const onDragTurn = useCallback((dir) => {
    const to = targetFor(dir)
    if (to == null) return null
    const from = pageRef.current
    if (countAt(to) !== countAt(from)) { goPage(to, dir); return null }
    turned.current = true
    setSelTarget(null)
    return { apply: () => goPage(to, dir, true), revert: () => goPage(from, dir, true) }
  }, [targetFor, countAt, goPage])

  const next = useCallback(() => {
    turned.current = true
    setSelTarget(null)
    if (!fixed) return reflowRef.current?.next()
    if (scrollMode) return scrollRef.current?.scrollScreen('next')
    turnFixed('next')
  }, [fixed, scrollMode, turnFixed])

  const prev = useCallback(() => {
    setSelTarget(null)
    if (!fixed) return reflowRef.current?.prev()
    if (scrollMode) return scrollRef.current?.scrollScreen('prev')
    turnFixed('prev')
  }, [fixed, scrollMode, turnFixed])

  /* Progress */
  const chapterSizes = useMemo(() => (doc?.chapters || []).map((c) => c.size || 1), [doc])
  const totalSize = useMemo(() => chapterSizes.reduce((a, b) => a + b, 0) || 1, [chapterSizes])
  const progress = useMemo(() => {
    if (!doc) return 0
    if (fixed) return total <= 1 ? 1 : (shownPages[shownPages.length - 1] || page) / total
    const before = chapterSizes.slice(0, reflowLoc.chapter).reduce((a, b) => a + b, 0)
    const within = reflowLoc.pages > 1 ? (reflowLoc.page + 1) / reflowLoc.pages : 1
    return Math.min(1, (before + within * (chapterSizes[reflowLoc.chapter] || 0)) / totalSize)
  }, [doc, fixed, total, page, shownPages, reflowLoc, chapterSizes, totalSize])

  // Persist the reading position (debounced)
  useEffect(() => {
    if (!doc || !book) return
    const t = window.setTimeout(() => {
      const patch = fixed
        ? { lastPage: page, progress, updatedAt: Date.now() }
        : { location: { chapter: reflowLoc.chapter, ratio: reflowLoc.ratio }, lastPage: reflowLoc.chapter + 1, progress, updatedAt: Date.now() }
      db.books.update(bookId, patch)
    }, 400)
    return () => window.clearTimeout(t)
  }, [doc, book, fixed, page, reflowLoc, progress, bookId])

  // Gentle nudge at the end of the book
  useEffect(() => {
    if (!doc || !book || book.finishedAt || endToastShown.current || !turned.current) return
    const atEnd = fixed ? shownPages.includes(total) : reflowLoc.chapter === doc.chapters.length - 1 && reflowLoc.page >= reflowLoc.pages - 1
    if (atEnd) {
      endToastShown.current = true
      toast('You reached the last page.', { action: { label: 'Mark finished', onClick: () => toggleFinished(true) } })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, book, fixed, shownPages, total, reflowLoc])

  async function toggleFinished(force) {
    const now = Date.now()
    const finishedAt = force === true || !book.finishedAt ? now : null
    await db.books.update(bookId, { finishedAt, updatedAt: now })
    setBook((b) => ({ ...b, finishedAt }))
    toast(finishedAt ? 'Marked as finished. Lovely.' : 'Back on your reading list.')
  }

  /* ---------------------------------------------------------------- */
  /* Reading time                                                     */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    const bump = () => { lastActive.current = Date.now() }
    window.addEventListener('pointermove', bump)
    window.addEventListener('keydown', bump)
    window.addEventListener('wheel', bump, { passive: true })
    const id = window.setInterval(() => {
      if (!trackingRef.current || document.hidden || Date.now() - lastActive.current > 120000) return
      setSession((s) => s + 1)
      setTotalTime((t) => t + 1)
      recordStudy(bookId, 1)
    }, 1000)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('pointermove', bump)
      window.removeEventListener('keydown', bump)
      window.removeEventListener('wheel', bump)
      flushStudy()
    }
  }, [bookId])

  useEffect(() => {
    saveSetting('focusMinutes', focus.minutes)
    db.bookSettings.get(bookId).then((cur) => db.bookSettings.put({ ...(cur || {}), bookId, focusMinutes: focus.minutes, updatedAt: Date.now() }))
  }, [bookId, focus.minutes])

  useEffect(() => {
    if (!focus.running) return
    const id = window.setInterval(() => {
      setFocus((f) => {
        if (f.remaining <= 1) {
          chime()
          toast('Timer complete — time to stretch.')
          return { ...f, remaining: 0, running: false }
        }
        return { ...f, remaining: f.remaining - 1 }
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [focus.running, toast])

  /* ---------------------------------------------------------------- */
  /* Chrome auto-hide + focus mode                                    */
  /* ---------------------------------------------------------------- */

  const anyOverlay = !!(panel || selTarget || pinEdit || bmTarget || display.open || timerPop.open || more.open || toolPop.open || jacketPop.open || paletteOpen || helpOpen || scrub)
  useEffect(() => {
    if (!(prefs.autoHide || focusMode)) { setChromeHidden(false); return }
    let t
    const wake = () => {
      setChromeHidden(false)
      window.clearTimeout(t)
      t = window.setTimeout(() => { if (!anyOverlay) setChromeHidden(true) }, 2400)
    }
    wake()
    window.addEventListener('pointermove', wake)
    window.addEventListener('keydown', wake)
    return () => { window.clearTimeout(t); window.removeEventListener('pointermove', wake); window.removeEventListener('keydown', wake) }
  }, [prefs.autoHide, focusMode, anyOverlay])

  async function toggleFocus() {
    const on = !focusMode
    setFocusMode(on)
    try { await setFullscreen(on) } catch { /* fullscreen not allowed here */ }
  }
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setFocusMode(false) }
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  /* ---------------------------------------------------------------- */
  /* Swipe / trackpad page turns                                      */
  /* ---------------------------------------------------------------- */

  const bodyRef = useRef(null)
  useEffect(() => {
    const el = bodyRef.current
    if (!el || !doc) return
    let acc = 0
    let lock = 0
    let accT = 0
    function onWheel(e) {
      if (e.ctrlKey) return
      if (scrollMode) return
      if (fixed && zoom.mode !== 'page') return
      const now = Date.now()
      if (now - lock < 450) return
      if (now - accT > 300) acc = 0
      accT = now
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2) {
        acc += e.deltaX
        if (Math.abs(acc) > 70) { lock = now; acc = 0; e.deltaX > 0 ? next() : prev() }
      } else if (!fixed && Math.abs(e.deltaY) > 4 && !e.target.closest('.side-panel')) {
        acc += e.deltaY
        if (Math.abs(acc) > 90) { lock = now; acc = 0; e.deltaY > 0 ? next() : prev() }
      } else if (fixed && zoom.mode === 'page' && Math.abs(e.deltaY) > 4) {
        acc += e.deltaY
        if (Math.abs(acc) > 140) { lock = now; acc = 0; e.deltaY > 0 ? next() : prev() }
      }
    }
    el.addEventListener('wheel', onWheel, { passive: true })
    return () => { el.removeEventListener('wheel', onWheel) }
  }, [doc, fixed, scrollMode, zoom.mode, next, prev])

  /* ---------------------------------------------------------------- */
  /* Annotations + undo                                               */
  /* ---------------------------------------------------------------- */

  function remember(action) {
    setUndoStack((s) => [...s.slice(-49), action])
    setRedoStack([])
  }

  async function apply(action, inverse) {
    const table = TABLES[action.table]
    const kind = inverse ? { add: 'delete', delete: 'add', update: 'update' }[action.type] : action.type
    if (kind === 'add') await table.put(action.record)
    if (kind === 'delete') await table.delete(action.record.id)
    if (kind === 'update') await table.update(action.record.id, inverse ? action.before : action.after)
    for (const extra of action.extras || []) await apply(extra, inverse)
  }

  async function undo() {
    const action = undoStack[undoStack.length - 1]
    if (!action) return toast('Nothing to undo.')
    await apply(action, true)
    setUndoStack((s) => s.slice(0, -1))
    setRedoStack((s) => [...s, action])
    setSelTarget(null)
    loadMarks()
    toast(`Undid ${action.label}.`)
  }

  async function redo() {
    const action = redoStack[redoStack.length - 1]
    if (!action) return toast('Nothing to redo.')
    await apply(action, false)
    setRedoStack((s) => s.slice(0, -1))
    setUndoStack((s) => [...s, action])
    loadMarks()
    toast(`Redid ${action.label}.`)
  }

  const locationPayload = useCallback(() => {
    if (fixed) return { page }
    return { page: reflowLoc.chapter + 1, chapter: reflowLoc.chapter, location: { chapter: reflowLoc.chapter, ratio: reflowLoc.ratio } }
  }, [fixed, page, reflowLoc])

  async function createMark({ kind, color, style }) {
    const t = selTarget
    if (!t || t.mark) return null
    const now = Date.now()
    const base = { bookId, kind, color: color || markColor, style: kind === 'underline' ? style || 'solid' : 'soft', text: t.text || '', createdAt: now, updatedAt: now }
    const record = fixed
      ? { ...base, page: t.page, rects: t.rects, normalized: true, area: !!t.area }
      : { ...base, page: t.chapter + 1, chapter: t.chapter, start: t.start, end: t.end, rects: [] }
    const id = await db.highlights.add(record)
    const saved = { ...record, id }
    remember({ table: 'highlights', type: 'add', record: saved, label: kind === 'underline' ? 'underline' : 'highlight' })
    if (color) setMarkColor(color)
    window.getSelection()?.removeAllRanges()
    await loadMarks()
    return saved
  }

  async function onSelCreate(opts) {
    const saved = await createMark(opts)
    if (saved) setSelTarget(null)
  }

  async function onSelUpdate(patch) {
    const m = selTarget?.mark
    if (!m) return
    const before = Object.fromEntries(Object.keys({ ...patch, updatedAt: 1 }).map((k) => [k, m[k]]))
    const after = { ...patch, updatedAt: Date.now() }
    await db.highlights.update(m.id, after)
    remember({ table: 'highlights', type: 'update', record: m, before, after, label: 'mark change' })
    if (patch.color) setMarkColor(patch.color)
    setSelTarget((t) => ({ ...t, mark: { ...m, ...after } }))
    loadMarks()
  }

  async function deleteMark(m) {
    const linked = notes.filter((n) => n.highlightId === m.id)
    await db.highlights.delete(m.id)
    await Promise.all(linked.map((n) => db.notes.delete(n.id)))
    remember({ table: 'highlights', type: 'delete', record: m, label: 'removal', extras: linked.map((n) => ({ table: 'notes', type: 'delete', record: n })) })
    setSelTarget(null)
    loadMarks()
    toast('Highlight removed.', { action: { label: 'Undo', onClick: undoLatest } })
  }

  const undoRef = useRef(undo)
  undoRef.current = undo
  function undoLatest() { undoRef.current() }

  async function onSelSaveNote(text) {
    let m = selTarget?.mark
    if (!m) m = await createMark({ kind: 'highlight', color: markColor })
    if (!m) return
    const existing = notes.find((n) => n.highlightId === m.id)
    const now = Date.now()
    if (existing && !text) {
      await db.notes.delete(existing.id)
      remember({ table: 'notes', type: 'delete', record: existing, label: 'note removal' })
    } else if (existing) {
      await db.notes.update(existing.id, { content: text, updatedAt: now })
      remember({ table: 'notes', type: 'update', record: existing, before: { content: existing.content }, after: { content: text }, label: 'note edit' })
    } else if (text) {
      const rec = { bookId, kind: 'highlight', highlightId: m.id, page: m.page, chapter: m.chapter, content: text, createdAt: now, updatedAt: now }
      const id = await db.notes.add(rec)
      remember({ table: 'notes', type: 'add', record: { ...rec, id }, label: 'note' })
    }
    setSelTarget(null)
    loadMarks()
    toast(text ? 'Note saved in the margin.' : 'Note removed.')
  }

  async function addPageNote(text) {
    const now = Date.now()
    const rec = { bookId, kind: 'page', ...locationPayload(), content: text, createdAt: now, updatedAt: now }
    const id = await db.notes.add(rec)
    remember({ table: 'notes', type: 'add', record: { ...rec, id }, label: 'note' })
    loadMarks()
  }

  async function savePin(text) {
    const p = pinEdit
    if (!p) return
    const now = Date.now()
    if (p.note) {
      if (!text) { await deleteNote(p.note); setPinEdit(null); return }
      await db.notes.update(p.note.id, { content: text, updatedAt: now })
      remember({ table: 'notes', type: 'update', record: p.note, before: { content: p.note.content }, after: { content: text }, label: 'note edit' })
    } else if (text) {
      const rec = { bookId, kind: 'inpage', page: p.page, x: p.x, y: p.y, color: 'amber', content: text, createdAt: now, updatedAt: now }
      const id = await db.notes.add(rec)
      remember({ table: 'notes', type: 'add', record: { ...rec, id }, label: 'pinned note' })
      toast('Note pinned to the page.')
    }
    setPinEdit(null)
    setTool('select')
    loadMarks()
  }

  async function deleteNote(n) {
    await db.notes.delete(n.id)
    remember({ table: 'notes', type: 'delete', record: n, label: 'note removal' })
    loadMarks()
    toast('Note removed.', { action: { label: 'Undo', onClick: undoLatest } })
  }

  /* Bookmarks */
  const currentBookmark = useMemo(() => {
    if (!doc) return null
    if (fixed) return bookmarks.find((b) => shownPages.includes(b.page)) || null
    const lo = reflowLoc.pages > 0 ? reflowLoc.page / reflowLoc.pages : 0
    const hi = reflowLoc.pages > 0 ? (reflowLoc.page + 1) / reflowLoc.pages : 1
    return bookmarks.find((b) => b.location?.chapter === reflowLoc.chapter && b.location.ratio >= lo - 1e-6 && b.location.ratio < hi - 1e-6) || null
  }, [doc, fixed, bookmarks, shownPages, reflowLoc])

  const pageBookmarks = useMemo(() => {
    if (!doc) return []
    if (fixed) return bookmarks.filter((b) => shownPages.includes(b.page))
    const lo = reflowLoc.pages > 0 ? reflowLoc.page / reflowLoc.pages : 0
    const hi = reflowLoc.pages > 0 ? (reflowLoc.page + 1) / reflowLoc.pages : 1
    return bookmarks.filter((b) => b.location?.chapter === reflowLoc.chapter && b.location.ratio >= lo - 1e-6 && b.location.ratio < hi - 1e-6)
  }, [doc, fixed, bookmarks, shownPages, reflowLoc])

  async function addBookmark({ presetId, title, note = '', image, ink } = {}) {
    const id0 = presetId || (await getSetting('lastBookmarkPreset', 'rose-petal'))
    const preset = bookmarkPresets.find((p) => p.id === id0) || bookmarkPresets[0]
    const now = Date.now()
    const loc = locationPayload()
    const fallback = fixed ? `Page ${shownPages[shownPages.length - 1] || page}` : `${doc.chapters[reflowLoc.chapter]?.title || 'Section'} · ${Math.round(progress * 100)}%`
    // in a spread the keepsake goes on the right-hand page
    if (fixed && shownPages.length > 1) loc.page = shownPages[1]
    const rec = { bookId, ...loc, type: ink?.length ? 'drawn' : image ? 'custom-image' : preset.category, title: title?.trim() || fallback, note, flowerPreset: preset.id, category: image ? 'Custom images' : preset.category, ...(ink?.length ? { ink } : {}), createdAt: now, updatedAt: now, isLastActive: true }
    const id = await db.bookmarks.add(rec)
    if (image) {
      const blob = await compressImage(image, 360, 0.9, 'image/png')
      if (blob) await db.assets.add({ bookId, bookmarkId: id, kind: 'bookmark-image', blob, createdAt: now })
    } else saveSetting('lastBookmarkPreset', preset.id)
    await db.books.update(bookId, { lastBookmarkId: id, updatedAt: now })
    remember({ table: 'bookmarks', type: 'add', record: { ...rec, id }, label: 'bookmark' })
    await loadMarks()
    toast(ink?.length ? 'Your drawing is pressed between the pages.' : image ? 'Bookmarked with your own keepsake.' : `Pressed a ${preset.name.toLowerCase()} between the pages.`)
  }

  async function toggleBookmark() {
    if (currentBookmark) {
      const b = currentBookmark
      const assets = await db.assets.where('bookmarkId').equals(b.id).toArray()
      await db.bookmarks.delete(b.id)
      await Promise.all(assets.map((a) => db.assets.delete(a.id)))
      remember({ table: 'bookmarks', type: 'delete', record: stripUrl(b), label: 'bookmark removal' })
      loadMarks()
      toast('Bookmark removed.', { action: { label: 'Undo', onClick: undoLatest } })
      return
    }
    await addBookmark()
  }

  async function updateBookmark(b, patch, image) {
    const now = Date.now()
    if (image) {
      const blob = await compressImage(image)
      if (blob) {
        await db.assets.where('bookmarkId').equals(b.id).delete()
        await db.assets.add({ bookId, bookmarkId: b.id, kind: 'bookmark-image', blob, createdAt: now })
      }
    } else if (patch.flowerPreset) {
      await db.assets.where('bookmarkId').equals(b.id).delete()
      saveSetting('lastBookmarkPreset', patch.flowerPreset)
    }
    if (Object.keys(patch).length) await db.bookmarks.update(b.id, { ...patch, updatedAt: now })
    loadMarks()
  }

  async function deleteBookmark(b) {
    await db.bookmarks.delete(b.id)
    await db.assets.where('bookmarkId').equals(b.id).delete()
    remember({ table: 'bookmarks', type: 'delete', record: stripUrl(b), label: 'bookmark removal' })
    loadMarks()
    toast('Bookmark removed.', { action: { label: 'Undo', onClick: undoLatest } })
  }

  /* Jumps */
  function jumpTo(item) {
    setSelTarget(null)
    if (fixed) return goPage(item.page)
    if (item.start != null) return reflowRef.current?.goTo(item.chapter, { offset: item.start, length: item.end - item.start, flash: true })
    const loc = item.location || { chapter: Math.max(0, (item.page || 1) - 1), ratio: 0 }
    reflowRef.current?.goTo(loc.chapter, { ratio: loc.ratio })
  }

  function onSearchResult(r) {
    if (fixed) goPage(r.unit + 1)
    else reflowRef.current?.goTo(r.unit, { offset: r.offset, length: r.length, flash: true })
  }

  const locationLabel = useCallback((item) => {
    if (fixed || item.chapter == null && !item.location) return `Page ${item.page}`
    const ch = item.chapter ?? item.location?.chapter ?? (item.page || 1) - 1
    return doc?.chapters?.[ch]?.title || `Section ${ch + 1}`
  }, [fixed, doc])

  /* Export + capture */
  async function exportMarkdown() {
    const lines = [`# ${book.name}`, book.author ? `_${book.author}_` : '', '', `Exported from Kaagaz on ${new Date().toLocaleDateString()}.`, '']
    for (const m of marks) {
      lines.push(`> ${m.area ? '(marked area)' : m.text.replace(/\n/g, ' ')}`)
      const n = notes.find((x) => x.highlightId === m.id)
      if (n) lines.push('', n.content)
      lines.push('', `— ${locationLabel(m)}`, '')
    }
    const loose = notes.filter((n) => !n.highlightId)
    if (loose.length) {
      lines.push('## Notes', '')
      for (const n of loose) lines.push(`- ${n.content.replace(/\n/g, ' ')} _(${locationLabel(n)})_`)
    }
    if (bookmarks.length) {
      lines.push('', '## Bookmarks', '')
      for (const b of bookmarks) lines.push(`- ${b.title} _(${locationLabel(b)})_`)
    }
    if (await saveFile(new Blob([lines.join('\n')], { type: 'text/markdown' }), `${book.name} — notes.md`)) toast('Annotations exported as Markdown.')
  }

  async function capture() {
    const nodes = Array.from(document.querySelectorAll('.fixed-stage .kz-page'))
    if (!nodes.length) return
    const parts = nodes.map((node) => ({ node, src: node.querySelector('canvas, img'), box: node.getBoundingClientRect() })).filter((p) => p.src)
    const scale = Math.min(3, window.devicePixelRatio || 1) * 1.5
    const W = Math.round(parts.reduce((s, p) => s + p.box.width, 0) * scale)
    const H = Math.round(Math.max(...parts.map((p) => p.box.height)) * scale)
    const out = document.createElement('canvas')
    out.width = W
    out.height = H
    const ctx = out.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, W, H)
    let x = 0
    for (const p of parts) {
      const w = p.box.width * scale
      const h = p.box.height * scale
      ctx.drawImage(p.src, x, 0, w, h)
      const pageNo = Number(p.node.dataset.page)
      for (const m of marks.filter((mm) => mm.page === pageNo)) {
        for (const r of normRects(m)) {
          if (m.kind === 'underline') {
            ctx.strokeStyle = colorCss(m.color)
            ctx.lineWidth = 2.5 * scale
            const style = normalizeStyle(m.style)
            ctx.setLineDash(style === 'dashed' ? [8 * scale, 5 * scale] : style === 'dotted' ? [2 * scale, 4 * scale] : [])
            const y = (r.top + r.height) * h - 1.5 * scale
            ctx.beginPath()
            if (style === 'wavy') {
              for (let xx = 0; xx <= r.width * w; xx += 2) ctx.lineTo(x + r.left * w + xx, y + Math.sin(xx / (3 * scale)) * 1.6 * scale)
            } else {
              ctx.moveTo(x + r.left * w, y)
              ctx.lineTo(x + (r.left + r.width) * w, y)
            }
            ctx.stroke()
          } else {
            ctx.globalCompositeOperation = 'multiply'
            ctx.fillStyle = colorCss(m.color)
            ctx.fillRect(x + r.left * w, r.top * h, r.width * w, r.height * h)
            ctx.globalCompositeOperation = 'source-over'
          }
        }
      }
      x += w
    }
    out.toBlob(async (blob) => { if (blob && (await saveFile(blob, `${book.name} — page ${shownPages.join('-')}.png`))) toast('Saved the page as an image.') }, 'image/png')
  }

  /* Zoom */
  const zoomBy = useCallback((factor) => {
    setZoom((z) => ({ mode: 'custom', value: clamp(Math.round((z.mode === 'custom' ? z.value : 1) * factor * 100) / 100, 0.5, 3) }))
  }, [])
  const zoomGesture = useCallback((delta) => zoomBy(delta > 0 ? 1.06 : 1 / 1.06), [zoomBy])

  /* Selection plumbing */
  const onTextSelect = useCallback((info) => { setPinEdit(null); setSelTarget({ ...info, anchor: info.anchor }) }, [])
  const onMarkClick = useCallback((mark, anchor) => { setPinEdit(null); setSelTarget({ mark, anchor, text: mark.text }) }, [])
  const onAreaMark = useCallback((pageNo, rect, e) => {
    setSelTarget({ page: pageNo, rects: [rect], text: '', area: true, anchor: { left: e.clientX, right: e.clientX, top: e.clientY - 4, bottom: e.clientY + 4, width: 0, height: 8 } })
  }, [])
  const onPinPlace = useCallback((pageNo, x, y, anchor) => { setSelTarget(null); setPinEdit({ page: pageNo, x, y, anchor }) }, [])
  const onPinClick = useCallback((note, el) => { setSelTarget(null); setPinEdit({ note, page: note.page, anchor: el }) }, [])

  /* ---------------------------------------------------------------- */
  /* Commands + shortcuts                                             */
  /* ---------------------------------------------------------------- */

  const togglePanel = (name) => { setSelTarget(null); setPanel((p) => (p === name ? null : name)) }
  const openSearch = (seed = '') => { setSearchSeed(seed); setPanel('search') }

  useHotkeys({
    arrowright: next, arrowleft: prev, pagedown: next, pageup: prev, ' ': next,
    home: () => (fixed ? goPage(1) : reflowRef.current?.goTo(0, { ratio: 0 })),
    end: () => (fixed ? goPage(total) : reflowRef.current?.goTo(doc.chapters.length - 1, { end: true })),
    ']': () => !fixed && reflowRef.current?.nextChapter(),
    '[': () => !fixed && reflowRef.current?.prevChapter(),
    t: () => togglePanel('contents'),
    'mod+f': { handler: () => openSearch(window.getSelection()?.toString().trim().slice(0, 80) || ''), allowInInputs: true },
    m: () => togglePanel('marks'),
    b: toggleBookmark,
    h: () => { if (selTarget && !selTarget.mark) onSelCreate({ kind: 'highlight', color: markColor }) },
    u: () => { if (selTarget && !selTarget.mark) onSelCreate({ kind: 'underline', style: 'solid', color: 'tangerine' }) },
    n: () => { if (fixed) { setTool((t) => (t === 'pin' ? 'select' : 'pin')) } else { setMarksTab('notes'); setPanel('marks') } },
    a: () => fixed && setTool((t) => (t === 'area' ? 'select' : 'area')),
    d: () => setPrefs({ spread: !spread }),
    v: () => fixed && setPrefs({ flow: scrollMode ? 'pages' : 'scroll' }),
    f: toggleFocus,
    '=': () => fixed && zoomBy(1.15), '+': () => fixed && zoomBy(1.15), '-': () => fixed && zoomBy(1 / 1.15), '0': () => setZoom({ mode: 'page', value: 1 }),
    'mod+z': () => (inkMode || inkBar ? inkUndo() : undo()), 'shift+mod+z': () => (inkMode || inkBar ? inkRedo() : redo()), 'mod+y': redo,
    p: toggleInk,
    'mod+k': { handler: () => setPaletteOpen((v) => !v), allowInInputs: true },
    '?': () => setHelpOpen(true),
    escape: () => {
      if (inkMode || inkBar) { setInkMode(false); setInkBar(false); return }
      if (selTarget || pinEdit || bmTarget) { setSelTarget(null); setPinEdit(null); setBmTarget(null); return }
      if (tool !== 'select') { setTool('select'); return }
      if (panel) { setPanel(null); return }
      if (focusMode) { toggleFocus(); return }
      return false
    },
  }, [next, prev, fixed, scrollMode, total, doc, selTarget, pinEdit, panel, tool, focusMode, prefs, markColor, undoStack, redoStack, currentBookmark, page, reflowLoc, inkMode, inkBar, inkUndo, inkRedo, toggleInk])

  const commands = useMemo(() => {
    if (!doc) return []
    const list = [
      { id: 'contents', label: 'Table of contents', group: 'Navigate', icon: ListTree, hint: 'T', run: () => setPanel('contents') },
      { id: 'search', label: 'Search in book', group: 'Navigate', icon: Search, hint: `${MOD} F`, run: () => openSearch() },
      { id: 'first', label: 'Go to beginning', group: 'Navigate', icon: ChevronLeft, run: () => (fixed ? goPage(1) : reflowRef.current?.goTo(0, { ratio: 0 })) },
      { id: 'marks', label: 'Highlights & notes', group: 'Annotate', icon: Highlighter, hint: 'M', run: () => { setMarksTab('highlights'); setPanel('marks') } },
      { id: 'bm', label: currentBookmark ? 'Remove bookmark' : 'Bookmark this page', group: 'Annotate', icon: Bookmark, hint: 'B', run: toggleBookmark },
      { id: 'export', label: 'Export annotations as Markdown', group: 'Annotate', icon: Download, run: exportMarkdown },
      { id: 'undo', label: 'Undo', group: 'Annotate', icon: Undo2, hint: `${MOD} Z`, run: undo },
      { id: 'redo', label: 'Redo', group: 'Annotate', icon: Redo2, hint: `⇧ ${MOD} Z`, run: redo },
      { id: 'spread', label: spread ? 'One-page view' : 'Two-page view', group: 'View', icon: spread ? Square : Columns2, hint: 'D', run: () => setPrefs({ spread: !spread, flow: 'pages' }) },
      ...(fixed ? [{ id: 'flow', label: scrollMode ? 'Turn pages instead of scrolling' : 'Scroll continuously', group: 'View', icon: scrollMode ? BookOpenText : ScrollText, hint: 'V', run: () => setPrefs({ flow: scrollMode ? 'pages' : 'scroll' }) }] : []),
      { id: 'ink', label: inkMode ? 'Put the pen down' : 'Write on the page (pen)', group: 'Annotate', icon: PenLine, hint: 'P', run: toggleInk },
      { id: 'jacket', label: 'Book jacket', group: 'View', icon: Shirt, run: () => jacketPop.openAt(document.querySelector('[data-jacket-btn]')) },
      ...einkCommands(),
      { id: 'focus', label: focusMode ? 'Leave focus mode' : 'Focus mode', group: 'View', icon: focusMode ? Minimize2 : Maximize2, hint: 'F', run: toggleFocus },
      { id: 'finish', label: book?.finishedAt ? 'Mark as unread' : 'Mark as finished', group: 'Book', icon: CheckCircle2, run: () => toggleFinished() },
      { id: 'home', label: 'Back to the desk', group: 'Book', icon: ArrowLeft, run: onHome },
      { id: 'keys', label: 'Keyboard shortcuts', group: 'Help', icon: Keyboard, hint: '?', run: () => setHelpOpen(true) },
    ]
    if (fixed) {
      list.splice(3, 0,
        { id: 'pin', label: 'Pin a note on the page', group: 'Annotate', icon: StickyNote, hint: 'N', run: () => setTool('pin') },
        { id: 'area', label: 'Mark an area', group: 'Annotate', icon: SquareDashed, hint: 'A', run: () => setTool('area') },
      )
      list.push(
        { id: 'zin', label: 'Zoom in', group: 'View', icon: ZoomIn, hint: '+', run: () => zoomBy(1.15) },
        { id: 'zout', label: 'Zoom out', group: 'View', icon: ZoomOut, hint: '−', run: () => zoomBy(1 / 1.15) },
        { id: 'fit', label: 'Fit page', group: 'View', icon: Maximize2, hint: '0', run: () => setZoom({ mode: 'page', value: 1 }) },
        { id: 'capture', label: 'Save page as image', group: 'Book', icon: Camera, run: capture },
      )
    }
    const flat = []
    const visit = (items) => items.forEach((t) => { flat.push(t); visit(t.children || []) })
    visit(toc)
    flat.slice(0, 60).forEach((t, i) => list.push({
      id: `toc-${i}`, label: t.title, group: 'Chapters', icon: ListTree,
      run: () => (fixed ? t.page && goPage(t.page) : reflowRef.current?.goTo(t.chapter, { anchor: t.anchor })),
    }))
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, fixed, toc, spread, scrollMode, focusMode, book, currentBookmark, inkMode, einkMode, einkDark])

  /* ---------------------------------------------------------------- */
  /* Render                                                           */
  /* ---------------------------------------------------------------- */

  if (error) {
    return (
      <div className={`reader desk-${deskType} view-enter`} style={deskStyle}>
        <div className="reader-error index-card">
          <span className="hand">oh no —</span>
          <h2>We couldn't open this book</h2>
          <p>{error}</p>
          <button className="btn primary" onClick={onHome}><span><ArrowLeft size={16} /> Back to the desk</span></button>
        </div>
      </div>
    )
  }

  const locationText = !doc ? 'Opening…' : fixed
    ? `Page ${shownPages.join('–')} of ${total}`
    : `${doc.chapters[reflowLoc.chapter]?.title || ''}`
  const pagesLeftText = !doc || fixed ? '' : reflowLoc.pages > 1 ? `${Math.max(0, reflowLoc.pages - reflowLoc.page - 1)} pages left in chapter` : ''
  const existingNote = selTarget?.mark ? (notes.find((n) => n.highlightId === selTarget.mark.id)?.content || '') : ''
  const pins = notes.filter((n) => n.kind === 'inpage')

  const scrubValue = scrub ?? (fixed ? page : Math.round(progress * 1000))
  const scrubLabel = fixed ? `Page ${scrubValue}` : (() => {
    const target = (scrubValue / 1000) * totalSize
    let acc = 0
    for (let i = 0; i < chapterSizes.length; i++) { if (acc + chapterSizes[i] >= target) return doc?.chapters[i]?.title; acc += chapterSizes[i] }
    return ''
  })()

  function commitScrub(v) {
    setScrub(null)
    if (fixed) return goPage(Number(v))
    const target = (Number(v) / 1000) * totalSize
    let acc = 0
    for (let i = 0; i < chapterSizes.length; i++) {
      if (acc + chapterSizes[i] >= target || i === chapterSizes.length - 1) {
        reflowRef.current?.goTo(i, { ratio: clamp((target - acc) / chapterSizes[i], 0, 0.999) })
        return
      }
      acc += chapterSizes[i]
    }
  }

  const pct = Math.round(progress * 100)
  const presetOf = (b) => bookmarkPresets.find((p) => p.id === b.flowerPreset)
  const timerMode = clockMode === 'timer'
  const timerStarted = focus.running || focus.remaining < focus.minutes * 60
  const ringP = timerMode ? (timerStarted ? 1 - focus.remaining / (focus.minutes * 60) : 0) : (totalTime % 3600) / 3600
  const clockLive = timerMode ? focus.running : tracking
  const tickPos = (b) => {
    if (fixed) return total > 1 ? (b.page - 1) / (total - 1) : 0
    if (!totalSize) return 0
    let acc = 0
    for (let i = 0; i < (b.location?.chapter ?? 0); i++) acc += chapterSizes[i] || 0
    return clamp((acc + (b.location?.ratio || 0) * (chapterSizes[b.location?.chapter] || 0)) / totalSize, 0, 1)
  }
  const atEnd = fixed ? shownPages[shownPages.length - 1] >= total : progress >= 0.995

  async function saveFromPicker(target, { presetId, title, note, image, custom, ink }) {
    if (target.bookmark) {
      const b = target.bookmark
      const patch = { title: title.trim() || b.title, note }
      if (!custom && presetId !== b.flowerPreset) Object.assign(patch, { flowerPreset: presetId, type: bookmarkPresets.find((p) => p.id === presetId)?.category, category: bookmarkPresets.find((p) => p.id === presetId)?.category })
      if (!custom && b.category === 'Custom images') Object.assign(patch, { flowerPreset: presetId, category: bookmarkPresets.find((p) => p.id === presetId)?.category, type: bookmarkPresets.find((p) => p.id === presetId)?.category })
      if (custom && image) Object.assign(patch, { category: 'Custom images', type: ink?.length ? 'drawn' : 'custom-image', ink: ink?.length ? ink : null })
      if (!custom) patch.ink = null
      await updateBookmark(b, patch, custom ? image : null)
      toast('Keepsake updated.')
    } else {
      await addBookmark({ presetId, title, note, image: custom ? image : null, ink })
    }
    setBmTarget(null)
  }

  const keepsakeCorners = !fixed && pageBookmarks.length > 0 && (
    <div className={`keepsake-corners ${spread ? 'right' : 'right'}`}>
      {pageBookmarks.slice(0, 3).map((b, i) => (
        <button key={b.id} className="keepsake-corner" style={{ '--i': i }} aria-label={`Bookmark: ${b.title}`} data-tip={b.title}
          onClick={(e) => { e.stopPropagation(); setBmTarget({ bookmark: b, anchor: e.currentTarget }) }}>
          <Keepsake preset={presetOf(b)} imageUrl={b.imageUrl} size={58} />
        </button>
      ))}
    </div>
  )

  return (
    <div
      className={`reader on-dark ${phone ? 'is-phone' : ''} ${inkMode ? 'inking' : ''} ${chromeHidden ? 'chrome-hidden' : ''} ${focusMode ? 'focus' : ''} view-enter`}
    >
      <DeskBackdrop desk={desk} fixed={false} />
      {/* ---------- Header: the book's name tag and the study timer ---------- */}
      <header className="reader-bar">
        <div className="rd-cloud">
          <button className="rd-home" data-tip="Back to the desk" aria-label="Back to the desk" onClick={onHome}>
            <img src="/kaagaz-mark.svg" alt="" />
          </button>
          <div className="rd-title">
            <span className="rd-brand">Kaagaz</span>
            <strong title={book?.name}>{book?.name || 'Opening…'}</strong>
            <span className="rd-meta">{doc && <span className="format-chip">{formatLabel(doc.format)}</span>}<span>{locationText}</span></span>
          </div>
          {doc && <span className="rd-pct">{pct}%</span>}
        </div>

        <button className={`rd-timer ${clockLive ? 'running' : ''} ${timerMode ? 'mode-timer' : 'mode-spent'} ${timerPop.open ? 'open' : ''}`} aria-label={timerMode ? 'Timer' : 'Time spent reading'} onClick={(e) => { refreshSummary(); timerPop.toggle(e) }}>
          <span className="rd-ring" style={{ '--p': ringP }}>
            <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" /><circle className="fill" cx="20" cy="20" r="17" pathLength="100" /></svg>
            {timerMode ? <Hourglass size={16} /> : <Clock3 size={16} />}
          </span>
          <span className="rd-timer-text">
            <strong>{timerMode ? fmtTime(focus.remaining) : fmtTime(totalTime)}</strong>
            <small>{timerMode ? (focus.running ? 'timer' : timerStarted ? 'timer paused' : 'timer ready') : (tracking ? 'time spent' : 'paused')}</small>
          </span>
          {!phone && (timerMode
            ? <span className="rd-timer-total"><small>time spent</small><strong>{fmtDuration(totalTime, { short: true })}</strong></span>
            : <span className="rd-timer-total"><small>today</small><strong>{fmtDuration(studiedToday, { short: true })}</strong></span>)}
        </button>
      </header>

      {/* ---------- Tool rail (left on desktop & iPad, bottom bar on phone) ---------- */}
      <nav className="rd-rail" aria-label="Reading tools">
        <button className={`icon-btn ${panel === 'contents' ? 'active' : ''}`} data-tip="Contents  T" data-tip-side="right" aria-label="Contents" onClick={() => togglePanel('contents')}><ListTree /></button>
        <button className={`icon-btn ${panel === 'search' ? 'active' : ''} hide-phone`} data-tip={`Search  ${MOD}F`} data-tip-side="right" aria-label="Search" onClick={() => (panel === 'search' ? setPanel(null) : openSearch())}><Search /></button>
        <span className="rail-sep hide-phone" />
        {fixed && (
          <div className="tool-switch" role="radiogroup" aria-label="Pointer tool">
            <button role="radio" aria-checked={tool === 'select'} className={`icon-btn ${tool === 'select' ? 'active' : ''} hide-phone`} data-tip="Select text" data-tip-side="right" aria-label="Select text" onClick={() => setTool('select')}><MousePointer2 /></button>
            <button role="radio" aria-checked={tool === 'area'} className={`icon-btn ${tool === 'area' ? 'active' : ''} hide-phone`} data-tip="Mark an area  A" data-tip-side="right" aria-label="Mark an area" onClick={() => setTool(tool === 'area' ? 'select' : 'area')}><SquareDashed /></button>
            <button role="radio" aria-checked={tool === 'pin'} className={`icon-btn ${tool === 'pin' ? 'active' : ''}`} data-tip="Pin a note  N" data-tip-side="right" aria-label="Pin a note" onClick={() => setTool(tool === 'pin' ? 'select' : 'pin')}><StickyNote /></button>
          </div>
        )}
        <button
          className={`icon-btn bm-btn ${currentBookmark ? 'accent-active' : ''} ${bmTarget && !bmTarget.bookmark ? 'active' : ''}`}
          data-tip={currentBookmark ? 'Edit keepsake  B' : 'Press a keepsake  B'} data-tip-side="right"
          aria-label="Bookmark this page" aria-pressed={!!currentBookmark}
          onClick={(e) => { const el = e.currentTarget; setBmTarget((t) => (t ? null : { bookmark: currentBookmark || null, anchor: el })) }}
        >
          {currentBookmark ? <Keepsake preset={presetOf(currentBookmark)} imageUrl={currentBookmark.imageUrl} size={22} /> : <Bookmark />}
        </button>
        <button className={`icon-btn ${panel === 'marks' ? 'active' : ''}`} data-tip="Marginalia  M" data-tip-side="right" aria-label="Highlights and notes" onClick={() => togglePanel('marks')}>
          <Highlighter />{marks.length + notes.length > 0 && <span className="badge">{marks.length + notes.filter((n) => !n.highlightId).length}</span>}
        </button>
        <button className={`icon-btn pen-toggle ${inkMode ? 'active' : ''}`} data-tip="Write on the page  P" data-tip-side="right" aria-label="Write on the page" aria-pressed={inkMode} onClick={toggleInk}><PenLine /></button>
        <span className="rail-sep hide-phone" />
        <button data-jacket-btn className={`icon-btn ${jacketPop.open ? 'active' : ''} hide-phone`} data-tip="Book jacket" data-tip-side="right" aria-label="Book jacket" onClick={jacketPop.toggle}><Shirt /></button>
        {fixed && (
          <button className={`icon-btn ${scrollMode ? 'active' : ''}`} data-tip={scrollMode ? 'Turn pages  V' : 'Scroll continuously  V'} data-tip-side="right" aria-label={scrollMode ? 'Turn pages' : 'Scroll continuously'} aria-pressed={scrollMode} onClick={() => setPrefs({ flow: scrollMode ? 'pages' : 'scroll' })}>
            {scrollMode ? <BookOpenText /> : <ScrollText />}
          </button>
        )}
        <button className={`icon-btn ${display.open ? 'active' : ''}`} data-tip="Display" data-tip-side="right" aria-label="Display settings" onClick={display.toggle}><Type /></button>
        <button className={`icon-btn ${more.open ? 'active' : ''}`} data-tip="More" data-tip-side="right" aria-label="More options" onClick={more.toggle}><MoreHorizontal /></button>
      </nav>

      {fixed && doc && !phone && (
        <div className="rd-zoom" aria-label="Zoom">
          <button className="icon-btn sm" data-tip="Zoom in  +" data-tip-side="left" aria-label="Zoom in" onClick={() => zoomBy(1.15)}><ZoomIn /></button>
          <button className="rd-zoom-val" data-tip="Fit page  0" data-tip-side="left" onClick={() => setZoom({ mode: zoom.mode === 'page' ? 'width' : 'page', value: 1 })}>
            {zoom.mode === 'page' ? 'Fit' : zoom.mode === 'width' ? 'Width' : `${Math.round(zoom.value * 100)}%`}
          </button>
          <button className="icon-btn sm" data-tip="Zoom out  −" data-tip-side="left" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.15)}><ZoomOut /></button>
        </div>
      )}

      {/* ---------- Book ---------- */}
      <main ref={bodyRef} className={`reader-body ${panel === 'contents' ? 'shift-right' : ''} ${panel && panel !== 'contents' ? 'shift-left' : ''}`}>
        {!doc && (
          <div className="reader-opening"><div className="opening-book skeleton" /><span className="hand">opening your book…</span></div>
        )}
        {doc && fixed && scrollMode && (
          <ScrollView
            ref={scrollRef}
            doc={doc}
            page={page}
            total={total}
            zoom={zoom}
            pageTheme={prefs.fixedTheme}
            brightness={prefs.brightness}
            marks={marks}
            pins={pins}
            bookmarks={bookmarks}
            finishedAt={book?.finishedAt}
            tool={tool}
            draftColor={markColor}
            selectedMarkId={selTarget?.mark?.id}
            searchQuery={panel === 'search' ? searchQuery : ''}
            onTextSelect={onTextSelect}
            onMarkClick={onMarkClick}
            onAreaMark={onAreaMark}
            onPinPlace={onPinPlace}
            onPinClick={onPinClick}
            onZoomGesture={zoomGesture}
            ink={ink}
            onInkCommit={commitInk}
            inkPrefs={inkPrefs}
            inkActive={inkMode}
            onPen={openInkBar}
            onKeepsakeClick={(b, el) => setBmTarget({ bookmark: b, anchor: el })}
            onPageChange={onScrollPage}
          />
        )}
        {doc && fixed && !scrollMode && (
          <FixedView
            ref={fixedRef}
            doc={doc}
            pages={shownPages}
            direction={direction}
            effect={effect}
            zoom={zoom}
            pageTheme={prefs.fixedTheme}
            brightness={prefs.brightness}
            marks={marks}
            pins={pins}
            bookmarks={bookmarks}
            finishedAt={book?.finishedAt}
            totalPages={total}
            tool={tool}
            draftColor={markColor}
            selectedMarkId={selTarget?.mark?.id}
            searchQuery={panel === 'search' ? searchQuery : ''}
            onTextSelect={onTextSelect}
            onMarkClick={onMarkClick}
            onAreaMark={onAreaMark}
            onPinPlace={onPinPlace}
            onPinClick={onPinClick}
            onZoomGesture={zoomGesture}
            onDragTurn={onDragTurn}
            ink={ink}
            onInkCommit={commitInk}
            inkPrefs={inkPrefs}
            inkActive={inkMode}
            onPen={openInkBar}
            onKeepsakeClick={(b, el) => setBmTarget({ bookmark: b, anchor: el })}
          />
        )}
        {doc && !fixed && (
          <ReflowView
            ref={reflowRef}
            doc={doc}
            initial={book?.location}
            prefs={prefs.reflow}
            spread={spread}
            effect={effect}
            marks={marks}
            selectedMarkId={selTarget?.mark?.id}
            onLocation={setReflowLoc}
            onSelect={onTextSelect}
            onMarkClick={onMarkClick}
            ink={ink}
            onInkCommit={commitInk}
            inkPrefs={inkPrefs}
            inkActive={inkMode}
            onPen={openInkBar}
          >
            {keepsakeCorners}
          </ReflowView>
        )}
        {doc && !scrollMode && (
          <>
            <button className="edge-nav prev" aria-label="Previous page" onClick={prev}><ChevronLeft /></button>
            <button className="edge-nav next" aria-label="Next page" onClick={next}><ChevronRight /></button>
          </>
        )}
        {tool !== 'select' && fixed && (
          <div className="tool-hint">
            {tool === 'area' ? 'Drag over the page to mark an area' : phone ? 'Tap the page to pin a note' : 'Click anywhere on the page to pin a note'} <kbd onClick={() => setTool('select')}>{phone ? 'done' : 'esc'}</kbd>
          </div>
        )}
      </main>

      {(inkMode || inkBar) && doc && (
        <div className="ink-dock reader-ink-dock">
          <InkToolbar
            prefs={inkPrefs}
            setPrefs={setInkPrefs}
            onUndo={inkUndo}
            onRedo={inkRedo}
            canUndo={inkHist.current.undo.length > 0}
            canRedo={inkHist.current.redo.length > 0}
            onDone={() => { setInkMode(false); setInkBar(false) }}
          />
        </div>
      )}

      {/* ---------- Progress ---------- */}
      {doc && (
        <footer className="reader-foot">
          <div className="scrubber">
            {scrub !== null && <span className="scrub-label" style={{ '--p': fixed ? (scrubValue - 1) / Math.max(1, total - 1) : scrubValue / 1000 }}>{scrubLabel}</span>}
            <div className="scrub-ticks" aria-hidden="true">
              {bookmarks.map((b) => (
                <span key={b.id} className="scrub-tick" style={{ '--p': tickPos(b) }}><Keepsake preset={presetOf(b)} imageUrl={b.imageUrl} size={16} /></span>
              ))}
            </div>
            <input
              type="range"
              min={fixed ? 1 : 0}
              max={fixed ? total : 1000}
              value={scrubValue}
              aria-label="Reading position"
              style={{ '--fill': `${pct}%` }}
              onChange={(e) => setScrub(Number(e.target.value))}
              onPointerUp={(e) => commitScrub(e.currentTarget.value)}
              onKeyUp={(e) => commitScrub(e.currentTarget.value)}
              onBlur={() => setScrub(null)}
            />
          </div>
          <span className="foot-meta">{fixed ? `${shownPages[shownPages.length - 1]} / ${total}` : `${pct}%`}{pagesLeftText && !phone ? ` · ${pagesLeftText}` : ''}</span>
          {(atEnd || book?.finishedAt) && (
            <button className={`finish-bubble ${book?.finishedAt ? 'done' : ''}`} onClick={() => toggleFinished()}>
              <CheckCircle2 size={15} /> {book?.finishedAt ? 'Finished' : 'Mark finished'}
            </button>
          )}
        </footer>
      )}

      {/* ---------- Popovers ---------- */}
      <Popover open={display.open} anchor={display.anchor} onClose={display.close} side={phone ? 'top' : 'right'} align={phone ? 'center' : 'end'} className="display-pop" title="Display">
        <DisplayControls layout={layout} prefs={prefs} setPrefs={setPrefs} zoom={zoom} setZoom={setZoom} jacket={desk} setJacket={setDesk} onCustomJacket={customDesk} phone={phone} />
      </Popover>
      <Popover open={jacketPop.open} anchor={jacketPop.anchor} onClose={jacketPop.close} side={phone ? 'top' : 'right'} align="center" className="jacket-pop" title="Book jacket">
        <p className="pop-hint">The cloth this book sits on — and its spine on your shelf.</p>
        <JacketPicker jacket={desk} setJacket={setDesk} onCustom={customDesk} />
      </Popover>
      <Popover open={timerPop.open} anchor={timerPop.anchor} onClose={timerPop.close} align="end" className="timer-pop" title="Reading time">
        <TimerControls
          mode={clockMode}
          setMode={setClockMode}
          session={session}
          total={totalTime}
          today={studiedToday}
          summary={summary}
          tracking={tracking}
          setTracking={setTracking}
          trackAuto={trackAuto}
          setTrackAuto={setTrackAutoPref}
          onResetSpent={resetTimeSpent}
          focus={focus}
          setFocus={setFocus}
          autoStart={focusAuto}
          setAutoStart={setAutoStart}
        />
      </Popover>
      {bmTarget && (
        <Popover open anchor={bmTarget.anchor} onClose={() => setBmTarget(null)} side={phone ? 'top' : 'right'} align="center" className="bm-pop" title={bmTarget.bookmark ? 'Keepsake' : 'Press a keepsake here'}>
          <BookmarkPicker
            key={bmTarget.bookmark?.id || 'new'}
            initial={bmTarget.bookmark}
            imageUrl={bmTarget.bookmark?.imageUrl}
            saveLabel={bmTarget.bookmark ? 'Save' : 'Press it in'}
            onSave={(v) => saveFromPicker(bmTarget, v)}
            onRemove={bmTarget.bookmark ? () => { deleteBookmark(bmTarget.bookmark); setBmTarget(null) } : null}
          />
          {bmTarget.bookmark && (
            <button className="btn-plain bm-jump" onClick={() => { jumpTo(bmTarget.bookmark); setBmTarget(null) }}>Go to this page</button>
          )}
        </Popover>
      )}
      <Popover open={more.open} anchor={more.anchor} onClose={more.close} side={phone ? 'top' : 'right'} align="end">
        <div className="menu" onClick={more.close}>
          {phone && <button className="menu-item" onClick={() => openSearch()}><Search /> Search in book</button>}
          {phone && <button className="menu-item" onClick={() => jacketPop.openAt(document.querySelector('.rd-rail .icon-btn:last-child'))}><Shirt /> Book jacket</button>}
          {phone && fixed && <button className="menu-item" onClick={() => setTool('area')}><SquareDashed /> Mark an area</button>}
          {phone && <hr />}
          <button className="menu-item" onClick={undo} disabled={!undoStack.length}><Undo2 /> Undo <span className="hint">{MOD} Z</span></button>
          <button className="menu-item" onClick={redo} disabled={!redoStack.length}><Redo2 /> Redo <span className="hint">⇧{MOD} Z</span></button>
          <hr />
          <button className="menu-item" onClick={toggleFocus}>{focusMode ? <Minimize2 /> : <Maximize2 />} {focusMode ? 'Leave focus mode' : 'Focus mode'} <span className="hint">F</span></button>
          {fixed && <button className="menu-item" onClick={capture}><Camera /> Save page as image</button>}
          <button className="menu-item" onClick={exportMarkdown}><Download /> Export notes (.md)</button>
          <button className="menu-item" onClick={() => toggleFinished()}><CheckCircle2 /> {book?.finishedAt ? 'Mark as unread' : 'Mark as finished'}</button>
          <hr />
          <button className="menu-item" onClick={() => setPaletteOpen(true)}><Command /> All commands <span className="hint">{MOD} K</span></button>
          {!phone && <button className="menu-item" onClick={() => setHelpOpen(true)}><Keyboard /> Shortcuts <span className="hint">?</span></button>}
        </div>
      </Popover>

      <SelectionMenu
        target={selTarget}
        existingNote={existingNote}
        onClose={() => setSelTarget(null)}
        onCreate={onSelCreate}
        onUpdate={onSelUpdate}
        onDelete={() => deleteMark(selTarget.mark)}
        onSaveNote={onSelSaveNote}
        onCopy={(text) => { navigator.clipboard?.writeText(text); toast('Copied.'); setSelTarget(null) }}
        onSearch={doc && (doc.format === 'pdf' || !fixed) ? (text) => { setSelTarget(null); openSearch(text.slice(0, 80)) } : null}
      />

      {pinEdit && <PinEditor pin={pinEdit} onClose={() => { setPinEdit(null) }} onSave={savePin} onDelete={() => { deleteNote(pinEdit.note); setPinEdit(null) }} />}

      {/* ---------- Panels ---------- */}
      <ContentsPanel
        open={panel === 'contents'}
        onClose={() => setPanel(null)}
        doc={doc}
        toc={toc}
        currentPage={page}
        currentChapter={reflowLoc.chapter}
        bookmarks={bookmarks}
        onJumpPage={(p) => { goPage(p); if (window.innerWidth < 900) setPanel(null) }}
        onJumpChapter={(ch, anchor) => { reflowRef.current?.goTo(ch, { anchor, ratio: anchor ? undefined : 0 }); if (window.innerWidth < 900) setPanel(null) }}
      />
      <SearchPanel open={panel === 'search'} onClose={() => setPanel(null)} doc={doc} initialQuery={searchSeed} onResult={onSearchResult} onQueryChange={setSearchQuery} />
      <MarksPanel
        open={panel === 'marks'}
        onClose={() => setPanel(null)}
        tab={marksTab}
        setTab={setMarksTab}
        marks={marks}
        notes={notes}
        bookmarks={bookmarks}
        locationLabel={locationLabel}
        currentLabel={fixed ? `page ${page}` : 'this chapter'}
        onJumpMark={jumpTo}
        onJumpNote={jumpTo}
        onJumpBookmark={jumpTo}
        onDeleteMark={deleteMark}
        onDeleteNote={deleteNote}
        onDeleteBookmark={deleteBookmark}
        onAddPageNote={addPageNote}
        onUpdateBookmark={updateBookmark}
        onExport={exportMarkdown}
      />

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
      <ShortcutsHelp
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        sections={[
          { title: 'Turning pages', items: [['Next / previous', ['→', '←']], ['Also', ['Space', 'PgDn', 'PgUp']], ['First / last', ['Home', 'End']], ['Next / previous chapter', [']', '[']], ['Scrub', ['drag the bar']]] },
          { title: 'Finding things', items: [['Contents', ['T']], ['Search in book', [MOD, 'F']], ['Command palette', [MOD, 'K']]] },
          { title: 'Annotating', items: [['Highlight selection', ['H']], ['Underline selection', ['U']], ['Bookmark page', ['B']], ['Pin a note (pages)', ['N']], ['Mark an area (pages)', ['A']], ['Marginalia', ['M']], ['Undo / redo', [MOD, 'Z', '⇧']]] },
          { title: 'Viewing', items: [['Two-page view', ['D']], ['Focus mode', ['F']], ['Zoom (pages)', ['+', '−', '0']], ['Close anything', ['Esc']]] },
        ]}
      />
    </div>
  )
}

function PinEditor({ pin, onClose, onSave, onDelete }) {
  const [text, setText] = useState(pin.note?.content || '')
  return (
    <Popover open anchor={pin.anchor} side="right" align="center" onClose={onClose} className="pin-pop" title={pin.note ? 'Pinned note' : 'New pinned note'}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(text.trim()) }}>
        <textarea
          className="textarea note-paper"
          autoFocus
          rows={4}
          value={text}
          placeholder="What's on your mind?"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSave(text.trim()) } }}
        />
        <div className="sel-note-actions">
          {pin.note ? <button type="button" className="btn-plain danger" onClick={onDelete}><Trash2 size={15} /> Delete</button> : <span className="muted">⌘↵ to pin</span>}
          <button type="submit" className="btn small primary"><span>{pin.note ? <><Pencil size={14} /> Save</> : 'Pin note'}</span></button>
        </div>
      </form>
    </Popover>
  )
}

/** A soft two-note chime when the timer ends. */
function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    ;[[880, 0], [1318.5, 0.18]].forEach(([f, at]) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'sine'
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at)
      g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + at + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 1.2)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + at)
      o.stop(ctx.currentTime + at + 1.3)
    })
    window.setTimeout(() => ctx.close(), 1800)
  } catch { /* no audio */ }
  navigator.vibrate?.([120, 80, 120])
}

function stripUrl(b) {
  const { imageUrl, ...rest } = b
  return rest
}


