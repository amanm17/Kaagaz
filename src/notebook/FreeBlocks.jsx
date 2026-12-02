import { useEffect, useRef, useState } from 'react'
import { GripVertical, Trash2 } from 'lucide-react'
import { sanitizeHtml } from '../lib/docs/sanitize'

/**
 * Free-floating blocks that sit on top of a notebook page: text boxes,
 * images, and tables created by the old editor. Positions are fractions of
 * the page so they survive zoom.
 */
export default function FreeBlocks({ blocks, selectedId, onSelect, onChange, onDelete }) {
  return (
    <div className="nb-free-layer">
      {blocks.map((b) => (
        <FreeBlock key={b.id} block={b} selected={selectedId === b.id} onSelect={onSelect} onChange={onChange} onDelete={onDelete} />
      ))}
    </div>
  )
}

function FreeBlock({ block, selected, onSelect, onChange, onDelete }) {
  const ref = useRef(null)
  const editRef = useRef(null)
  const [live, setLive] = useState(null)

  // keep contentEditable uncontrolled: only write HTML when not focused
  useEffect(() => {
    const el = editRef.current
    if (!el || document.activeElement === el) return
    const html = sanitizeHtml(block.content || '')
    if (el.innerHTML !== html) el.innerHTML = html
  }, [block.content])

  function startDrag(e, mode) {
    e.preventDefault()
    e.stopPropagation()
    onSelect(block.id)
    const page = ref.current.closest('.nb-page')
    const pb = page.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY, bx: block.x, by: block.y, bw: block.width, bh: block.height }
    let latest = null
    function move(ev) {
      const dx = (ev.clientX - start.x) / pb.width
      const dy = (ev.clientY - start.y) / pb.height
      latest = mode === 'move'
        ? { x: clamp(start.bx + dx, 0, 1 - start.bw), y: clamp(start.by + dy, 0, 1 - 0.04) }
        : { width: clamp(start.bw + dx, 0.12, 1 - start.bx), height: clamp(start.bh + dy, 0.05, 1 - start.by) }
      setLive(latest)
    }
    function up() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (latest) onChange(block.id, latest)
      setLive(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const b = { ...block, ...(live || {}) }
  const style = { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.width * 100}%`, minHeight: `${b.height * 100}%` }
  const type = block.type === 'text-block' ? 'text-box' : block.type

  return (
    <div
      ref={ref}
      className={`nb-free ${type} ${selected ? 'selected' : ''} ${live ? 'dragging' : ''}`}
      style={style}
      tabIndex={-1}
      onPointerDown={() => onSelect(block.id)}
      onKeyDown={(e) => {
        if ((e.key === 'Delete' || e.key === 'Backspace') && e.target === ref.current) { e.preventDefault(); onDelete(block.id) }
      }}
    >
      <div className="nb-free-tools">
        <button className="nb-free-grip" aria-label="Drag to move" onPointerDown={(e) => startDrag(e, 'move')}><GripVertical size={14} /></button>
        <button className="nb-free-del" aria-label="Delete block" onPointerDown={(e) => e.stopPropagation()} onClick={() => onDelete(block.id)}><Trash2 size={13} /></button>
      </div>
      {type === 'image' ? (
        <img src={block.dataUrl || block.content} alt="" draggable={false} />
      ) : (
        <div
          ref={editRef}
          className="nb-free-edit"
          contentEditable
          suppressContentEditableWarning
          data-placeholder={type === 'text-box' ? 'Write here…' : ''}
          onInput={(e) => onChange(block.id, { content: e.currentTarget.innerHTML }, true)}
        />
      )}
      <span className="nb-free-resize" aria-hidden="true" onPointerDown={(e) => startDrag(e, 'resize')} />
    </div>
  )
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v))
}
