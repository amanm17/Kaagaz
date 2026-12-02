export const FORMATS = {
  pdf: { label: 'PDF', layout: 'fixed', exts: ['pdf'], mimes: ['application/pdf'] },
  epub: { label: 'EPUB', layout: 'reflow', exts: ['epub'], mimes: ['application/epub+zip'] },
  md: { label: 'Markdown', layout: 'reflow', exts: ['md', 'markdown', 'mdown'], mimes: ['text/markdown'] },
  txt: { label: 'Text', layout: 'reflow', exts: ['txt', 'text'], mimes: ['text/plain'] },
  cbz: { label: 'Comic', layout: 'fixed', exts: ['cbz'], mimes: ['application/vnd.comicbook+zip', 'application/x-cbz'] },
  image: { label: 'Image', layout: 'fixed', exts: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'], mimes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'] },
}

export const ACCEPT = Object.values(FORMATS)
  .flatMap((f) => [...f.exts.map((e) => `.${e}`), ...f.mimes])
  .join(',')

export function detectFormat(file) {
  const name = (file?.name || '').toLowerCase()
  const ext = name.includes('.') ? name.split('.').pop() : ''
  for (const [key, f] of Object.entries(FORMATS)) if (f.exts.includes(ext)) return key
  for (const [key, f] of Object.entries(FORMATS)) if (f.mimes.includes(file?.type)) return key
  return null
}

export function stripExtension(name = '') {
  return name.replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[_]+/g, ' ').trim() || 'Untitled'
}

export async function hashFile(file) {
  const max = Math.min(file.size, 8 * 1024 * 1024)
  const head = await file.slice(0, max).arrayBuffer()
  const meta = new TextEncoder().encode(`${file.name}:${file.size}:${file.lastModified}`)
  const merged = new Uint8Array(head.byteLength + meta.byteLength)
  merged.set(new Uint8Array(head), 0)
  merged.set(meta, head.byteLength)
  const digest = await crypto.subtle.digest('SHA-256', merged)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function compressImage(file, maxSize = 720, quality = 0.82, type = 'image/webp') {
  if (!file || !String(file.type || '').startsWith('image/')) return null
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  return await new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

export async function thumbnailFromBlob(blob, width = 240) {
  try {
    const small = await compressImage(blob, width * 1.6, 0.78, 'image/jpeg')
    return small ? await blobToDataUrl(small) : null
  } catch {
    return null
  }
}

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v))
}

export function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

export function toRoman(num) {
  const map = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
  let n = Math.max(1, Math.floor(num))
  let out = ''
  for (const [v, s] of map) while (n >= v) { out += s; n -= v }
  return out
}

export function timeAgo(ts) {
  if (!ts) return ''
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24)
  if (d < 7) return `${d}d ago`
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
