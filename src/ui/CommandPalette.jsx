import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, CornerDownLeft } from 'lucide-react'
import { Modal } from './feedback'

/**
 * commands: [{ id, label, group, icon: Component, hint, run, keywords }]
 */
export default function CommandPalette({ open, onClose, commands }) {
  const [q, setQ] = useState('')
  const [index, setIndex] = useState(0)
  const listRef = useRef(null)

  useEffect(() => { if (open) { setQ(''); setIndex(0) } }, [open])

  const results = useMemo(() => {
    const term = q.trim().toLowerCase()
    const list = commands.filter((c) => !c.hidden)
    if (!term) return list
    return list
      .map((c) => {
        const hay = `${c.label} ${c.group || ''} ${c.keywords || ''}`.toLowerCase()
        const i = hay.indexOf(term)
        const words = term.split(/\s+/).every((w) => hay.includes(w))
        return { c, score: i === 0 ? 0 : i > 0 ? 1 : words ? 2 : 9 }
      })
      .filter((r) => r.score < 9)
      .sort((a, b) => a.score - b.score)
      .map((r) => r.c)
  }, [q, commands])

  useEffect(() => { setIndex(0) }, [q])
  useEffect(() => {
    listRef.current?.querySelector('.focused')?.scrollIntoView({ block: 'nearest' })
  }, [index])

  if (!open) return null

  function run(cmd) {
    onClose()
    window.setTimeout(() => cmd.run(), 10)
  }

  let lastGroup = null
  return (
    <Modal onClose={onClose} className="palette-modal">
      <div className="palette" role="combobox" aria-expanded="true">
        <div className="palette-input">
          <Search />
          <input
            autoFocus
            value={q}
            placeholder="Type a command or search…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(results.length - 1, i + 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)) }
              if (e.key === 'Enter' && results[index]) { e.preventDefault(); run(results[index]) }
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div className="palette-list menu" ref={listRef} role="listbox">
          {results.length === 0 && <div className="panel-empty">No matching commands.</div>}
          {results.map((cmd, i) => {
            const header = cmd.group && cmd.group !== lastGroup ? cmd.group : null
            lastGroup = cmd.group
            const Icon = cmd.icon
            return (
              <div key={cmd.id}>
                {header && <div className="palette-group">{header}</div>}
                <button
                  className={`menu-item ${i === index ? 'focused' : ''}`}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => run(cmd)}
                  role="option"
                  aria-selected={i === index}
                >
                  {Icon && <Icon />}
                  <span>{cmd.label}</span>
                  {cmd.hint ? <span className="hint">{cmd.hint}</span> : i === index ? <CornerDownLeft className="hint" /> : null}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </Modal>
  )
}

export function ShortcutsHelp({ open, onClose, sections }) {
  if (!open) return null
  return (
    <Modal onClose={onClose} wide>
      <h2>Keyboard shortcuts</h2>
      <p>Press <kbd>?</kbd> any time to see this list.</p>
      <div className="shortcut-grid">
        {sections.map((s) => (
          <FragmentGroup key={s.title} section={s} />
        ))}
      </div>
      <div className="modal-actions">
        <button className="btn small primary" onClick={onClose}><span>Got it</span></button>
      </div>
    </Modal>
  )
}

function FragmentGroup({ section }) {
  return (
    <>
      <h3>{section.title}</h3>
      {section.items.map(([label, keys]) => (
        <RowPair key={label} label={label} keys={keys} />
      ))}
    </>
  )
}

function RowPair({ label, keys }) {
  return (
    <>
      <span className="sc-label">{label}</span>
      <span className="sc-keys">{keys.map((k) => <kbd key={k}>{k}</kbd>)}</span>
    </>
  )
}
