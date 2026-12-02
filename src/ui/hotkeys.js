import { useEffect, useRef } from 'react'

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
export const MOD = isMac ? '⌘' : 'Ctrl'

export function isTyping(target = document.activeElement) {
  if (!target) return false
  const tag = target.tagName?.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable
}

/**
 * Keyboard shortcuts. Keys like 'mod+k', 'shift+mod+z', 'arrowright', '?'.
 * Handlers marked { allowInInputs: true } also fire while typing.
 */
const MOD_ORDER = ['mod', 'alt', 'shift']
function canonical(combo) {
  if (combo === '+') return '+'
  const parts = combo.toLowerCase().split('+')
  const key = combo.endsWith('++') ? '+' : parts.pop()
  const mods = MOD_ORDER.filter((m) => parts.includes(m))
  return [...mods, key].join('+')
}

export function useHotkeys(map, deps = []) {
  const ref = useRef(map)
  ref.current = Object.fromEntries(Object.entries(map).map(([k, v]) => [canonical(k), v]))
  useEffect(() => {
    function onKey(e) {
      if (e.defaultPrevented) return
      const parts = []
      if (e.metaKey || e.ctrlKey) parts.push('mod')
      if (e.altKey) parts.push('alt')
      // Shift only counts for named keys and letter chords; '?' or '+' already imply it
      if (e.shiftKey && (e.key.length > 1 || ((e.metaKey || e.ctrlKey) && /^[a-z]$/i.test(e.key)))) parts.push('shift')
      parts.push(e.key === ' ' ? ' ' : e.key.toLowerCase())
      const combo = parts.join('+')
      const entry = ref.current[combo]
      if (!entry) return
      const fn = typeof entry === 'function' ? entry : entry.handler
      const allow = typeof entry === 'object' && entry.allowInInputs
      if (!allow && isTyping(e.target)) return
      const result = fn(e)
      if (result !== false) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}
