import { getStroke } from 'perfect-freehand'

/**
 * Kaagaz ink — handwriting kept as strokes (not recognised as text).
 *
 * A stroke is { id, t: tool, c: colour, s: size, p: [[x, y, pressure], ...], st?: straight }
 * in page units (CSS px of the unzoomed page), so it stays sharp at any zoom.
 */

export const INK_TOOLS = ['pen', 'pencil', 'highlighter', 'eraser', 'lasso']

export const INK_COLORS = [
  { key: '#1d1611', label: 'Ink black' },
  { key: '#2b3f7a', label: 'Indigo' },
  { key: '#7a1f1c', label: 'Oxblood' },
  { key: '#2f5b3b', label: 'Forest' },
  { key: '#6b4a2e', label: 'Sepia' },
  { key: '#b08a47', label: 'Brass' },
  { key: '#c2263a', label: 'Red' },
  { key: '#2f7fc1', label: 'Blue' },
]
export const HIGHLIGHT_INKS = [
  { key: '#ffd84a', label: 'Yellow' },
  { key: '#ff9fb5', label: 'Rose' },
  { key: '#9fe0a8', label: 'Mint' },
  { key: '#9fd0ff', label: 'Sky' },
  { key: '#cdb8ff', label: 'Lilac' },
  { key: '#ffb46a', label: 'Orange' },
]

export const SIZES = {
  pen: [1.6, 2.6, 4.2],
  pencil: [1.8, 3, 5],
  highlighter: [12, 18, 28],
  eraser: [10, 22, 40],
}

export const DEFAULT_INK = {
  tool: 'pen',
  fingerDraws: false,
  penAuto: true,
  pen: { color: '#1d1611', size: 2.6 },
  pencil: { color: '#3b322a', size: 3 },
  highlighter: { color: '#ffd84a', size: 18 },
  eraser: { size: 22, mode: 'stroke' },
}

let seq = 0
export const strokeId = () => `${Date.now().toString(36)}${(seq++).toString(36)}`

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d

function freehandOptions(stroke, last) {
  const pressured = !!stroke.pr
  switch (stroke.t) {
    case 'highlighter':
      return { size: stroke.s, thinning: 0, smoothing: 0.7, streamline: 0.55, simulatePressure: false, last, start: { cap: false }, end: { cap: false } }
    case 'pencil':
      return { size: stroke.s, thinning: pressured ? 0.35 : 0.15, smoothing: 0.5, streamline: 0.35, simulatePressure: !pressured, last, start: { taper: 2 }, end: { taper: 2 } }
    default:
      return { size: stroke.s, thinning: pressured ? 0.62 : 0.5, smoothing: 0.55, streamline: 0.42, simulatePressure: !pressured, last, start: { taper: pressured ? 0 : 6, cap: true }, end: { taper: pressured ? 0 : 8, cap: true } }
  }
}

/** Outline polygon → SVG path data. */
function outlineToPath(points) {
  if (!points.length) return ''
  const d = points.reduce((acc, [x0, y0], i, arr) => {
    const [x1, y1] = arr[(i + 1) % arr.length]
    acc.push(round(x0, 2), round(y0, 2), round((x0 + x1) / 2, 2), round((y0 + y1) / 2, 2))
    return acc
  }, ['M', ...points[0].map((n) => round(n, 2)), 'Q'])
  d.push('Z')
  return d.join(' ')
}

export function strokePath(stroke, last = true) {
  let pts = stroke.p
  if (pts.length === 1) pts = [pts[0], [pts[0][0] + 0.1, pts[0][1] + 0.1, pts[0][2]]]
  if (stroke.st && pts.length >= 2) {
    // straightened: resample the line so the outline stays smooth
    const [a, b] = [pts[0], pts[pts.length - 1]]
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6))
    pts = Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, 0.5])
  }
  return outlineToPath(getStroke(pts, freehandOptions(stroke, last)))
}

export function strokeBox(stroke) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of stroke.p) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y }
  const pad = stroke.s / 2 + 1
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad }
}

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay
  const l = dx * dx + dy * dy
  let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function linePoints(stroke) {
  if (!stroke.st) return stroke.p
  return [stroke.p[0], stroke.p[stroke.p.length - 1]]
}

/** Does the eraser circle at (x, y, r) touch this stroke? */
export function strokeHit(stroke, x, y, r) {
  const b = strokeBox(stroke)
  if (x < b.x0 - r || x > b.x1 + r || y < b.y0 - r || y > b.y1 + r) return false
  const pts = linePoints(stroke)
  const reach = r + stroke.s / 2
  if (pts.length === 1) return Math.hypot(pts[0][0] - x, pts[0][1] - y) <= reach
  for (let i = 1; i < pts.length; i++) if (distToSeg(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= reach) return true
  return false
}

/** Precise eraser: cut the parts of strokes inside the circle, keeping the rest. */
export function eraseAt(strokes, x, y, r, mode) {
  let changed = false
  const out = []
  for (const s of strokes) {
    if (!strokeHit(s, x, y, r)) { out.push(s); continue }
    changed = true
    if (mode === 'stroke') continue
    const pts = s.st ? resampleLine(s) : s.p
    const reach = r + s.s * 0.35
    let run = []
    const flush = () => { if (run.length > 1) out.push({ ...s, id: strokeId(), p: run, st: false }); run = [] }
    for (const pt of pts) {
      if (Math.hypot(pt[0] - x, pt[1] - y) <= reach) flush()
      else run.push(pt)
    }
    flush()
  }
  return changed ? out : strokes
}

function resampleLine(s) {
  const a = s.p[0], b = s.p[s.p.length - 1]
  const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3))
  return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, a[2] ?? 0.5])
}

export function pointInPolygon(x, y, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Strokes whose points are mostly inside the lasso. */
export function lassoSelect(strokes, poly) {
  if (poly.length < 3) return []
  return strokes.filter((s) => {
    const pts = linePoints(s)
    const inside = pts.filter(([x, y]) => pointInPolygon(x, y, poly)).length
    return inside / pts.length >= 0.5
  }).map((s) => s.id)
}

export function selectionBox(strokes, ids) {
  const sel = strokes.filter((s) => ids.includes(s.id))
  if (!sel.length) return null
  return sel.map(strokeBox).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }))
}

export function moveStrokes(strokes, ids, dx, dy) {
  return strokes.map((s) => (ids.includes(s.id) ? { ...s, p: s.p.map(([x, y, pr]) => [round(x + dx), round(y + dy), pr]) } : s))
}

/** Highlighters sit beneath the writing, like on paper. */
export function paintOrder(strokes) {
  return [...strokes.filter((s) => s.t === 'highlighter'), ...strokes.filter((s) => s.t !== 'highlighter')]
}

/** A stroke as an SVG element string (for export). */
export function strokeSvg(s) {
  const op = s.t === 'highlighter' ? 0.42 : s.t === 'pencil' ? 0.86 : 1
  const blend = s.t === 'highlighter' ? ' style="mix-blend-mode:multiply"' : ''
  return `<path d="${strokePath(s)}" fill="${s.c}" fill-opacity="${op}"${blend}/>`
}

export function inkSvg(strokes, w, h) {
  if (!strokes?.length) return ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;inset:0;pointer-events:none">${paintOrder(strokes).map(strokeSvg).join('')}</svg>`
}

/** Paint strokes to a transparent PNG, cropped square around the drawing (for drawn keepsakes). */
export async function strokesToPng(strokes, w, h, out = 320) {
  const boxes = strokes.map(strokeBox)
  let x0 = Math.min(...boxes.map((b) => b.x0)), y0 = Math.min(...boxes.map((b) => b.y0))
  let x1 = Math.max(...boxes.map((b) => b.x1)), y1 = Math.max(...boxes.map((b) => b.y1))
  const side = Math.max(x1 - x0, y1 - y0, Math.min(w, h) * 0.35) * 1.14
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  x0 = cx - side / 2; y0 = cy - side / 2
  const canvas = document.createElement('canvas')
  canvas.width = out
  canvas.height = out
  const ctx = canvas.getContext('2d')
  ctx.scale(out / side, out / side)
  ctx.translate(-x0, -y0)
  for (const s of paintOrder(strokes)) {
    ctx.globalAlpha = s.t === 'highlighter' ? 0.5 : s.t === 'pencil' ? 0.88 : 1
    ctx.globalCompositeOperation = s.t === 'highlighter' ? 'multiply' : 'source-over'
    ctx.fillStyle = s.c
    ctx.fill(new Path2D(strokePath(s)))
  }
  return await new Promise((r) => canvas.toBlob(r, 'image/png'))
}

export const compactPoint = (x, y, pr) => [round(x), round(y), round(pr, 2)]
