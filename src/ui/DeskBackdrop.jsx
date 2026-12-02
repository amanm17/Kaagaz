import { useEffect, useRef, useState } from 'react'
import { jacketClass, jacketStyle } from '../lib/jackets'

const keyOf = (d) => `${d?.type || 'walnut'}:${d?.type === 'custom' ? (d.value || '').length + (d.value || '').slice(-24) : ''}`

/**
 * The desk surface behind a page. When it changes, the new desk fades in over
 * the old one, so switching never flashes or jumps.
 */
export default function DeskBackdrop({ desk, fixed = true }) {
  const [layers, setLayers] = useState(() => [{ id: 0, desk }])
  const seq = useRef(0)
  const current = keyOf(desk)
  useEffect(() => {
    setLayers((ls) => {
      if (keyOf(ls[ls.length - 1].desk) === current) return ls
      seq.current += 1
      return [...ls.slice(-1), { id: seq.current, desk, fresh: true }]
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current])
  useEffect(() => {
    if (layers.length < 2) return
    const t = window.setTimeout(() => setLayers((ls) => ls.slice(-1).map((l) => ({ ...l, fresh: false }))), 750)
    return () => window.clearTimeout(t)
  }, [layers])
  return (
    <div className={`desk-backdrop ${fixed ? 'is-fixed' : ''}`} aria-hidden="true">
      {layers.map((l) => (
        <div key={l.id} className={`desk-layer ${jacketClass(l.desk)} ${l.fresh ? 'fresh' : ''}`} style={jacketStyle(l.desk)} />
      ))}
    </div>
  )
}
