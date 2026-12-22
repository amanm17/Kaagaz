import '@fontsource/caveat/500.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, ChevronLeft, ChevronRight, Plus, Trash2, Copy, Columns2, Square, Check, Loader2, MoreHorizontal, Palette, Printer, Download,
  Keyboard, Command, LayoutGrid, Maximize2, Minimize2, FileText, PenLine,
} from 'lucide-react'
import InkLayer from '../lib/ink/InkLayer'
import { saveFile } from '../lib/desktop'
import InkToolbar, { useInkPrefs } from '../lib/ink/InkToolbar'
import { inkSvg } from '../lib/ink/ink'
import { db } from '../db/indexedDb'
import { useDialog, useToast, Modal } from '../ui/feedback'
import Popover, { usePopover } from '../ui/Popover'
import CommandPalette, { ShortcutsHelp } from '../ui/CommandPalette'
import { useHotkeys, MOD } from '../ui/hotkeys'
import { blobToDataUrl, compressImage, clamp } from '../lib/files'
import PageEditor from './PageEditor'
import Toolbar from './Toolbar'
import FreeBlocks from './FreeBlocks'
import { migrateLegacyHtml } from './migrate'
import { PAGE_TYPES, PAGE_SHADES } from './constants'
import NotebookCreator from '../library/NotebookCreator'
import { einkCommands } from '../eink/EinkSwitch'
import { useEink, useEinkDark } from '../eink/eink'
import '../styles/covers.css'
import '../styles/notebook.css'

const PAGE_W = 720

export default function NotebookEditor({ notebookId, onHome }) {
  const toast = useToast()
  const dialog = useDialog()
  const [notebook, setNotebook] = useState(null)
  const [pages, setPages] = useState({})
  const [blocks, setBlocks] = useState([])
  const [page, setPage] = useState(1)
  const [spread, setSpread] = useState(false)
  const [zoom, setZoom] = useState({ fit: true, value: 1 })
  const [deskW, setDeskW] = useState(1200)
  const [activeEditor, setActiveEditor] = useState(null)
  const [selectedBlock, setSelectedBlock] = useState(null)
  const [saveState, setSaveState] = useState('saved')
  const [pagesOpen, setPagesOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [linkFor, setLinkFor] = useState(null)
  const [direction, setDirection] = useState(null)
  const [inkPrefs, setInkPrefs] = useInkPrefs()
  const [inkMode, setInkMode] = useState(false)
  const [inkBar, setInkBar] = useState(false)
  const inkHist = useRef({ undo: [], redo: [] })
  const [, setInkVersion] = useState(0)
  const inkTimers = useRef({})
  const editors = useRef(new Map())
  const saveTimers = useRef({})
  const pending = useRef(new Set())
  const latest = useRef({})
  const deskRef = useRef(null)
  const imageRef = useRef(null)
  const imageTarget = useRef(null)
  const paperPop = usePopover()
  const morePop = usePopover()
  const id = Number(notebookId)

  /* ---------------- load ---------------- */
  const loadAll = useCallback(async () => {
    const nb = await db.notebooks.get(id)
    if (!nb) return
    const rows = await db.notebookPages.where('notebookId').equals(id).toArray()
    const map = {}
    for (const r of rows) map[r.pageNumber] = { ...r, content: r.format === 'tiptap' ? r.content : migrateLegacyHtml(r.content || '') }
    // repair: make sure pages 1..pageCount exist
    const count = Math.max(1, nb.pageCount || rows.length || 1)
    for (let n = 1; n <= count; n++) {
      if (!map[n]) {
        const now = Date.now()
        const rec = { notebookId: id, pageNumber: n, pageType: nb.defaultPageType || 'ruled', pageShade: nb.defaultPageShade || 'cream', content: '', format: 'tiptap', createdAt: now, updatedAt: now }
        rec.id = await db.notebookPages.add(rec)
        map[n] = rec
      }
    }
    setNotebook({ ...nb, pageCount: count })
    setPages(map)
    setBlocks((await db.notebookAssets.where('notebookId').equals(id).toArray()).filter((b) => ['text-box', 'text-block', 'table-block', 'image'].includes(b.type)))
    return { nb, count }
  }, [id])

  useEffect(() => {
    loadAll().then((r) => { if (r) setPage(clamp(r.nb.lastOpenedPage || 1, 1, r.count)) })
  }, [loadAll])

  useEffect(() => {
    const el = deskRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setDeskW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [notebook])

  /* ---------------- layout ---------------- */
  const count = notebook?.pageCount || 1
  const leftOf = useCallback((p) => (spread ? (p % 2 === 1 ? p : p - 1) : p), [spread])
  const visible = useMemo(() => {
    const l = leftOf(page)
    return spread ? [l, l + 1].filter((p) => p <= count) : [l]
  }, [page, spread, count, leftOf])

  const fitScale = Math.min(1.25, Math.max(0.4, (deskW - 64) / (spread ? PAGE_W * 2 + 8 : PAGE_W)))
  const scale = zoom.fit ? fitScale : zoom.value

  const go = useCallback((target) => {
    const t = clamp(target, 1, count)
    if (leftOf(t) === leftOf(page)) { setPage(t); return }
    setDirection(t > page ? 'next' : 'prev')
    setPage(t)
    setSelectedBlock(null)
    db.notebooks.update(id, { lastOpenedPage: t })
  }, [count, page, leftOf, id])
  const next = () => go(leftOf(page) + (spread ? 2 : 1))
  const prev = () => go(leftOf(page) - (spread ? 2 : 1))

  /* ---------------- saving ---------------- */
  const onChange = useCallback((pageNo, html) => {
    setSaveState('saving')
    latest.current[pageNo] = html
    pending.current.add(pageNo)
    window.clearTimeout(saveTimers.current[pageNo])
    saveTimers.current[pageNo] = window.setTimeout(async () => {
      const row = await db.notebookPages.where('[notebookId+pageNumber]').equals([id, pageNo]).first()
      const now = Date.now()
      if (row) await db.notebookPages.update(row.id, { content: html, format: 'tiptap', updatedAt: now })
      await db.notebooks.update(id, { updatedAt: now, lastOpenedPage: pageNo })
      setPages((p) => ({ ...p, [pageNo]: { ...p[pageNo], content: html, format: 'tiptap' } }))
      pending.current.delete(pageNo)
      if (!pending.current.size) setSaveState('saved')
    }, 500)
  }, [id])

  async function flushSaves() {
    for (const n of Array.from(pending.current)) {
      window.clearTimeout(saveTimers.current[n])
      await db.notebookPages.where('[notebookId+pageNumber]').equals([id, n]).modify({ content: latest.current[n], format: 'tiptap', updatedAt: Date.now() })
    }
    pending.current.clear()
    latest.current = {}
    setSaveState('saved')
  }

  // flush unsaved pages when leaving the notebook
  useEffect(() => () => {
    for (const n of pending.current) {
      window.clearTimeout(saveTimers.current[n])
      db.notebookPages.where('[notebookId+pageNumber]').equals([id, n]).modify({ content: latest.current[n], format: 'tiptap', updatedAt: Date.now() })
    }
  }, [id])

  const [editorsVersion, setEditorsVersion] = useState(0)
  const registerEditor = useCallback((n, ed) => {
    if (ed) editors.current.set(n, ed)
    else editors.current.delete(n)
    setEditorsVersion((v) => v + 1)
  }, [])

  const onFocus = useCallback((n, ed) => {
    setActiveEditor(ed)
    setSelectedBlock(null)
    if (n !== page) setPage(n)
  }, [page])

  // keep the toolbar pointed at a visible page
  useEffect(() => {
    const ed = editors.current.get(page) || editors.current.get(visible[0])
    if (ed && (!activeEditor || activeEditor.isDestroyed || !visible.some((p) => editors.current.get(p) === activeEditor))) setActiveEditor(ed)
  }, [page, visible, activeEditor, editorsVersion])

  /* ---------------- pages ---------------- */
  async function addPage(after = count) {
    await flushSaves()
    const now = Date.now()
    const rows = await db.notebookPages.where('notebookId').equals(id).toArray()
    const assets = await db.notebookAssets.where('notebookId').equals(id).toArray()
    await db.transaction('rw', db.notebookPages, db.notebookAssets, db.notebooks, async () => {
      for (const r of rows.filter((r) => r.pageNumber > after).sort((a, b) => b.pageNumber - a.pageNumber)) await db.notebookPages.update(r.id, { pageNumber: r.pageNumber + 1 })
      for (const a of assets.filter((a) => a.pageNumber > after)) await db.notebookAssets.update(a.id, { pageNumber: a.pageNumber + 1 })
      const cur = pages[page]
      await db.notebookPages.add({ notebookId: id, pageNumber: after + 1, pageType: notebook.defaultPageType || cur?.pageType || 'ruled', pageShade: notebook.defaultPageShade || cur?.pageShade || 'cream', content: '', format: 'tiptap', createdAt: now, updatedAt: now })
      await db.notebooks.update(id, { pageCount: count + 1, lastOpenedPage: after + 1, updatedAt: now })
    })
    await loadAll()
    setDirection('next')
    setPage(after + 1)
    window.setTimeout(() => editors.current.get(after + 1)?.commands.focus('start'), 120)
  }

  async function duplicatePage() {
    await flushSaves()
    const src = (await db.notebookPages.where('[notebookId+pageNumber]').equals([id, page]).first()) || pages[page]
    await addPage(page)
    const row = await db.notebookPages.where('[notebookId+pageNumber]').equals([id, page + 1]).first()
    await db.notebookPages.update(row.id, { content: src.content, pageType: src.pageType, pageShade: src.pageShade, ink: src.ink || [] })
    const assets = blocks.filter((b) => b.pageNumber === page)
    for (const a of assets) { const { id: _old, ...rest } = a; await db.notebookAssets.add({ ...rest, pageNumber: page + 1, createdAt: Date.now() }) }
    await loadAll()
    toast(`Duplicated page ${page}.`)
  }

  async function deletePage() {
    if (count <= 1) return toast('A notebook needs at least one page.')
    await flushSaves()
    const target = page
    const row = await db.notebookPages.where('[notebookId+pageNumber]').equals([id, target]).first()
    const all = await db.notebookPages.where('notebookId').equals(id).toArray()
    const assets = await db.notebookAssets.where('notebookId').equals(id).toArray()
    const mine = assets.filter((a) => a.pageNumber === target)
    await db.transaction('rw', db.notebookPages, db.notebookAssets, db.notebooks, async () => {
      if (row) await db.notebookPages.delete(row.id)
      for (const a of mine) await db.notebookAssets.delete(a.id)
      for (const r of all.filter((r) => r.pageNumber > target).sort((a, b) => a.pageNumber - b.pageNumber)) await db.notebookPages.update(r.id, { pageNumber: r.pageNumber - 1 })
      for (const a of assets.filter((a) => a.pageNumber > target)) await db.notebookAssets.update(a.id, { pageNumber: a.pageNumber - 1 })
      await db.notebooks.update(id, { pageCount: count - 1, updatedAt: Date.now() })
    })
    await loadAll()
    setPage(clamp(target, 1, count - 1))
    toast(`Page ${target} deleted.`, {
      action: {
        label: 'Undo',
        onClick: async () => {
          await flushSaves()
          const rows = await db.notebookPages.where('notebookId').equals(id).toArray()
          const as = await db.notebookAssets.where('notebookId').equals(id).toArray()
          await db.transaction('rw', db.notebookPages, db.notebookAssets, db.notebooks, async () => {
            for (const r of rows.filter((r) => r.pageNumber >= target).sort((a, b) => b.pageNumber - a.pageNumber)) await db.notebookPages.update(r.id, { pageNumber: r.pageNumber + 1 })
            for (const a of as.filter((a) => a.pageNumber >= target)) await db.notebookAssets.update(a.id, { pageNumber: a.pageNumber + 1 })
            if (row) await db.notebookPages.put(row)
            await db.notebookAssets.bulkPut(mine)
            const nb = await db.notebooks.get(id)
            await db.notebooks.update(id, { pageCount: (nb.pageCount || 1) + 1 })
          })
          await loadAll()
          setPage(target)
        },
      },
    })
  }

  async function setPaper(patch) {
    const row = pages[page]
    if (!row?.id) return
    await db.notebookPages.update(row.id, { ...patch, updatedAt: Date.now() })
    setPages((p) => ({ ...p, [page]: { ...p[page], ...patch } }))
  }

  async function applyPaperToAll() {
    await flushSaves()
    const row = pages[page]
    await db.notebookPages.where('notebookId').equals(id).modify({ pageType: row.pageType, pageShade: row.pageShade })
    await db.notebooks.update(id, { defaultPageType: row.pageType, defaultPageShade: row.pageShade })
    await loadAll()
    toast('Applied to every page — and new pages too.')
  }

  async function rename() {
    const t = await dialog.prompt({ title: 'Rename notebook', label: 'Title', value: notebook.title, confirmLabel: 'Rename' })
    if (!t) return
    await db.notebooks.update(id, { title: t, updatedAt: Date.now() })
    setNotebook((n) => ({ ...n, title: t }))
  }

  /* ---------------- handwriting ---------------- */
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  const writeInk = useCallback((n, strokes) => {
    setPages((p) => ({ ...p, [n]: { ...p[n], ink: strokes } }))
    setSaveState('saving')
    window.clearTimeout(inkTimers.current[n])
    inkTimers.current[n] = window.setTimeout(async () => {
      await db.notebookPages.where('[notebookId+pageNumber]').equals([id, n]).modify({ ink: strokes, updatedAt: Date.now() })
      await db.notebooks.update(id, { updatedAt: Date.now() })
      if (!pending.current.size) setSaveState('saved')
    }, 350)
  }, [id])

  const commitInk = useCallback((n, strokes) => {
    const before = pagesRef.current[n]?.ink || []
    inkHist.current.undo.push({ n, before, after: strokes })
    if (inkHist.current.undo.length > 200) inkHist.current.undo.shift()
    inkHist.current.redo = []
    setInkVersion((v) => v + 1)
    writeInk(n, strokes)
  }, [writeInk])

  const inkUndo = useCallback(() => {
    const step = inkHist.current.undo.pop()
    if (!step) return
    inkHist.current.redo.push(step)
    setInkVersion((v) => v + 1)
    writeInk(step.n, step.before)
    if (!visible.includes(step.n)) go(step.n)
  }, [writeInk, visible, go])

  const inkRedo = useCallback(() => {
    const step = inkHist.current.redo.pop()
    if (!step) return
    inkHist.current.undo.push(step)
    setInkVersion((v) => v + 1)
    writeInk(step.n, step.after)
    if (!visible.includes(step.n)) go(step.n)
  }, [writeInk, visible, go])

  const toggleInk = useCallback(() => {
    setInkMode((on) => { setInkBar(!on); return !on })
    setSelectedBlock(null)
  }, [])

  /* ---------------- free blocks ---------------- */
  async function addTextBox(pageNo = page) {
    const now = Date.now()
    const rec = { notebookId: id, pageNumber: pageNo, type: 'text-box', x: 0.56, y: 0.12, width: 0.36, height: 0.12, content: '', createdAt: now, updatedAt: now }
    rec.id = await db.notebookAssets.add(rec)
    setBlocks((b) => [...b, rec])
    setSelectedBlock(rec.id)
    window.setTimeout(() => document.querySelector(`.nb-free.selected .nb-free-edit`)?.focus(), 60)
  }

  const blockTimers = useRef({})
  const changeBlock = useCallback((bid, patch, debounce) => {
    setBlocks((list) => list.map((b) => (b.id === bid ? { ...b, ...patch } : b)))
    window.clearTimeout(blockTimers.current[bid])
    blockTimers.current[bid] = window.setTimeout(() => db.notebookAssets.update(bid, { ...patch, updatedAt: Date.now() }), debounce ? 400 : 0)
  }, [])

  const deleteBlock = useCallback(async (bid) => {
    const rec = await db.notebookAssets.get(bid)
    await db.notebookAssets.delete(bid)
    setBlocks((list) => list.filter((b) => b.id !== bid))
    setSelectedBlock(null)
    toast('Block removed.', { action: { label: 'Undo', onClick: async () => { await db.notebookAssets.put(rec); setBlocks((l) => [...l, rec]) } } })
  }, [toast])

  /* ---------------- inserts ---------------- */
  async function onInsert(kind, pageNo) {
    const ed = (pageNo && editors.current.get(pageNo)) || activeEditor || editors.current.get(page)
    if (kind === 'textbox') return addTextBox(pageNo || page)
    if (kind === 'newpage') return addPage(pageNo || page)
    if (kind === 'image') { imageTarget.current = ed; imageRef.current?.click(); return }
    if (kind === 'link' && ed) {
      const prevHref = ed.getAttributes('link').href || ''
      setLinkFor({ editor: ed, href: prevHref })
    }
  }

  async function pickImage(file) {
    if (!file?.type?.startsWith('image/')) return toast('Please choose an image file.')
    const small = await compressImage(file, 1400, 0.85, file.type === 'image/png' ? 'image/png' : 'image/jpeg')
    const src = await blobToDataUrl(small || file)
    const ed = imageTarget.current || activeEditor
    ed?.chain().focus().setImage({ src }).run()
  }

  /* ---------------- export ---------------- */
  async function exportHtml() {
    const ordered = Array.from({ length: count }, (_, i) => pages[i + 1]?.content || '')
    const html = `<!doctype html><meta charset="utf-8"><title>${notebook.title}</title><style>body{font-family:Georgia,serif;max-width:720px;margin:40px auto;padding:0 24px;line-height:1.6;color:#2b1a07}section{border-bottom:1px dashed #ccc;padding:24px 0}img{max-width:100%}</style><h1>${notebook.title}</h1>${ordered.map((c, i) => `<section style="position:relative"><small>Page ${i + 1}</small>${c}${inkSvg(pages[i + 1]?.ink, 720, 1018)}</section>`).join('')}`
    if (await saveFile(new Blob([html], { type: 'text/html' }), `${notebook.title}.html`)) toast('Notebook exported.')
  }

  /* ---------------- shortcuts ---------------- */
  useHotkeys({
    arrowright: next, arrowleft: prev,
    'alt+arrowright': { handler: next, allowInInputs: true },
    'alt+arrowleft': { handler: prev, allowInInputs: true },
    'shift+mod+enter': { handler: () => addPage(page), allowInInputs: true },
    'mod+k': { handler: () => { if (activeEditor?.isFocused && !activeEditor.state.selection.empty) onInsert('link'); else setPaletteOpen((v) => !v) }, allowInInputs: true },
    'mod+p': { handler: () => window.print(), allowInInputs: true },
    '?': () => setHelpOpen(true),
    p: toggleInk,
    'mod+z': { handler: () => { if (inkMode || !activeEditor?.isFocused) { inkUndo(); return } return false }, allowInInputs: true },
    'shift+mod+z': { handler: () => { if (inkMode || !activeEditor?.isFocused) { inkRedo(); return } return false }, allowInInputs: true },
    escape: () => { if (inkMode || inkBar) { setInkMode(false); setInkBar(false); return } if (selectedBlock) { setSelectedBlock(null); return } if (pagesOpen) { setPagesOpen(false); return } if (focusMode) { setFocusMode(false); return } return false },
  }, [page, count, spread, activeEditor, selectedBlock, pagesOpen, focusMode, inkMode, inkBar, inkUndo, inkRedo, toggleInk])

  const [einkMode] = useEink()
  const [einkDark] = useEinkDark()
  const commands = useMemo(() => [
    { id: 'add', label: 'Add a page after this one', group: 'Pages', icon: Plus, hint: `⇧${MOD} ↵`, run: () => addPage(page) },
    { id: 'dup', label: 'Duplicate this page', group: 'Pages', icon: Copy, run: duplicatePage },
    { id: 'del', label: 'Delete this page', group: 'Pages', icon: Trash2, run: deletePage },
    { id: 'ink', label: inkMode ? 'Back to typing' : 'Write by hand (pen)', group: 'Pages', icon: PenLine, hint: 'P', run: toggleInk },
    { id: 'all', label: 'Show all pages', group: 'Pages', icon: LayoutGrid, run: () => setPagesOpen(true) },
    { id: 'spread', label: spread ? 'One-page view' : 'Two-page view', group: 'View', icon: spread ? Square : Columns2, run: () => setSpread((s) => !s) },
    { id: 'focus', label: focusMode ? 'Leave focus mode' : 'Focus mode', group: 'View', icon: focusMode ? Minimize2 : Maximize2, run: () => setFocusMode((f) => !f) },
    { id: 'settings', label: 'Cover & paper settings', group: 'Notebook', icon: Palette, run: () => setSettingsOpen(true) },
    { id: 'rename', label: 'Rename notebook', group: 'Notebook', icon: FileText, run: rename },
    { id: 'print', label: 'Print or save as PDF', group: 'Notebook', icon: Printer, hint: `${MOD} P`, run: () => window.print() },
    { id: 'export', label: 'Export as HTML', group: 'Notebook', icon: Download, run: exportHtml },
    { id: 'home', label: 'Back to the desk', group: 'Notebook', icon: ArrowLeft, run: onHome },
    { id: 'keys', label: 'Keyboard shortcuts', group: 'Help', icon: Keyboard, hint: '?', run: () => setHelpOpen(true) },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    ...einkCommands(),
  ], [page, spread, focusMode, notebook, pages, count, inkMode, einkMode, einkDark])

  if (!notebook) {
    return <div className="route-loading"><span className="hand">opening your notebook…</span></div>
  }

  const coverStyle = notebook.coverType === 'custom' && notebook.coverValue ? { backgroundImage: `linear-gradient(rgba(20,12,6,.45), rgba(20,12,6,.6)), url(${notebook.coverValue})` } : undefined
  const cur = pages[page] || {}

  return (
    <div className={`notebook-shell cover-${notebook.coverType || 'walnut'} ${focusMode ? 'focus' : ''} ${inkMode ? 'inking' : ''} view-enter`} style={coverStyle}>
      <header className="nb-bar" data-tauri-drag-region>
        <div className="bar-group">
          <button className="icon-btn" aria-label="Back to the desk" data-tip="Back to the desk" onClick={onHome}><ArrowLeft /></button>
          <div className="bar-title">
            <strong onDoubleClick={rename} title="Double-click to rename">{notebook.title}</strong>
            <span className="nb-status">
              Page {visible.join('–')} of {count} ·{' '}
              {saveState === 'saving' ? <><Loader2 size={12} className="spin" /> Saving</> : <><Check size={12} /> Saved on this device</>}
            </span>
          </div>
        </div>
        <Toolbar editor={activeEditor} onInsert={(k) => onInsert(k)} />
        <div className="bar-group">
          <button className={`icon-btn pen-toggle ${inkMode ? 'active' : ''}`} aria-label="Write by hand" aria-pressed={inkMode} data-tip="Write by hand  P" onClick={toggleInk}><PenLine /></button>
          <button className={`icon-btn ${paperPop.open ? 'active' : ''}`} aria-label="Paper" data-tip="Paper & page" onClick={paperPop.toggle}><Palette /></button>
          <button className={`icon-btn ${pagesOpen ? 'active' : ''}`} aria-label="All pages" data-tip="All pages" onClick={() => setPagesOpen((v) => !v)}><LayoutGrid /></button>
          <button className="icon-btn" aria-label="More" data-tip="More" onClick={morePop.toggle}><MoreHorizontal /></button>
        </div>
      </header>

      <main ref={deskRef} className="nb-desk" onPointerDown={(e) => { if (!e.target.closest('.nb-free')) setSelectedBlock(null) }}>
        <div key={visible.join('-')} className={`nb-spread ${spread ? 'two' : ''} dir-${direction || 'none'}`} style={{ zoom: scale }}>
          {visible.map((n, i) => {
            const row = pages[n]
            if (!row) return null
            return (
              <section key={row.id} className={`nb-page page-${row.pageType || 'ruled'} shade-${row.pageShade || 'cream'} ${spread ? (i === 0 ? 'left' : 'right') : ''}`} data-page={n} style={{ width: PAGE_W }}>
                <PageEditor pageNo={n} content={latest.current[n] ?? row.content ?? ''} onChange={onChange} onFocus={onFocus} onInsert={onInsert} registerEditor={registerEditor} />
                <FreeBlocks blocks={blocks.filter((b) => b.pageNumber === n)} selectedId={selectedBlock} onSelect={setSelectedBlock} onChange={changeBlock} onDelete={deleteBlock} />
                <InkLayer strokes={row.ink || []} onCommit={(st) => commitInk(n, st)} prefs={inkPrefs} active={inkMode} unitWidth={PAGE_W} onPen={() => setInkBar(true)} />
                <span className="nb-page-num">{n}</span>
              </section>
            )
          })}
        </div>
      </main>

      {(inkMode || inkBar) && (
        <div className="ink-dock">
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

      <footer className="nb-foot">
        <button className="icon-btn" aria-label="Previous page" data-tip="Previous  ←" data-tip-side="top" onClick={prev} disabled={leftOf(page) <= 1}><ChevronLeft /></button>
        <div className="nb-dots" role="tablist" aria-label="Pages">
          {count <= 24 ? Array.from({ length: count }, (_, i) => i + 1).map((n) => (
            <button key={n} role="tab" aria-selected={visible.includes(n)} className={`nb-dot ${visible.includes(n) ? 'active' : ''}`} onClick={() => go(n)} aria-label={`Page ${n}`} />
          )) : <span className="foot-meta">{page} / {count}</span>}
        </div>
        <button className="icon-btn" aria-label="Next page" data-tip="Next  →" data-tip-side="top" onClick={next} disabled={visible[visible.length - 1] >= count}><ChevronRight /></button>
        <span className="bar-sep" />
        <button className="btn-plain" onClick={() => addPage(visible[visible.length - 1])}><Plus size={15} /> Page</button>
        <span className="bar-sep" />
        <button className={`icon-btn sm ${!spread ? 'active' : ''}`} aria-label="One page" data-tip="One page" data-tip-side="top" onClick={() => setSpread(false)}><Square /></button>
        <button className={`icon-btn sm ${spread ? 'active' : ''}`} aria-label="Two pages" data-tip="Two pages" data-tip-side="top" onClick={() => setSpread(true)}><Columns2 /></button>
        <button className={`btn-plain zoom-chip ${zoom.fit ? 'active' : ''}`} onClick={() => setZoom((z) => ({ fit: !z.fit, value: z.fit ? 1 : z.value }))} data-tip={zoom.fit ? 'Fitting to window — click for 100%' : 'Fit to window'} data-tip-side="top">
          {zoom.fit ? 'Fit' : `${Math.round(scale * 100)}%`}
        </button>
        {!zoom.fit && <input type="range" min="0.5" max="1.6" step="0.05" value={zoom.value} onChange={(e) => setZoom({ fit: false, value: Number(e.target.value) })} aria-label="Zoom" className="nb-zoom" />}
      </footer>

      {/* ---------- page paper popover ---------- */}
      <Popover open={paperPop.open} anchor={paperPop.anchor} onClose={paperPop.close} align="end" title={`Page ${page}`}>
        <div className="nb-paper-pop">
          <div className="paper-types">
            {PAGE_TYPES.map((t) => (
              <button key={t.key} className={`paper-type page-${t.key} ${cur.pageType === t.key ? 'active' : ''}`} onClick={() => setPaper({ pageType: t.key })}><span>{t.label}</span></button>
            ))}
          </div>
          <div className="swatches">
            {PAGE_SHADES.map((s) => (
              <button key={s.key} className={`swatch ${cur.pageShade === s.key ? 'active' : ''}`} style={{ background: s.color }} data-tip={s.label} aria-label={s.label} onClick={() => setPaper({ pageShade: s.key })} />
            ))}
          </div>
          <button className="btn small" onClick={applyPaperToAll}><span>Use for every page</span></button>
          <button className="btn-plain" onClick={() => { paperPop.close(); setSettingsOpen(true) }}><Palette size={15} /> Cover & notebook settings…</button>
        </div>
      </Popover>

      <Popover open={morePop.open} anchor={morePop.anchor} onClose={morePop.close} align="end">
        <div className="menu" onClick={morePop.close}>
          <button className="menu-item" onClick={() => addPage(page)}><Plus /> Add page after this <span className="hint">⇧{MOD} ↵</span></button>
          <button className="menu-item" onClick={duplicatePage}><Copy /> Duplicate page</button>
          <button className="menu-item danger" onClick={deletePage}><Trash2 /> Delete page</button>
          <hr />
          <button className="menu-item" onClick={() => setFocusMode((f) => !f)}>{focusMode ? <Minimize2 /> : <Maximize2 />} {focusMode ? 'Leave focus mode' : 'Focus mode'}</button>
          <button className="menu-item" onClick={() => window.print()}><Printer /> Print or save as PDF <span className="hint">{MOD} P</span></button>
          <button className="menu-item" onClick={exportHtml}><Download /> Export as HTML</button>
          <hr />
          <button className="menu-item" onClick={() => setPaletteOpen(true)}><Command /> All commands <span className="hint">{MOD} K</span></button>
          <button className="menu-item" onClick={() => setHelpOpen(true)}><Keyboard /> Shortcuts <span className="hint">?</span></button>
        </div>
      </Popover>

      {/* ---------- all pages ---------- */}
      <aside className={`side-panel nb-pages ${pagesOpen ? 'open' : ''}`} inert={!pagesOpen}>
        <div className="panel-head"><h2>Pages</h2><button className="icon-btn" aria-label="Close" onClick={() => setPagesOpen(false)}>×</button></div>
        <div className="panel-body nb-page-grid">
          {Array.from({ length: count }, (_, i) => i + 1).map((n) => {
            const row = pages[n]
            const text = (row?.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
            return (
              <button key={n} className={`nb-mini page-${row?.pageType || 'ruled'} shade-${row?.pageShade || 'cream'} ${visible.includes(n) ? 'current' : ''}`} onClick={() => { go(n); setPagesOpen(false) }}>
                <span className="nb-mini-text">{text.slice(0, 140) || (row?.ink?.length ? '' : <em>Blank page</em>)}</span>
                {row?.ink?.length > 0 && <span className="nb-mini-ink" dangerouslySetInnerHTML={{ __html: inkSvg(row.ink, 720, 1018) }} />}
                <span className="nb-mini-num">{n}</span>
              </button>
            )
          })}
          <button className="nb-mini add" onClick={() => addPage(count)}><Plus /> New page</button>
        </div>
      </aside>

      {linkFor && <LinkDialog init={linkFor.href} onClose={() => setLinkFor(null)} onSave={(href) => {
        const c = linkFor.editor.chain().focus().extendMarkRange('link')
        if (href) c.setLink({ href: /^(https?:|mailto:|\/|#)/.test(href) ? href : `https://${href}` }).run()
        else c.unsetLink().run()
        setLinkFor(null)
      }} />}

      <input ref={imageRef} type="file" accept="image/*" hidden onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = '' }} />

      <NotebookCreator open={settingsOpen} editNotebook={notebook} onClose={() => setSettingsOpen(false)} onSaved={async () => { setSettingsOpen(false); await loadAll() }} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
      <ShortcutsHelp
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        sections={[
          { title: 'Writing', items: [['Insert a block', ['/']], ['Bold · italic · underline', [MOD, 'B', 'I', 'U']], ['Strikethrough', ['⇧', MOD, 'S']], ['Link', [MOD, 'K']], ['Undo / redo', [MOD, 'Z', '⇧']]] },
          { title: 'Markdown shortcuts', items: [['Heading', ['#', '##', '###']], ['Bullets', ['-', 'space']], ['Numbers', ['1.', 'space']], ['Checklist', ['[ ]', 'space']], ['Quote', ['>', 'space']], ['Code block', ['```']], ['Divider', ['---']]] },
          { title: 'Pages', items: [['Next / previous page', ['⌥', '→', '←']], ['Add page after this', ['⇧', MOD, '↵']], ['Print / PDF', [MOD, 'P']], ['Command palette', [MOD, 'K']]] },
        ]}
      />
    </div>
  )
}

function LinkDialog({ init, onClose, onSave }) {
  const [href, setHref] = useState(init || '')
  const ref = useRef(null)
  useEffect(() => { ref.current?.focus(); ref.current?.select() }, [])
  return (
    <Modal onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(href.trim()) }}>
        <h2>Link</h2>
        <label className="field"><span>Web address</span><input ref={ref} className="input" value={href} placeholder="https://…" onChange={(e) => setHref(e.target.value)} /></label>
        <div className="modal-actions">
          {init && <button type="button" className="btn-plain danger" onClick={() => onSave('')}>Remove link</button>}
          <button type="button" className="btn-plain" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn small primary"><span>Save link</span></button>
        </div>
      </form>
    </Modal>
  )
}
