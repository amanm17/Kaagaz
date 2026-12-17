/**
 * Bridges to the Kaagaz desktop app (Tauri). In a browser these fall back to
 * the web equivalents, so the same code runs in both places.
 */

export const isDesktopApp = typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__
export const isMacApp = isDesktopApp && /Mac/i.test(navigator.platform || navigator.userAgent)

let core = null
const tauri = () => (core ||= import('@tauri-apps/api/core'))

/** Save a file: a native Save dialog in the app, a download in the browser. Returns false if cancelled. */
export async function saveFile(blob, name) {
  const clean = name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Kaagaz export'
  if (isDesktopApp) {
    const { invoke } = await tauri()
    const bytes = new Uint8Array(await blob.arrayBuffer())
    return invoke('save_file', bytes, { headers: { 'x-file-name': encodeURIComponent(clean) } })
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = clean
  document.body.append(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  return true
}

/** Fullscreen the window (app) or the page (browser). */
export async function setFullscreen(on) {
  if (isDesktopApp) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    await getCurrentWindow().setFullscreen(on)
    return
  }
  try {
    if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen?.()
    if (!on && document.fullscreenElement) await document.exitFullscreen?.()
  } catch { /* not allowed here */ }
}

/** Open a web link outside the app. */
export async function openExternal(url) {
  if (isDesktopApp) {
    const { invoke } = await tauri()
    return invoke('open_external', { url })
  }
  window.open(url, '_blank', 'noopener')
}

/**
 * Books opened from Finder / Explorer ("Open With → Kaagaz", a double-click,
 * or dropping a file on the Dock icon). Calls onFiles(File[]) for each batch.
 */
export function listenForOpenedBooks(onFiles) {
  if (!isDesktopApp) return () => {}
  let stop = () => {}
  let alive = true
  const drain = async () => {
    const { invoke } = await tauri()
    const paths = await invoke('take_opened_files')
    if (!paths?.length) return
    const files = []
    for (const path of paths) {
      try {
        const buf = await invoke('read_book_file', { path })
        const name = path.split(/[\\/]/).pop()
        files.push(new File([buf], name, { type: mimeFor(name) }))
      } catch (err) {
        console.warn('Kaagaz could not open', path, err)
      }
    }
    if (alive && files.length) onFiles(files)
  }
  import('@tauri-apps/api/event').then(({ listen }) => {
    listen('kaagaz://open-files', drain).then((un) => { if (alive) stop = un; else un() })
  })
  drain()
  return () => { alive = false; stop() }
}

function mimeFor(name) {
  const ext = name.split('.').pop().toLowerCase()
  return {
    pdf: 'application/pdf', epub: 'application/epub+zip', cbz: 'application/vnd.comicbook+zip',
    md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  }[ext] || 'application/octet-stream'
}

/** Mark the page so the window chrome can make room for the traffic lights. */
export function markDesktop() {
  if (!isDesktopApp) return
  document.documentElement.classList.add('is-desktop-app')
  if (isMacApp) document.documentElement.classList.add('is-mac-app')
  // web links inside notebooks and books open in the browser, never inside the app
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]')
    if (!a) return
    const href = a.getAttribute('href')
    if (/^(https?:|mailto:)/i.test(href)) {
      e.preventDefault()
      openExternal(href)
    }
  }, true)
}
