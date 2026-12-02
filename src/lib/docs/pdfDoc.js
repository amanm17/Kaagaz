import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

async function resolveOutline(pdf, items = []) {
  const out = []
  for (const item of items) {
    let page = null
    try {
      const dest = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest
      if (Array.isArray(dest) && dest[0]) page = (await pdf.getPageIndex(dest[0])) + 1
    } catch { /* unresolvable destination */ }
    out.push({ title: item.title || 'Untitled', page, children: await resolveOutline(pdf, item.items || []) })
  }
  return out
}

export async function openPdf(blob) {
  const data = await blob.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ data }).promise
  const meta = await pdf.getMetadata().catch(() => null)
  const sizeCache = new Map()
  const textCache = new Map()

  async function getPageSize(n) {
    if (sizeCache.has(n)) return sizeCache.get(n)
    const page = await pdf.getPage(n)
    const vp = page.getViewport({ scale: 1 })
    const size = { width: vp.width, height: vp.height }
    sizeCache.set(n, size)
    return size
  }

  return {
    format: 'pdf',
    layout: 'fixed',
    hasTextLayer: true,
    pageCount: pdf.numPages,
    title: meta?.info?.Title || '',
    author: meta?.info?.Author || '',
    getPageSize,

    /** Render page n into canvas (+ optional text layer). Returns a cancel fn via promise. */
    async renderPage(n, { canvas, textLayer, scale }) {
      const page = await pdf.getPage(n)
      const viewport = page.getViewport({ scale })
      const dpr = Math.min(window.devicePixelRatio || 1, 3)
      canvas.width = Math.floor(viewport.width * dpr)
      canvas.height = Math.floor(viewport.height * dpr)
      canvas.style.width = `${Math.floor(viewport.width)}px`
      canvas.style.height = `${Math.floor(viewport.height)}px`
      const ctx = canvas.getContext('2d', { alpha: false })
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const task = page.render({ canvasContext: ctx, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null })
      let cancelled = false
      const done = (async () => {
        await task.promise
        if (cancelled || !textLayer) return
        textLayer.replaceChildren()
        textLayer.style.setProperty('--total-scale-factor', String(viewport.scale))
        textLayer.style.setProperty('--scale-round-x', '1px')
        textLayer.style.setProperty('--scale-round-y', '1px')
        const tl = new pdfjsLib.TextLayer({ textContentSource: page.streamTextContent(), container: textLayer, viewport })
        await tl.render()
        const end = document.createElement('div')
        end.className = 'endOfContent'
        textLayer.append(end)
      })()
      return {
        promise: done,
        cancel() { cancelled = true; try { task.cancel() } catch { /* already done */ } },
      }
    },

    async renderThumb(n, width = 160) {
      const page = await pdf.getPage(n)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: width / base.width })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      const ctx = canvas.getContext('2d', { alpha: false })
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport }).promise
      return canvas.toDataURL('image/jpeg', 0.72)
    },

    async getPageText(n) {
      if (textCache.has(n)) return textCache.get(n)
      const page = await pdf.getPage(n)
      const content = await page.getTextContent()
      let text = ''
      for (const item of content.items) {
        if (!('str' in item)) continue
        text += item.str
        text += item.hasEOL ? '\n' : ''
      }
      textCache.set(n, text)
      return text
    },

    async getOutline() {
      try {
        return await resolveOutline(pdf, (await pdf.getOutline()) || [])
      } catch {
        return []
      }
    },

    destroy() { pdf.destroy() },
  }
}
