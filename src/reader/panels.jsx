import { useEffect, useMemo, useRef, useState } from 'react'
import { X, Search, ChevronRight, Download, Trash2, StickyNote, Bookmark, Highlighter, ImagePlus, CornerDownRight } from 'lucide-react'
import Popover, { usePopover } from '../ui/Popover'
import { BookmarkArt, bookmarkPresets, Keepsake } from '../data/botanicals.jsx'
import { BookmarkPicker, KEEPSAKE_GROUPS } from './controls'
import { colorCss, normalizeStyle } from './marks'

function Panel({ open, side = 'right', title, onClose, children, tabs, className = '' }) {
  return (
    <aside className={`side-panel ${side} ${open ? 'open' : ''} ${className}`} aria-hidden={!open} inert={!open}>
      <div className="panel-head">
        <h2>{title}</h2>
        <button className="icon-btn" aria-label="Close panel" onClick={onClose}><X /></button>
      </div>
      {tabs && <div className="panel-tabs">{tabs}</div>}
      <div className="panel-body">{children}</div>
    </aside>
  )
}

/* ------------------------------------------------------------------ */
/* Contents: table of contents + page thumbnails                        */
/* ------------------------------------------------------------------ */

export function ContentsPanel({ open, onClose, doc, toc, currentPage, currentChapter, bookmarks, onJumpPage, onJumpChapter }) {
  const fixed = doc?.layout === 'fixed'
  const [tab, setTab] = useState('toc')
  const hasToc = toc && toc.length > 0
  useEffect(() => { if (open && !hasToc && fixed) setTab('pages') }, [open, hasToc, fixed])

  return (
    <Panel
      open={open}
      side="left"
      title="Contents"
      onClose={onClose}
      tabs={fixed && (
        <div className="segmented full">
          <button className={tab === 'toc' ? 'active' : ''} onClick={() => setTab('toc')}>Chapters</button>
          <button className={tab === 'pages' ? 'active' : ''} onClick={() => setTab('pages')}>Pages</button>
        </div>
      )}
    >
      {(!fixed || tab === 'toc') && (
        hasToc ? (
          <TocList items={toc} fixed={fixed} currentPage={currentPage} currentChapter={currentChapter} onJumpPage={onJumpPage} onJumpChapter={onJumpChapter} />
        ) : (
          <div className="panel-empty"><span className="hand">no chapters listed</span>This book doesn't include a table of contents{fixed ? ' — try the Pages tab.' : '.'}</div>
        )
      )}
      {fixed && tab === 'pages' && open && (
        <ThumbGrid doc={doc} currentPage={currentPage} bookmarks={bookmarks} onJump={onJumpPage} />
      )}
    </Panel>
  )
}

function TocList({ items, depth = 0, fixed, currentPage, currentChapter, onJumpPage, onJumpChapter }) {
  return (
    <ul className={`toc-list depth-${depth}`}>
      {items.map((item, i) => {
        const active = fixed ? false : item.chapter === currentChapter && !item.anchor
        const target = fixed ? item.page : item.chapter
        return (
          <li key={`${item.title}-${i}`}>
            <button
              className={`toc-item ${active ? 'active' : ''}`}
              disabled={target == null}
              onClick={() => (fixed ? onJumpPage(item.page) : onJumpChapter(item.chapter, item.anchor))}
            >
              <span>{item.title}</span>
              {fixed && item.page && <span className="numeral">{item.page}</span>}
            </button>
            {item.children?.length > 0 && (
              <TocList items={item.children} depth={depth + 1} fixed={fixed} currentPage={currentPage} currentChapter={currentChapter} onJumpPage={onJumpPage} onJumpChapter={onJumpChapter} />
            )}
          </li>
        )
      })}
    </ul>
  )
}

function ThumbGrid({ doc, currentPage, bookmarks, onJump }) {
  const pages = useMemo(() => Array.from({ length: doc.pageCount }, (_, i) => i + 1), [doc])
  const ref = useRef(null)
  useEffect(() => {
    ref.current?.querySelector('.thumb.current')?.scrollIntoView({ block: 'center' })
  }, [])
  return (
    <div className="thumb-grid" ref={ref}>
      {pages.map((p) => (
        <Thumb key={p} doc={doc} page={p} current={p === currentPage} keepsake={bookmarks.find((b) => b.page === p)} onClick={() => onJump(p)} />
      ))}
    </div>
  )
}

function Thumb({ doc, page, current, keepsake, onClick }) {
  const ref = useRef(null)
  const [src, setSrc] = useState(null)
  useEffect(() => {
    const el = ref.current
    let alive = true
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        io.disconnect()
        doc.renderThumb(page, 150).then((u) => { if (alive) setSrc(u) }).catch(() => {})
      }
    }, { rootMargin: '200px' })
    io.observe(el)
    return () => { alive = false; io.disconnect() }
  }, [doc, page])
  return (
    <button ref={ref} className={`thumb ${current ? 'current' : ''}`} onClick={onClick} aria-label={`Page ${page}`}>
      <span className="thumb-img">{src ? <img src={src} alt="" /> : <span className="skeleton" />}</span>
      {keepsake && <Keepsake className="thumb-keepsake" preset={keepsake.flowerPreset} imageUrl={keepsake.imageUrl} size={26} />}
      <span className="thumb-num">{page}</span>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

export function SearchPanel({ open, onClose, doc, initialQuery, onResult, onQueryChange }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const [status, setStatus] = useState('idle')
  const [progress, setProgress] = useState(0)
  const inputRef = useRef(null)
  const runRef = useRef(0)

  useEffect(() => { if (open) window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 60) }, [open])
  useEffect(() => { if (initialQuery) { setQ(initialQuery); run(initialQuery) } }, [initialQuery]) // eslint-disable-line react-hooks/exhaustive-deps

  async function run(term = q) {
    const query = term.trim()
    const id = ++runRef.current
    onQueryChange?.(query)
    if (query.length < 2) { setResults([]); setStatus('idle'); return }
    setStatus('searching')
    setResults([])
    const lower = query.toLowerCase()
    const found = []
    const units = doc.layout === 'fixed' ? doc.pageCount : doc.chapters.length
    for (let u = 0; u < units; u++) {
      if (id !== runRef.current) return
      const text = doc.layout === 'fixed' ? await doc.getPageText(u + 1) : await doc.getChapterText(u)
      const hay = text.toLowerCase()
      let idx = hay.indexOf(lower)
      let perUnit = 0
      while (idx !== -1 && perUnit < 30) {
        const from = Math.max(0, idx - 50)
        const to = Math.min(text.length, idx + query.length + 70)
        found.push({
          unit: u,
          offset: idx,
          length: query.length,
          before: (from > 0 ? '…' : '') + text.slice(from, idx).replace(/\s+/g, ' '),
          match: text.slice(idx, idx + query.length),
          after: text.slice(idx + query.length, to).replace(/\s+/g, ' ') + (to < text.length ? '…' : ''),
        })
        perUnit += 1
        idx = hay.indexOf(lower, idx + query.length)
      }
      if (u % 4 === 0 || u === units - 1) {
        setProgress((u + 1) / units)
        setResults([...found])
        await new Promise((r) => setTimeout(r, 0))
      }
      if (found.length > 500) break
    }
    if (id !== runRef.current) return
    setResults(found)
    setStatus('done')
  }

  const unitLabel = (u) => (doc?.layout === 'fixed' ? `Page ${u + 1}` : doc?.chapters?.[u]?.title || `Section ${u + 1}`)

  return (
    <Panel open={open} title="Search" onClose={onClose}>
      <form className="search-box" onSubmit={(e) => { e.preventDefault(); run() }}>
        <Search size={17} />
        <input ref={inputRef} value={q} placeholder="Find words in this book…" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (q) { setQ(''); run('') } else onClose() } }} />
        {status === 'searching' && <span className="search-progress" style={{ '--p': progress }} />}
      </form>
      {doc?.format && doc.format !== 'pdf' && doc.layout === 'fixed' && (
        <div className="panel-empty">Image pages don't contain searchable text.</div>
      )}
      {status !== 'idle' && (
        <p className="muted search-count">
          {status === 'searching' ? `Searching… ${results.length} found` : `${results.length}${results.length > 500 ? '+' : ''} ${results.length === 1 ? 'match' : 'matches'}`}
        </p>
      )}
      {status === 'done' && results.length === 0 && <div className="panel-empty"><span className="hand">not a trace</span>Try fewer or different words.</div>}
      <div className="ruled-list">
        {results.map((r, i) => (
          <button key={`${r.unit}-${r.offset}-${i}`} className="ruled-row search-hit" onClick={() => onResult(r)}>
            <span className="search-snippet">{r.before}<mark>{r.match}</mark>{r.after}</span>
            <span className="numeral">{unitLabel(r.unit)}</span>
          </button>
        ))}
      </div>
    </Panel>
  )
}

/* ------------------------------------------------------------------ */
/* Marks: highlights, notes, bookmarks                                 */
/* ------------------------------------------------------------------ */

export function MarksPanel({
  open, onClose, tab, setTab, marks, notes, bookmarks, locationLabel, currentLabel,
  onJumpMark, onJumpNote, onJumpBookmark, onDeleteMark, onDeleteNote, onDeleteBookmark, onAddPageNote,
  onUpdateBookmark, onExport,
}) {
  const [draft, setDraft] = useState('')
  const noteFor = (markId) => notes.find((n) => n.highlightId === markId)
  const looseNotes = notes.filter((n) => !n.highlightId)
  const counts = { highlights: marks.length, notes: looseNotes.length, bookmarks: bookmarks.length }

  return (
    <Panel
      open={open}
      title="Marginalia"
      onClose={onClose}
      tabs={(
        <div className="panel-tabbar">
          <div className="segmented full">
            {[['highlights', Highlighter, 'Highlights'], ['notes', StickyNote, 'Notes'], ['bookmarks', Bookmark, 'Bookmarks']].map(([k, Icon, l]) => (
              <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}><Icon />{l}<span className="count">{counts[k]}</span></button>
            ))}
          </div>
          <button className="icon-btn sm" data-tip="Export as Markdown" data-tip-side="left" aria-label="Export annotations" onClick={onExport}><Download /></button>
        </div>
      )}
    >
      {tab === 'highlights' && (
        marks.length === 0 ? (
          <div className="panel-empty"><span className="hand">a clean page</span>Select any text and pick a colour to highlight it.</div>
        ) : (
          <div className="mark-list">
            {marks.map((m) => {
              const n = noteFor(m.id)
              return (
                <article key={m.id} className="mark-item" style={{ '--mark': colorCss(m.color) }}>
                  <button className="mark-quote" onClick={() => onJumpMark(m)}>
                    <span className={`mark-bar ${m.kind === 'underline' ? `ul ul-${normalizeStyle(m.style)}` : ''}`} />
                    <q>{m.area ? 'Marked area' : m.text}</q>
                  </button>
                  {n && <p className="mark-note"><CornerDownRight size={14} /> {n.content}</p>}
                  <div className="mark-foot">
                    <span className="muted">{locationLabel(m)}</span>
                    <button className="icon-btn sm" aria-label="Delete highlight" data-tip="Delete" onClick={() => onDeleteMark(m)}><Trash2 /></button>
                  </div>
                </article>
              )
            })}
          </div>
        )
      )}

      {tab === 'notes' && (
        <>
          <form className="note-composer" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { onAddPageNote(draft.trim()); setDraft('') } }}>
            <textarea className="textarea" rows={3} placeholder={`A note for ${currentLabel}…`} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.form.requestSubmit() } }} />
            <div className="sel-note-actions">
              <span className="muted">Pin notes onto a page with <kbd>N</kbd></span>
              <button className="btn small primary" disabled={!draft.trim()}><span>Add note</span></button>
            </div>
          </form>
          {looseNotes.length === 0 ? (
            <div className="panel-empty"><span className="hand">nothing scribbled yet</span>Notes stay on this device only.</div>
          ) : (
            <div className="mark-list">
              {looseNotes.map((n) => (
                <article key={n.id} className={`mark-item note note-${n.color || 'amber'}`}>
                  <button className="mark-quote" onClick={() => onJumpNote(n)}>
                    <StickyNote size={15} className="note-icon" />
                    <p>{n.content}</p>
                  </button>
                  <div className="mark-foot">
                    <span className="muted">{locationLabel(n)}{n.kind === 'inpage' ? ' · pinned' : ''}</span>
                    <button className="icon-btn sm" aria-label="Delete note" data-tip="Delete" onClick={() => onDeleteNote(n)}><Trash2 /></button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'bookmarks' && (
        bookmarks.length === 0 ? (
          <div className="panel-empty"><span className="hand">no pressed keepsakes yet</span>Press <kbd>B</kbd> to tuck a flower, leaf, animal or pattern between these pages.</div>
        ) : (
          <div className="bookmark-list">
            {[...KEEPSAKE_GROUPS, 'Custom images'].map((g) => {
              const list = bookmarks.filter((b) => (b.imageUrl ? 'Custom images' : bookmarkPresets.find((p) => p.id === b.flowerPreset)?.category || 'Pressed flowers') === g)
              if (!list.length) return null
              return (
                <section key={g} className="bookmark-group">
                  <h4>{g === 'Custom images' ? 'Your keepsakes' : g}<span>{list.length}</span></h4>
                  {list.map((b) => (
                    <BookmarkRow key={b.id} b={b} label={locationLabel(b)} onJump={() => onJumpBookmark(b)} onDelete={() => onDeleteBookmark(b)} onUpdate={(patch, image) => onUpdateBookmark(b, patch, image)} />
                  ))}
                </section>
              )
            })}
          </div>
        )
      )}
    </Panel>
  )
}

function BookmarkRow({ b, label, onJump, onDelete, onUpdate }) {
  const picker = usePopover()
  const preset = bookmarkPresets.find((p) => p.id === b.flowerPreset)
  return (
    <article className="bookmark-item">
      <button className="bookmark-art-btn" onClick={picker.toggle} data-tip="Change keepsake" aria-label="Change keepsake">
        <Keepsake preset={preset} imageUrl={b.imageUrl} size={50} />
      </button>
      <button className="bookmark-body" onClick={onJump}>
        <strong className="bookmark-title">{b.title}</strong>
        {b.note && <span className="bookmark-note">{b.note}</span>}
        <span className="muted">{label}{b.imageUrl ? ' · your keepsake' : preset ? ` · ${preset.name}` : ''}</span>
      </button>
      <button className="icon-btn sm" data-tip="Remove" aria-label="Remove bookmark" onClick={onDelete}><Trash2 /></button>
      <Popover open={picker.open} anchor={picker.anchor} onClose={picker.close} side="left" title="Keepsake" className="bm-pop">
        <BookmarkPicker
          initial={b}
          imageUrl={b.imageUrl}
          saveLabel="Save"
          onSave={({ presetId, title, note, image, custom, ink }) => {
            const p = bookmarkPresets.find((x) => x.id === presetId)
            const patch = { title: title.trim() || b.title, note }
            if (!custom && p) Object.assign(patch, { flowerPreset: p.id, category: p.category, type: p.category })
            if (custom && image) Object.assign(patch, { category: 'Custom images', type: ink?.length ? 'drawn' : 'custom-image', ink: ink?.length ? ink : null })
            if (!custom) patch.ink = null
            onUpdate(patch, custom ? image : null)
            picker.close()
          }}
        />
      </Popover>
    </article>
  )
}
