import JSZip from 'jszip'
import { sanitizeHtml, htmlToText } from './sanitize'

const XLINK = 'http://www.w3.org/1999/xlink'

function dirname(path) {
  const i = path.lastIndexOf('/')
  return i === -1 ? '' : path.slice(0, i + 1)
}

function resolvePath(base, href) {
  if (!href) return ''
  if (/^[a-z]+:/i.test(href)) return href
  const parts = (href.startsWith('/') ? href.slice(1) : dirname(base) + href).split('/')
  const out = []
  for (const p of parts) {
    if (p === '..') out.pop()
    else if (p !== '.' && p !== '') out.push(p)
  }
  return decodeURIComponent(out.join('/'))
}

function parseXml(text) {
  return new DOMParser().parseFromString(text, 'application/xml')
}

function byLocalName(root, name) {
  return Array.from(root.getElementsByTagName('*')).filter((el) => el.localName === name)
}

export async function openEpub(blob) {
  const zip = await JSZip.loadAsync(blob)
  const file = (path) => zip.file(path) || zip.file(decodeURIComponent(path)) || Object.values(zip.files).find((f) => f.name.toLowerCase() === path.toLowerCase())

  const containerXml = await file('META-INF/container.xml')?.async('text')
  if (!containerXml) throw new Error('This EPUB is missing its container file.')
  const opfPath = byLocalName(parseXml(containerXml), 'rootfile')[0]?.getAttribute('full-path')
  if (!opfPath) throw new Error('Could not find the EPUB package file.')
  const opf = parseXml(await file(opfPath).async('text'))

  const meta = (name) => byLocalName(opf, name)[0]?.textContent?.trim() || ''
  const manifest = new Map()
  for (const item of byLocalName(opf, 'item')) {
    manifest.set(item.getAttribute('id'), {
      id: item.getAttribute('id'),
      href: resolvePath(opfPath, item.getAttribute('href')),
      type: item.getAttribute('media-type') || '',
      props: item.getAttribute('properties') || '',
    })
  }
  const spineEl = byLocalName(opf, 'spine')[0]
  const spine = byLocalName(opf, 'itemref')
    .map((ref) => manifest.get(ref.getAttribute('idref')))
    .filter((it) => it && /html|xml/.test(it.type))

  const pathToChapter = new Map(spine.map((it, i) => [it.href, i]))

  // --- Table of contents (EPUB 3 nav, then EPUB 2 NCX) ---
  let toc = []
  const navItem = [...manifest.values()].find((it) => it.props.split(/\s+/).includes('nav'))
  const toEntry = (title, target, children = []) => {
    const [path, anchor] = target.split('#')
    const chapter = pathToChapter.get(path)
    return { title: title || 'Untitled', chapter: chapter ?? null, anchor: anchor || null, children }
  }
  if (navItem && file(navItem.href)) {
    const navDoc = new DOMParser().parseFromString(await file(navItem.href).async('text'), 'application/xhtml+xml')
    const nav = byLocalName(navDoc, 'nav').find((n) => (n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '').includes('toc')) || byLocalName(navDoc, 'nav')[0]
    const walk = (ol) => Array.from(ol?.children || []).filter((li) => li.localName === 'li').map((li) => {
      const a = Array.from(li.children).find((c) => c.localName === 'a' || c.localName === 'span')
      const sub = Array.from(li.children).find((c) => c.localName === 'ol')
      return toEntry(a?.textContent?.trim(), resolvePath(navItem.href, a?.getAttribute('href') || ''), walk(sub))
    })
    if (nav) toc = walk(Array.from(nav.children).find((c) => c.localName === 'ol'))
  }
  if (!toc.length) {
    const ncxItem = manifest.get(spineEl?.getAttribute('toc')) || [...manifest.values()].find((it) => it.type.includes('ncx'))
    if (ncxItem && file(ncxItem.href)) {
      const ncx = parseXml(await file(ncxItem.href).async('text'))
      const walk = (parent) => Array.from(parent?.children || []).filter((c) => c.localName === 'navPoint').map((np) => {
        const label = byLocalName(np, 'text')[0]?.textContent?.trim()
        const src = byLocalName(np, 'content')[0]?.getAttribute('src') || ''
        return toEntry(label, resolvePath(ncxItem.href, src), walk(np))
      })
      toc = walk(byLocalName(ncx, 'navMap')[0])
    }
  }

  const chapterTitle = (i) => {
    const flat = []
    const visit = (list) => list.forEach((e) => { flat.push(e); visit(e.children) })
    visit(toc)
    return flat.find((e) => e.chapter === i)?.title || ''
  }

  const chapters = spine.map((it, i) => ({
    title: chapterTitle(i) || `Section ${i + 1}`,
    size: Math.max(1, file(it.href)?._data?.uncompressedSize || 2000),
  }))

  // --- Resources ---
  const urlCache = new Map()
  async function resourceUrl(path) {
    if (urlCache.has(path)) return urlCache.get(path)
    const f = file(path)
    if (!f) return ''
    const item = [...manifest.values()].find((m) => m.href === path)
    const data = await f.async('blob')
    const url = URL.createObjectURL(new Blob([data], { type: item?.type || '' }))
    urlCache.set(path, url)
    return url
  }

  const htmlCache = new Map()
  async function loadChapter(i) {
    if (htmlCache.has(i)) return htmlCache.get(i)
    const item = spine[i]
    if (!item) return { html: '' }
    const raw = await file(item.href)?.async('text') || ''
    let doc = new DOMParser().parseFromString(raw, 'application/xhtml+xml')
    if (doc.getElementsByTagName('parsererror').length) doc = new DOMParser().parseFromString(raw, 'text/html')
    const body = doc.body || byLocalName(doc, 'body')[0] || doc.documentElement

    for (const img of byLocalName(body, 'img')) {
      const src = img.getAttribute('src')
      if (src && !/^(data|blob|https?):/.test(src)) img.setAttribute('src', await resourceUrl(resolvePath(item.href, src)))
    }
    for (const image of byLocalName(body, 'image')) {
      const href = image.getAttributeNS(XLINK, 'href') || image.getAttribute('href')
      if (href) {
        const url = await resourceUrl(resolvePath(item.href, href))
        image.setAttributeNS(XLINK, 'xlink:href', url)
        image.setAttribute('href', url)
      }
    }
    for (const a of byLocalName(body, 'a')) {
      const href = a.getAttribute('href')
      if (!href) continue
      if (/^https?:|^mailto:/i.test(href)) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); continue }
      const target = href.startsWith('#') ? `${item.href}${href}` : resolvePath(item.href, href)
      const [path, anchor] = target.split('#')
      const chapter = pathToChapter.get(path)
      a.removeAttribute('href')
      if (chapter !== undefined) a.setAttribute('data-kz-href', `${chapter}#${anchor || ''}`)
    }
    const serialized = Array.from(body.childNodes).map((n) => (n.nodeType === 1 ? new XMLSerializer().serializeToString(n) : n.textContent)).join('')
    const html = sanitizeHtml(serialized)
    const result = { html }
    htmlCache.set(i, result)
    if (htmlCache.size > 12) htmlCache.delete(htmlCache.keys().next().value)
    return result
  }

  async function cover() {
    const coverItem = [...manifest.values()].find((m) => m.props.includes('cover-image'))
      || manifest.get(byLocalName(opf, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content'))
      || [...manifest.values()].find((m) => /cover/i.test(m.id + m.href) && m.type.startsWith('image/'))
    if (!coverItem || !file(coverItem.href)) return null
    const data = await file(coverItem.href).async('blob')
    return new Blob([data], { type: coverItem.type })
  }

  /** Fallback cover: the first image in the opening sections. */
  async function firstImage() {
    for (const item of spine.slice(0, 3)) {
      const raw = await file(item.href)?.async('text')
      const m = raw && raw.match(/<(?:img[^>]+src|image[^>]+(?:xlink:)?href)=["']([^"']+)["']/i)
      if (m) {
        const path = resolvePath(item.href, m[1])
        const f = file(path)
        if (f) return new Blob([await f.async('blob')], { type: [...manifest.values()].find((x) => x.href === path)?.type || 'image/jpeg' })
      }
    }
    return null
  }

  return {
    format: 'epub',
    firstImage,
    layout: 'reflow',
    title: meta('title'),
    author: meta('creator'),
    chapters,
    toc: toc.length ? toc : chapters.map((c, i) => ({ title: c.title, chapter: i, anchor: null, children: [] })),
    loadChapter,
    async getChapterText(i) { return htmlToText((await loadChapter(i)).html) },
    cover,
    destroy() { urlCache.forEach((u) => URL.revokeObjectURL(u)) },
  }
}
