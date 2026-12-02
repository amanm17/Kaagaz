/* Annotation helpers shared by the fixed-page and reflow readers. */

export const MARK_COLORS = [
  { key: 'amber', label: 'Amber', css: '#ffd666' },
  { key: 'rose', label: 'Rose', css: '#ff9fb6' },
  { key: 'sage', label: 'Sage', css: '#a7dca0' },
  { key: 'sky', label: 'Sky', css: '#9cc9ff' },
  { key: 'lilac', label: 'Lilac', css: '#c9b3ff' },
  { key: 'tangerine', label: 'Tangerine', css: '#ffb27a' },
]

export const UNDERLINE_STYLES = [
  { key: 'solid', label: 'Straight' },
  { key: 'wavy', label: 'Wavy' },
  { key: 'dashed', label: 'Dashed' },
  { key: 'dotted', label: 'Dotted' },
]

export function colorCss(color) {
  const found = MARK_COLORS.find((c) => c.key === color)
  if (found) return found.css
  return color || MARK_COLORS[0].css
}

/** Old builds stored 'squiggly' / 'curly' — render them as wavy. */
export function normalizeStyle(style) {
  if (style === 'squiggly' || style === 'curly') return 'wavy'
  return style || 'solid'
}

/** Merge client rects (already relative to a page box, px) into tidy line boxes. */
export function mergeLineRects(rects) {
  const sorted = rects
    .filter((r) => r.width > 0.5 && r.height > 0.5)
    .sort((a, b) => a.top - b.top || a.left - b.left)
  const lines = []
  for (const r of sorted) {
    const line = lines.find((l) => Math.abs(l.top + l.height / 2 - (r.top + r.height / 2)) < Math.max(l.height, r.height) * 0.5 && r.left <= l.left + l.width + 12)
    if (line) {
      const right = Math.max(line.left + line.width, r.left + r.width)
      const bottom = Math.max(line.top + line.height, r.top + r.height)
      line.left = Math.min(line.left, r.left)
      line.top = Math.min(line.top, r.top)
      line.width = right - line.left
      line.height = bottom - line.top
    } else {
      lines.push({ ...r })
    }
  }
  return lines
}

export function rectsForPage(range, pageEl) {
  const box = pageEl.getBoundingClientRect()
  const raw = Array.from(range.getClientRects())
    .map((r) => ({ left: r.left - box.left, top: r.top - box.top, width: r.width, height: r.height }))
    .filter((r) => r.left + r.width > 0 && r.top + r.height > 0 && r.left < box.width && r.top < box.height)
  return mergeLineRects(raw).map((r) => ({
    left: r.left / box.width,
    top: r.top / box.height,
    width: r.width / box.width,
    height: r.height / box.height,
  }))
}

/** Marks saved by the earliest builds used page pixels; convert when the page size was recorded. */
export function normRects(m) {
  if (m.normalized) return m.rects || []
  if (!m.pageWidth || !m.pageHeight) return []
  return (m.rects || []).map((r) => ({ left: r.left / m.pageWidth, top: r.top / m.pageHeight, width: r.width / m.pageWidth, height: r.height / m.pageHeight }))
}

/** Hit test normalized rects at a normalized point. */
export function markAtPoint(marks, x, y) {
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i]
    for (const r of normRects(m)) {
      const pad = m.kind === 'underline' ? 0.006 : 0
      if (x >= r.left && x <= r.left + r.width && y >= r.top - pad && y <= r.top + r.height + pad) return m
    }
  }
  return null
}

/* ---------- Text offsets inside a reflow chapter root ---------- */

function textWalker(root) {
  return document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
}

export function offsetsFromRange(root, range) {
  let start = null
  let end = null
  let pos = 0
  const walker = textWalker(root)
  let node
  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length
    if (start === null && node === range.startContainer) start = pos + range.startOffset
    if (node === range.endContainer) { end = pos + range.endOffset; break }
    pos += len
  }
  if (start === null) {
    // startContainer is an element: count up to its child offset
    const probe = document.createRange()
    probe.setStart(root, 0)
    probe.setEnd(range.startContainer, range.startOffset)
    start = probe.toString().length
  }
  if (end === null) {
    const probe = document.createRange()
    probe.setStart(root, 0)
    probe.setEnd(range.endContainer, range.endOffset)
    end = probe.toString().length
  }
  return { start, end }
}

export function rangeFromOffsets(root, start, end) {
  const range = document.createRange()
  let pos = 0
  let startSet = false
  const walker = textWalker(root)
  let node
  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length
    if (!startSet && start <= pos + len) {
      range.setStart(node, Math.max(0, start - pos))
      startSet = true
    }
    if (startSet && end <= pos + len) {
      range.setEnd(node, Math.max(0, end - pos))
      return range
    }
    pos += len
  }
  return startSet ? range : null
}

export function offsetAtPoint(root, x, y) {
  let node = null
  let offset = 0
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y)
    node = p?.offsetNode
    offset = p?.offset || 0
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y)
    node = r?.startContainer
    offset = r?.startOffset || 0
  }
  if (!node || !root.contains(node)) return null
  const probe = document.createRange()
  probe.setStart(root, 0)
  probe.setEnd(node, offset)
  return probe.toString().length
}

/** CSS Custom Highlight registry for reflow marks. */
export function supportsHighlights() {
  return typeof CSS !== 'undefined' && 'highlights' in CSS && typeof window.Highlight === 'function'
}

let styleInjected = false
export function ensureHighlightStyles() {
  if (styleInjected || !supportsHighlights()) return
  styleInjected = true
  const rules = []
  for (const c of MARK_COLORS) {
    rules.push(`::highlight(kz-hl-${c.key}) { background-color: color-mix(in srgb, ${c.css} 62%, transparent); color: inherit; }`)
    for (const s of UNDERLINE_STYLES) {
      rules.push(`::highlight(kz-ul-${s.key}-${c.key}) { text-decoration: underline ${s.key} ${c.css}; text-decoration-thickness: 2.5px; text-underline-offset: 3px; }`)
    }
  }
  rules.push('::highlight(kz-search) { background-color: color-mix(in srgb, #ff6f1e 38%, transparent); }')
  rules.push('::highlight(kz-selected) { background-color: color-mix(in srgb, #ff6f1e 22%, transparent); }')
  const el = document.createElement('style')
  el.textContent = rules.join('\n')
  document.head.append(el)
}

export function highlightName(mark) {
  const color = MARK_COLORS.some((c) => c.key === mark.color) ? mark.color : 'amber'
  return mark.kind === 'underline' ? `kz-ul-${normalizeStyle(mark.style)}-${color}` : `kz-hl-${color}`
}

export function clearKaagazHighlights() {
  if (!supportsHighlights()) return
  for (const name of Array.from(CSS.highlights.keys())) if (name.startsWith('kz-')) CSS.highlights.delete(name)
}
