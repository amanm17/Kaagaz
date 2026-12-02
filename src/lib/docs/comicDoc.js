import JSZip from 'jszip'
import { naturalCompare } from '../files'

const IMAGE_RE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i

function imageSize(url) {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth || 800, height: img.naturalHeight || 1200 })
    img.onerror = () => resolve({ width: 800, height: 1200 })
    img.src = url
  })
}

/** Image-backed fixed layout: CBZ archives (one image per page) or a single image. */
async function openImagePages(entries, format, title = '') {
  const urls = new Map()
  const sizes = new Map()

  async function url(n) {
    if (urls.has(n)) return urls.get(n)
    const blob = await entries[n - 1].blob()
    const u = URL.createObjectURL(blob)
    urls.set(n, u)
    return u
  }

  async function getPageSize(n) {
    if (sizes.has(n)) return sizes.get(n)
    const size = await imageSize(await url(n))
    sizes.set(n, size)
    return size
  }

  return {
    format,
    layout: 'fixed',
    hasTextLayer: false,
    pageCount: entries.length,
    title,
    author: '',
    getPageSize,
    getPageUrl: url,
    async renderPage(n, { image }) {
      const u = await url(n)
      image.src = u
      return { promise: image.decode().catch(() => {}), cancel() {} }
    },
    async renderThumb(n) { return url(n) },
    async getPageText() { return '' },
    async getOutline() { return [] },
    async cover() { return entries[0] ? entries[0].blob() : null },
    destroy() { urls.forEach((u) => URL.revokeObjectURL(u)) },
  }
}

export async function openComic(blob) {
  const zip = await JSZip.loadAsync(blob)
  const files = Object.values(zip.files)
    .filter((f) => !f.dir && IMAGE_RE.test(f.name) && !/(^|\/)(__MACOSX|\.)/.test(f.name))
    .sort((a, b) => naturalCompare(a.name, b.name))
  if (!files.length) throw new Error('This comic archive has no images inside.')
  const entries = files.map((f) => ({ blob: () => f.async('blob').then((b) => new Blob([b], { type: mimeFor(f.name) })) }))
  return openImagePages(entries, 'cbz')
}

export async function openImage(blob) {
  return openImagePages([{ blob: async () => blob }], 'image')
}

function mimeFor(name) {
  const ext = name.split('.').pop().toLowerCase()
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp' }[ext] || 'application/octet-stream'
}
