import { useEffect, useState } from 'react'
import { Copy, Search, StickyNote, Trash2, Underline, Highlighter, Check } from 'lucide-react'
import Popover from '../ui/Popover'
import { MARK_COLORS, UNDERLINE_STYLES, normalizeStyle } from './marks'

/**
 * Floating toolbar shown over a text selection (mode "new") or an existing
 * highlight (mode "edit"). Colours apply instantly; notes are typed inline.
 */
export default function SelectionMenu({ target, onClose, onCreate, onUpdate, onDelete, onSaveNote, onCopy, onSearch, existingNote = '' }) {
  const [noteOpen, setNoteOpen] = useState(false)
  const [note, setNote] = useState('')
  const [styleOpen, setStyleOpen] = useState(false)

  useEffect(() => {
    setNoteOpen(!!target?.startWithNote)
    setNote(existingNote || '')
    setStyleOpen(false)
  }, [target, existingNote])

  if (!target) return null
  const mark = target.mark
  const editing = !!mark
  const kind = mark?.kind || 'highlight'
  const activeColor = mark?.color

  function pickColor(color) {
    if (editing) onUpdate({ color })
    else onCreate({ kind: 'highlight', color })
  }

  function pickUnderline(style) {
    if (editing) onUpdate({ kind: 'underline', style })
    else onCreate({ kind: 'underline', style, color: 'tangerine' })
    setStyleOpen(false)
  }

  return (
    <Popover open anchor={target.anchor} side="top" align="center" onClose={onClose} className="sel-menu" offset={12}>
      <div className="sel-row">
        <div className="sel-swatches" role="group" aria-label="Highlight colour">
          {MARK_COLORS.map((c) => (
            <button
              key={c.key}
              className={`swatch ${activeColor === c.key ? 'active' : ''}`}
              style={{ background: c.css }}
              aria-label={`${editing ? 'Change to' : 'Highlight'} ${c.label}`}
              data-tip={c.label}
              onClick={() => pickColor(c.key)}
            >
              {activeColor === c.key && <Check size={12} />}
            </button>
          ))}
        </div>
        <span className="sel-divider" />
        {editing && kind === 'underline' ? (
          <button className="icon-btn sm" data-tip="Make highlight" aria-label="Convert to highlight" onClick={() => onUpdate({ kind: 'highlight', style: 'soft' })}><Highlighter /></button>
        ) : (
          <button className={`icon-btn sm ${styleOpen ? 'active' : ''}`} data-tip="Underline" aria-label="Underline" onClick={() => setStyleOpen((v) => !v)}><Underline /></button>
        )}
        <button className={`icon-btn sm ${noteOpen ? 'active' : ''}`} data-tip={existingNote ? 'Edit note' : 'Add note'} aria-label="Note" onClick={() => setNoteOpen((v) => !v)}><StickyNote /></button>
        {target.text && <button className="icon-btn sm" data-tip="Copy" aria-label="Copy text" onClick={() => onCopy(target.text)}><Copy /></button>}
        {target.text && onSearch && <button className="icon-btn sm" data-tip="Find in book" aria-label="Find in book" onClick={() => onSearch(target.text)}><Search /></button>}
        {editing && <button className="icon-btn sm danger-hover" data-tip="Remove" aria-label="Remove mark" onClick={onDelete}><Trash2 /></button>}
      </div>
      {(styleOpen || (editing && kind === 'underline')) && (
        <div className="sel-styles">
          {UNDERLINE_STYLES.map((s) => (
            <button key={s.key} className={`sel-style ul-${s.key} ${editing && normalizeStyle(mark.style) === s.key ? 'active' : ''}`} onClick={() => pickUnderline(s.key)}>
              <span>Aa</span>{s.label}
            </button>
          ))}
        </div>
      )}
      {noteOpen && (
        <form
          className="sel-note"
          onSubmit={(e) => { e.preventDefault(); onSaveNote(note.trim()) }}
        >
          <textarea
            className="textarea"
            autoFocus
            rows={3}
            placeholder="Write a margin note…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSaveNote(note.trim()) } }}
          />
          <div className="sel-note-actions">
            <span className="muted">⌘↵ to save</span>
            <button type="submit" className="btn small primary"><span>Save note</span></button>
          </div>
        </form>
      )}
    </Popover>
  )
}
