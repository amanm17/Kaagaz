import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen, NotebookPen, Plus, Search, MoreHorizontal, Pencil, CheckCircle2, Undo2, Trash2, Keyboard, Command, ArrowRight,
  Upload, FileText, Palette, ImagePlus, Check, Timer, Flame,
} from 'lucide-react'
import { db, deleteBook, restoreBook, snapshotBook, deleteNotebook, restoreNotebook, snapshotNotebook, getSetting, saveSetting } from '../db/indexedDb'
import { importFiles, formatLabel, refreshCovers } from '../lib/importBooks'
import { ACCEPT, blobToDataUrl, compressImage, timeAgo } from '../lib/files'
import { JACKETS, jacketClass, jacketStyle, spineFor } from '../lib/jackets'
import { studySummary, fmtDuration } from '../lib/study'
import { useDialog, useToast } from '../ui/feedback'
import Popover, { usePopover } from '../ui/Popover'
import CommandPalette, { ShortcutsHelp } from '../ui/CommandPalette'
import { useHotkeys, MOD } from '../ui/hotkeys'
import { BookmarkArt, Keepsake, bookmarkPresets } from '../data/botanicals.jsx'
import NotebookCreator from './NotebookCreator'
import DeskBackdrop from '../ui/DeskBackdrop'
import Lockup from '../brand/Lockup'
import EinkSwitch, { einkCommands } from '../eink/EinkSwitch'
import { GeneratedCover } from './art'
import '../styles/library.css'

function progressOf(item) {
  if (item.itemType === 'notebook') return null
  if (item.finishedAt) return 1
  if (typeof item.progress === 'number' && item.progress > 0) return item.progress
  if (!item.openedAt && (item.lastPage || 1) <= 1) return 0
  if (item.totalPages) return Math.min(1, (item.lastPage || 1) / item.totalPages)
  return 0
}

// a scatter of pressed keepsakes across the empty desk: [preset, size, x%, y%, rotation, depth 1–3]
const GARDEN = [
  ['lavender-stem', 150, 5, 24, -24, 2],
  ['delicate-fern', 170, 6, 74, 18, 3],
  ['jasmine', 64, 16, 90, 0, 1],
  ['ginkgo', 120, 25, 93, 30, 2],
  ['red-maple-leaf', 104, 76, 93, -30, 2],
  ['viola', 86, 86, 86, 14, 1],
  ['peacock-feather', 160, 94, 66, 38, 3],
  ['pansy', 96, 88, 44, -6, 1],
]

export default function Library({ onOpenBook, onOpenNotebook }) {
  const [books, setBooks] = useState(null)
  const [notebooks, setNotebooks] = useState([])
  const [keepsakes, setKeepsakes] = useState({})
  const [jackets, setJackets] = useState({})
  const [study, setStudy] = useState(null)
  const [deskBg, setDeskBg] = useState({ type: 'walnut' })
  const [view, setView] = useState('all')
  const [sort, setSort] = useState('recent')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [creator, setCreator] = useState({ open: false, edit: null })
  const [openingKey, setOpeningKey] = useState(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const fileRef = useRef(null)
  const searchRef = useRef(null)
  const dragDepth = useRef(0)
  const urls = useRef([])
  const bgPop = usePopover()
  const dialog = useDialog()
  const toast = useToast()

  const [loadIssue, setLoadIssue] = useState(null)
  const booksRef = useRef(null)
  booksRef.current = books
  useEffect(() => {
    const onBlocked = () => setLoadIssue('blocked')
    window.addEventListener('kz-db-blocked', onBlocked)
    // if the desk still hasn't opened after a few seconds, say so instead of looking empty
    const t = window.setTimeout(() => setLoadIssue((cur) => cur || (booksRef.current === null ? 'blocked' : null)), 3500)
    return () => { window.removeEventListener('kz-db-blocked', onBlocked); window.clearTimeout(t) }
  }, [])

  const load = useCallback(async () => {
    try { await loadInner() } catch (err) {
      console.error('Kaagaz could not read the desk', err)
      setLoadIssue(err?.message || 'unknown')
      setBooks((b) => b || [])
    }
  }, [])

  const loadInner = useCallback(async () => {
    const [b, n, bms, assets, settings] = await Promise.all([
      db.books.toArray(), db.notebooks.toArray(), db.bookmarks.toArray(),
      db.assets.where('kind').equals('bookmark-image').toArray(), db.bookSettings.toArray(),
    ])
    urls.current.forEach((u) => URL.revokeObjectURL(u))
    urls.current = []
    const map = {}
    for (const bm of bms.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0))) {
      const asset = assets.find((a) => a.bookmarkId === bm.id)
      let imageUrl = ''
      if (asset?.blob) { imageUrl = URL.createObjectURL(asset.blob); urls.current.push(imageUrl) }
      ;(map[bm.bookId] = map[bm.bookId] || []).push({ ...bm, imageUrl })
    }
    setKeepsakes(map)
    setJackets(Object.fromEntries(settings.map((s) => [s.bookId, s.jacket])))
    setBooks(b)
    setNotebooks(n)
    setLoadIssue(null)
    setStudy(await studySummary())
  }, [])

  useEffect(() => {
    load()
    getSetting('libraryDesk', { type: 'walnut' }).then(setDeskBg)
    // make sure every book wears its own cover
    const t = window.setTimeout(() => refreshCovers((id, thumbnail) => {
      if (thumbnail) setBooks((list) => list?.map((x) => (x.id === id ? { ...x, thumbnail } : x)))
    }), 600)
    return () => { window.clearTimeout(t); urls.current.forEach((u) => URL.revokeObjectURL(u)) }
  }, [load])

  async function setDesk(next) {
    setDeskBg(next)
    saveSetting('libraryDesk', next)
  }
  async function customDesk(file) {
    if (!file) return
    const small = await compressImage(file, 2000, 0.82, 'image/jpeg')
    setDesk({ type: 'custom', value: await blobToDataUrl(small || file) })
  }

  async function handleFiles(list) {
    const files = Array.from(list || [])
    if (!files.length) return
    setBusy({ name: files[0].name, index: 0, total: files.length })
    const { added, skipped } = await importFiles(files, setBusy)
    setBusy(null)
    await load()
    if (skipped.length) toast(`${skipped.length === 1 ? `“${skipped[0]}” isn't` : `${skipped.length} files aren't`} a format Kaagaz can read yet.`)
    if (added.length === 1 && files.length === 1) open({ itemType: 'book', id: added[0] })
    else if (added.length) toast(`Placed ${added.length} books on your desk.`)
  }

  useEffect(() => {
    function enter(e) { if (e.dataTransfer?.types?.includes('Files')) { dragDepth.current += 1; setDragging(true) } }
    function leave() { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false) }
    function over(e) { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault() }
    function drop(e) { e.preventDefault(); dragDepth.current = 0; setDragging(false); handleFiles(e.dataTransfer?.files) }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const items = useMemo(() => {
    if (!books) return []
    const list = [
      ...(view !== 'notebooks' ? books.map((b) => ({ ...b, itemType: 'book', title: b.name })) : []),
      ...(view !== 'books' ? notebooks.map((n) => ({ ...n, itemType: 'notebook' })) : []),
    ]
    const q = query.trim().toLowerCase()
    const filtered = q ? list.filter((i) => `${i.title} ${i.author || ''} ${i.format || ''}`.toLowerCase().includes(q)) : list
    const recentOf = (i) => Math.max(i.openedAt || 0, i.updatedAt || 0)
    return filtered.sort((a, b) => {
      if (sort === 'title') return String(a.title).localeCompare(String(b.title))
      if (sort === 'added') return (b.createdAt || 0) - (a.createdAt || 0)
      if (sort === 'progress') return (progressOf(b) ?? -1) - (progressOf(a) ?? -1)
      return recentOf(b) - recentOf(a)
    })
  }, [books, notebooks, view, sort, query])

  const continueBook = useMemo(() => {
    if (!books?.length) return null
    return [...books]
      .filter((b) => !b.finishedAt && (b.openedAt || b.lastPage > 1 || b.progress > 0) && (progressOf({ ...b, itemType: 'book' }) || 0) < 0.995)
      .sort((a, b) => (b.openedAt || b.updatedAt || 0) - (a.openedAt || a.updatedAt || 0))[0] || null
  }, [books])

  const counts = useMemo(() => {
    const b = books || []
    return {
      books: b.length,
      reading: b.filter((x) => { const p = progressOf({ ...x, itemType: 'book' }) || 0; return !x.finishedAt && p > 0.01 && p < 0.995 }).length,
      finished: b.filter((x) => x.finishedAt).length,
      notebooks: notebooks.length,
    }
  }, [books, notebooks])

  function open(item) {
    setOpeningKey(`${item.itemType}-${item.id}`)
    window.setTimeout(() => (item.itemType === 'notebook' ? onOpenNotebook(item.id) : onOpenBook(item.id)), 420)
  }

  async function rename(item) {
    const isBook = item.itemType === 'book'
    const next = await dialog.prompt({ title: isBook ? 'Rename book' : 'Rename notebook', label: 'Title', value: item.title, confirmLabel: 'Rename' })
    if (!next || next === item.title) return
    if (isBook) await db.books.update(item.id, { name: next, updatedAt: Date.now() })
    else await db.notebooks.update(item.id, { title: next, updatedAt: Date.now() })
    load()
  }

  async function toggleFinished(item) {
    const now = Date.now()
    await db.books.update(item.id, { finishedAt: item.finishedAt ? null : now, updatedAt: now })
    load()
    toast(item.finishedAt ? 'Back on your reading list.' : 'Marked as finished.')
  }

  async function setJacket(item, jacket) {
    const cur = await db.bookSettings.get(item.id)
    await db.bookSettings.put({ ...(cur || {}), bookId: item.id, jacket, updatedAt: Date.now() })
    setJackets((j) => ({ ...j, [item.id]: jacket }))
  }

  async function remove(item) {
    const isBook = item.itemType === 'book'
    const ok = await dialog.confirm({
      title: `Remove “${item.title}”?`,
      body: isBook
        ? 'Its highlights, notes, bookmarks, study time and progress will be cleared from this device. The original file on your computer is not touched.'
        : 'All of its pages and inserted content will be removed from this device.',
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!ok) return
    const snap = isBook ? await snapshotBook(item.id) : await snapshotNotebook(item.id)
    if (isBook) await deleteBook(item.id)
    else await deleteNotebook(item.id)
    load()
    toast(`Removed “${item.title}”.`, { action: { label: 'Undo', onClick: async () => { isBook ? await restoreBook(snap) : await restoreNotebook(snap); load() } } })
  }

  const commands = [
    { id: 'add', label: 'Place a book on the desk…', group: 'Desk', icon: Upload, hint: `${MOD} O`, run: () => fileRef.current?.click() },
    { id: 'nb', label: 'New notebook', group: 'Desk', icon: NotebookPen, hint: 'N', run: () => setCreator({ open: true, edit: null }) },
    { id: 'search', label: 'Search the library', group: 'Desk', icon: Search, hint: '/', run: () => searchRef.current?.focus() },
    { id: 'keys', label: 'Keyboard shortcuts', group: 'Help', icon: Keyboard, hint: '?', run: () => setHelpOpen(true) },
    ...einkCommands(),
    ...(books || []).slice(0, 40).map((b) => ({ id: `b-${b.id}`, label: b.name, group: 'Open a book', icon: BookOpen, keywords: formatLabel(b.format), run: () => open({ ...b, itemType: 'book' }) })),
    ...notebooks.map((n) => ({ id: `n-${n.id}`, label: n.title, group: 'Open a notebook', icon: NotebookPen, run: () => open({ ...n, itemType: 'notebook' }) })),
  ]

  useHotkeys({
    'mod+k': { handler: () => setPaletteOpen((v) => !v), allowInInputs: true },
    'mod+o': { handler: () => fileRef.current?.click(), allowInInputs: true },
    '/': () => searchRef.current?.focus(),
    n: () => setCreator({ open: true, edit: null }),
    '?': () => setHelpOpen(true),
  }, [books, notebooks])

  const empty = books !== null && books.length === 0 && notebooks.length === 0
  const maxDay = Math.max(1800, ...(study?.week || []).map((d) => d.seconds))

  return (
    <div className={`library desk-on-${deskBg.type || 'walnut'} ${empty ? 'is-empty' : ''} view-enter`}>
      <DeskBackdrop desk={deskBg} />
      <header className="lib-nav" data-tauri-drag-region>
        <div className="lib-brand">
          <Lockup className="lib-lockup" />
        </div>
        <div className="lib-nav-actions">
          <EinkSwitch />
          <span className="nav-sep" aria-hidden="true" />
          <button className="icon-btn" data-tip={`Commands  ${MOD}K`} aria-label="Command palette" onClick={() => setPaletteOpen(true)}><Command /></button>
          <button className="icon-btn" data-tip="Shortcuts  ?" aria-label="Keyboard shortcuts" onClick={() => setHelpOpen(true)}><Keyboard /></button>
          <button className={`icon-btn ${bgPop.open ? 'active' : ''}`} data-tip="Desk background" aria-label="Desk background" onClick={bgPop.toggle}><Palette /></button>
        </div>
      </header>

      <div className="ambient ambient-left" aria-hidden="true"><BookmarkArt preset="cosmos" size={230} /></div>
      <div className="ambient ambient-right" aria-hidden="true"><BookmarkArt preset="sakura-blossom" size={190} /></div>
      {empty && (
        <div className="ambient-field" aria-hidden="true">
          {GARDEN.map(([preset, size, x, y, rot, depth], i) => (
            <span key={i} className={`garden-item depth-${depth}`} style={{ left: `${x}%`, top: `${y}%`, '--rot': `${rot}deg`, '--d': `${i * 0.12 + 0.4}s`, '--float': `${9 + (i % 4) * 2.5}s` }}>
              <BookmarkArt preset={preset} size={size} />
            </span>
          ))}
        </div>
      )}

      {loadIssue && (
        <div className="load-issue" role="alert">
          {loadIssue === 'blocked'
            ? <>Kaagaz is updating, but it's still open in another tab or home-screen app. Close the others and this desk will load your books.</>
            : <>Your books couldn't be read just now ({loadIssue}). Reload the page to try again.</>}
          <button className="btn small" onClick={() => window.location.reload()}><span>Reload</span></button>
        </div>
      )}
      <section className="hero-card">
        <p className="eyebrow">Digital reading desk</p>
        <h1 className="wordmark">Kaagaz</h1>
        <p className="hero-sub">Turn PDFs and ebooks into personal books.</p>
        <p className="hero-lead">Place a book on the desk — PDF, EPUB, comics or plain text. Highlights, pinned notes, pressed-flower bookmarks and your study hours stay on this device.</p>
        <div className="hero-actions">
          <button className="btn primary" onClick={() => fileRef.current?.click()} disabled={!!busy}>
            <span>{busy ? <>Placing {busy.total > 1 ? `${busy.index + 1} of ${busy.total}` : 'your book'}…</> : 'Place a book on the desk'}</span>
          </button>
          <button className="btn" onClick={() => setCreator({ open: true, edit: null })}><span><Plus size={16} /> Add notebook</span></button>
        </div>
        <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { handleFiles(e.target.files); e.target.value = '' }} />
      </section>

      {!empty && books !== null && (
        <>
          <section className="desk-row">
            {continueBook && (
              <ContinueCard
                book={continueBook}
                marks={keepsakes[continueBook.id] || []}
                opening={openingKey === `book-${continueBook.id}`}
                onOpen={() => open({ ...continueBook, itemType: 'book' })}
              />
            )}
            <article className={`study-card ${continueBook ? '' : 'wide'}`}>
              <div className="study-top">
                <span className="eyebrow">Time studied</span>
                <span className="study-today"><Timer size={14} /> {fmtDuration(study?.today)} today</span>
              </div>
              <div className="study-body">
                <div className="study-total">
                  <strong>{fmtDuration(study?.weekTotal, { short: true })}</strong>
                  <small>this week</small>
                  {study?.streak > 1 && <span className="study-streak"><Flame size={13} /> {study.streak}-day streak</span>}
                </div>
                <div className="study-bars" role="img" aria-label="Study time over the last seven days">
                  {(study?.week || []).map((d) => (
                    <span key={d.key} className={`study-bar ${d.today ? 'today' : ''}`} title={`${fmtDuration(d.seconds)}`}>
                      <span style={{ height: `${Math.max(4, Math.round((d.seconds / maxDay) * 100))}%` }} />
                      <small>{d.label}</small>
                    </span>
                  ))}
                </div>
              </div>
              <div className="study-foot">
                <span><strong>{counts.books}</strong> on the desk</span>
                <span><strong>{counts.reading}</strong> being read</span>
                <span><strong>{counts.finished}</strong> finished</span>
                <span><strong>{fmtDuration(study?.total, { short: true })}</strong> all time</span>
              </div>
            </article>
          </section>

          <section className="library-strip">
            <div className="library-head">
              <div>
                <p className="eyebrow">Local library</p>
                <h2>Find a new read or pick up where you left.</h2>
              </div>
              <div className="library-controls">
                <div className="segmented" role="tablist" aria-label="Library view">
                  {[['all', 'All'], ['books', 'Books'], ['notebooks', 'Notebooks']].map(([k, l]) => (
                    <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'active' : ''} onClick={() => setView(k)}>{l}</button>
                  ))}
                </div>
                <select className="select lib-sort" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
                  <option value="recent">Recently read</option>
                  <option value="added">Recently added</option>
                  <option value="progress">Progress</option>
                  <option value="title">Title A–Z</option>
                </select>
                <label className="lib-search">
                  <Search size={15} />
                  <input ref={searchRef} placeholder="Search the desk" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQuery(''); e.currentTarget.blur() } }} />
                </label>
              </div>
            </div>

            <div className="shelf">
              {items.length === 0 && <div className="panel-empty lib-empty"><span className="hand">Nothing here yet.</span> Try another search or view.</div>}
              {items.map((item, i) => (
                <LibraryCard
                  key={`${item.itemType}-${item.id}`}
                  item={item}
                  index={i}
                  marks={keepsakes[item.id] || []}
                  jacket={jackets[item.id]}
                  opening={openingKey === `${item.itemType}-${item.id}`}
                  onOpen={() => open(item)}
                  onRename={() => rename(item)}
                  onEdit={() => setCreator({ open: true, edit: item })}
                  onToggleFinished={() => toggleFinished(item)}
                  onJacket={(j) => setJacket(item, j)}
                  onRemove={() => remove(item)}
                />
              ))}
              <button className="shelf-add" onClick={() => fileRef.current?.click()}><Plus size={22} /><span>Place a book</span></button>
            </div>
          </section>
        </>
      )}

      <footer className="lib-foot">Everything on this desk stays in this browser. Press <kbd>{MOD}</kbd> <kbd>K</kbd> for commands.</footer>

      {dragging && (
        <div className="drop-overlay">
          <div className="drop-card">
            <strong>Drop to place on the desk</strong>
            <span className="hand">PDF · EPUB · Markdown · TXT · CBZ · images</span>
          </div>
        </div>
      )}

      <Popover open={bgPop.open} anchor={bgPop.anchor} onClose={bgPop.close} align="end" title="Desk background" className="desk-pop">
        <DeskPicker desk={deskBg} onPick={setDesk} onCustom={customDesk} />
      </Popover>

      <NotebookCreator
        open={creator.open}
        editNotebook={creator.edit}
        onClose={() => setCreator({ open: false, edit: null })}
        onSaved={(id, edited) => {
          setCreator({ open: false, edit: null })
          load()
          if (!edited && id) onOpenNotebook(id)
        }}
      />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
      <ShortcutsHelp
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        sections={[
          { title: 'Desk', items: [['Command palette', [MOD, 'K']], ['Place a book', [MOD, 'O']], ['Search the library', ['/']], ['New notebook', ['N']]] },
          { title: 'Reading', items: [['Turn the page', ['→', '←']], ['Contents', ['T']], ['Search in book', [MOD, 'F']], ['Highlight selection', ['H']], ['Bookmark page', ['B']], ['Pin a note', ['N']], ['Focus mode', ['F']]] },
          { title: 'Notebooks', items: [['Insert block', ['/']], ['Heading', ['#', 'space']], ['Checklist', ['[ ]', 'space']]] },
        ]}
      />
    </div>
  )
}

function Cover({ item }) {
  return item.thumbnail
    ? <img src={item.thumbnail} alt="" loading="lazy" draggable={false} />
    : <GeneratedCover title={item.title || item.name} format={formatLabel(item.format)} seed={item.id} />
}

function KeepsakeStack({ marks, size = 30 }) {
  if (!marks.length) return null
  const shown = marks.slice(0, 2)
  return (
    <span className="keepsake-stack" aria-label={`${marks.length} bookmark${marks.length === 1 ? '' : 's'}`}>
      {shown.map((m, i) => (
        <Keepsake key={m.id} preset={bookmarkPresets.find((p) => p.id === m.flowerPreset)} imageUrl={m.imageUrl} size={size} style={{ '--i': i }} />
      ))}
      {marks.length > 2 && <span className="keepsake-count">+{marks.length - 2}</span>}
    </span>
  )
}

function ContinueCard({ book, marks, onOpen, opening }) {
  const p = progressOf({ ...book, itemType: 'book' }) || 0
  return (
    <button className={`continue-card ${opening ? 'opening' : ''}`} onClick={onOpen}>
      <span className="continue-book">
        <span className="continue-cover"><Cover item={book} /></span>
        <span className="continue-page" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => <span key={i} style={{ width: `${[92, 100, 84, 96, 70, 100, 88, 94, 60][i]}%` }} />)}
        </span>
        <KeepsakeStack marks={marks} size={38} />
      </span>
      <span className="continue-body">
        <span className="eyebrow">Continue reading</span>
        <strong>{book.name}</strong>
        <span className="continue-meta">
          {book.author ? `${book.author} · ` : ''}{book.totalPages ? `page ${book.lastPage || 1} of ${book.totalPages}` : formatLabel(book.format)}
        </span>
        <span className="continue-stats">
          <span><Timer size={13} /> {fmtDuration(book.timeSpent)} studied</span>
          {marks.length > 0 && <span>{marks.length} bookmark{marks.length === 1 ? '' : 's'}</span>}
          <span>{timeAgo(book.openedAt || book.updatedAt)}</span>
        </span>
        <span className="progress-line"><span style={{ width: `${Math.round(p * 100)}%` }} /></span>
        <span className="continue-go"><b>{Math.round(p * 100)}%</b> Keep reading <ArrowRight size={16} /></span>
      </span>
    </button>
  )
}

function LibraryCard({ item, index, marks, jacket, opening, onOpen, onRename, onEdit, onToggleFinished, onJacket, onRemove }) {
  const menu = usePopover()
  const isBook = item.itemType === 'book'
  const p = progressOf(item)
  const finished = isBook && item.finishedAt
  return (
    <article className={`shelf-card ${opening ? 'opening' : ''} ${finished ? 'is-finished' : ''}`} style={{ '--i': Math.min(index, 14) }}>
      <button className="shelf-cover-btn" onClick={onOpen} aria-label={`Open ${item.title}`}>
        {isBook ? (
          <span className="shelf-cover" style={{ '--spine': spineFor(jacket) }}><Cover item={item} /></span>
        ) : (
          <span className={`shelf-cover notebook-cover cover-${item.coverType || 'walnut'}`} style={item.coverType === 'custom' && item.coverValue ? { backgroundImage: `url(${item.coverValue})` } : undefined}>
            <span className="nb-label"><strong>{item.title}</strong><small>notebook</small></span>
            <span className="nb-band" />
          </span>
        )}
        {isBook && <KeepsakeStack marks={marks} size={34} />}
        {finished && (
          <span className="finished-seal" title={`Finished ${new Date(item.finishedAt).toLocaleDateString()}`}>
            <Check size={12} strokeWidth={3} /> Finished
          </span>
        )}
      </button>
      <div className="shelf-meta">
        <div className="shelf-title-row">
          <strong title={item.title} onDoubleClick={onRename}>{item.title}</strong>
          <button className="icon-btn sm card-menu" aria-label="More actions" onClick={menu.toggle}><MoreHorizontal /></button>
        </div>
        <span className="shelf-sub">
          <span className="format-chip">{isBook ? formatLabel(item.format) : 'Notebook'}</span>
          {isBook
            ? (finished
              ? <em className="finished-line">{new Date(item.finishedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</em>
              : <span>{Math.round((p || 0) * 100)}%{item.timeSpent ? ` · ${fmtDuration(item.timeSpent, { short: true })}` : ''}</span>)
            : <span>{item.pageCount || 1} {item.pageCount === 1 ? 'page' : 'pages'}</span>}
        </span>
        {isBook && !finished && <span className="progress-line small"><span style={{ width: `${Math.round((p || 0) * 100)}%` }} /></span>}
      </div>
      <Popover open={menu.open} anchor={menu.anchor} onClose={menu.close} align="end">
        <div className="menu" onClick={menu.close}>
          <button className="menu-item" onClick={onOpen}>{isBook ? <BookOpen /> : <NotebookPen />} Open</button>
          <button className="menu-item" onClick={onRename}><Pencil /> Rename</button>
          {!isBook && <button className="menu-item" onClick={onEdit}><FileText /> Cover & paper…</button>}
          {isBook && (
            <button className="menu-item" onClick={onToggleFinished}>
              {item.finishedAt ? <><Undo2 /> Mark as unread</> : <><CheckCircle2 /> Mark as finished</>}
            </button>
          )}
          {isBook && (
            <>
              <hr />
              <div className="popover-title">Book jacket</div>
              <div className="jacket-dots">
                {JACKETS.map((j) => (
                  <button key={j.key} className={`jacket-dot desk-${j.key} ${(jacket?.type || 'walnut') === j.key ? 'active' : ''}`} aria-label={`${j.label} jacket`} data-tip={j.label} onClick={() => onJacket({ type: j.key })} />
                ))}
              </div>
            </>
          )}
          <hr />
          <button className="menu-item danger" onClick={onRemove}><Trash2 /> Remove from desk</button>
        </div>
      </Popover>
    </article>
  )
}

/** Choose the desk: a live miniature of the desk up top, the cloths below. */
function DeskPicker({ desk, onPick, onCustom }) {
  const [hover, setHover] = useState(null)
  const shown = hover || desk
  const name = shown.type === 'custom' ? 'Your image' : JACKETS.find((j) => j.key === shown.type)?.label || 'Walnut'
  return (
    <div className="desk-picker">
      <div className={`desk-preview ${jacketClass(shown)}`} style={jacketStyle(shown)}>
        <span className="dp-card"><i /><i /><i /></span>
        <span className="dp-books"><i /><i /><i /></span>
        <span className="dp-name">{name}{hover && hover.type !== desk.type ? ' · preview' : ''}</span>
      </div>
      <div className="desk-grid" onMouseLeave={() => setHover(null)}>
        {JACKETS.map((j) => {
          const on = desk.type === j.key
          return (
            <button
              key={j.key}
              className={`desk-choice ${on ? 'active' : ''}`}
              aria-pressed={on}
              onMouseEnter={() => setHover({ type: j.key })}
              onFocus={() => setHover({ type: j.key })}
              onClick={() => onPick({ type: j.key })}
            >
              <span className={`desk-chip desk-${j.key}`}>{on && <Check size={14} />}</span>
              <span className="desk-name">{j.label}</span>
            </button>
          )
        })}
        <label className={`desk-choice ${desk.type === 'custom' ? 'active' : ''}`}>
          <span className={`desk-chip upload ${desk.type === 'custom' && desk.value ? 'has-image' : ''}`} style={desk.type === 'custom' && desk.value ? { backgroundImage: `url(${desk.value})` } : undefined}>
            {desk.type === 'custom' ? <Check size={14} /> : <ImagePlus size={15} />}
          </span>
          <span className="desk-name">{desk.type === 'custom' ? 'Change image' : 'Your image'}</span>
          <input type="file" accept="image/*" hidden onChange={(e) => { onCustom(e.target.files?.[0]); e.target.value = '' }} />
        </label>
      </div>
      <p className="desk-note">Books keep their own jacket — this is the desk they sit on.</p>
    </div>
  )
}
