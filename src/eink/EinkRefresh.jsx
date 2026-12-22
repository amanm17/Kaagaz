import { useEffect, useState } from 'react'

/** Draws the e-ink refresh flash over everything whenever something asks for one. */
export default function EinkRefresh() {
  const [flash, setFlash] = useState(null)
  useEffect(() => {
    let t
    const on = (e) => {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && e.detail !== 'switch') return
      setFlash({ kind: e.detail, key: Date.now() })
      clearTimeout(t)
      t = setTimeout(() => setFlash(null), e.detail === 'partial' ? 160 : 420)
    }
    window.addEventListener('kz-eink-refresh', on)
    return () => { window.removeEventListener('kz-eink-refresh', on); clearTimeout(t) }
  }, [])
  if (!flash) return null
  return <div key={flash.key} className={`eink-flash ${flash.kind}`} aria-hidden="true" />
}
