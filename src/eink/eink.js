import { useEffect, useState } from 'react'

/** E-ink display mode: 'off' (walnut), 'mono' (black ink on grey paper) or 'color' (Kaleido-style colour ink). */
export const EINK_MODES = ['off', 'mono', 'color']
const KEY = 'kz-eink'
const DARK_KEY = 'kz-eink-dark'

export function getEink() {
  const m = document.documentElement.dataset.eink
  return m === 'mono' || m === 'color' ? m : 'off'
}

/** A full refresh: the whole screen inverts black, then white, then draws, the way an e-ink panel clears ghosting. */
export function einkRefresh(kind = 'full') {
  if (getEink() === 'off' && kind !== 'switch') return
  window.dispatchEvent(new CustomEvent('kz-eink-refresh', { detail: kind }))
}

export function setEink(mode) {
  const next = EINK_MODES.includes(mode) ? mode : 'off'
  if (next === getEink()) return
  einkRefresh('switch')
  // the new look appears under the black frame of the refresh, not before it
  window.setTimeout(() => {
    if (next === 'off') delete document.documentElement.dataset.eink
    else document.documentElement.dataset.eink = next
    try { localStorage.setItem(KEY, next) } catch { /* storage blocked */ }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'off' ? '#1b0f0a' : '#e6e4dd')
    window.dispatchEvent(new CustomEvent('kz-eink', { detail: next }))
  }, 60)
}

export function useEink() {
  const [mode, setMode] = useState(getEink)
  useEffect(() => {
    const on = (e) => setMode(e.detail)
    window.addEventListener('kz-eink', on)
    return () => window.removeEventListener('kz-eink', on)
  }, [])
  return [mode, setEink]
}

export function getEinkDark() { return document.documentElement.dataset.einkDark === '1' }

/** Dark e-ink: light ink on a black panel. Remembered separately, so it comes back for both Ink and Colour. */
export function setEinkDark(on) {
  if (on === getEinkDark()) return
  einkRefresh('switch')
  window.setTimeout(() => {
    if (on) document.documentElement.dataset.einkDark = '1'
    else delete document.documentElement.dataset.einkDark
    try { localStorage.setItem(DARK_KEY, on ? '1' : '0') } catch { /* storage blocked */ }
    if (getEink() !== 'off') document.querySelector('meta[name="theme-color"]')?.setAttribute('content', on ? '#0c0c0c' : '#e6e4dd')
    window.dispatchEvent(new CustomEvent('kz-eink-dark', { detail: on }))
  }, 60)
}

export function useEinkDark() {
  const [dark, setDark] = useState(getEinkDark)
  useEffect(() => {
    const on = (e) => setDark(e.detail)
    window.addEventListener('kz-eink-dark', on)
    return () => window.removeEventListener('kz-eink-dark', on)
  }, [])
  return [dark, setEinkDark]
}

/** ⇧E steps Lamplight → E-ink → Colour e-ink, anywhere in the app. */
export function installEinkHotkey() {
  const on = (e) => {
    if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 'e') return
    const t = e.target
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
    e.preventDefault()
    setEink(EINK_MODES[(EINK_MODES.indexOf(getEink()) + 1) % EINK_MODES.length])
  }
  window.addEventListener('keydown', on)
  return () => window.removeEventListener('keydown', on)
}
