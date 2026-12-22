import { useId } from 'react'
import { PAGE, FLAP, K, K_TRANSFORM, WORD, GLYPH_SCALE, BASELINE, LOCKUP_VIEW } from './mark'

/** The Kaagaz lockup: the dog-ear page carries the K, and "aagaz" runs on from it. */
export default function Lockup({ className = '', ink = '#f6e8c8', title = 'Kaagaz' }) {
  const id = useId().replace(/:/g, '')
  const v = LOCKUP_VIEW
  return (
    <svg className={`kz-lockup ${className}`} viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`} role="img" aria-label={title}>
      <defs>
        <linearGradient id={`p${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fbf3df" /><stop offset="1" stopColor="#e3cfa4" /></linearGradient>
        <linearGradient id={`f${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e2cb9b" /><stop offset="1" stopColor="#c9ad78" /></linearGradient>
      </defs>
      <path d={PAGE} fill={`url(#p${id})`} />
      <path d={K} transform={K_TRANSFORM} fill="#21170f" />
      <path d={FLAP} fill={`url(#f${id})`} />
      {WORD.map((g, i) => <path key={i} className="lk-word" d={g.d} transform={`translate(${g.x} ${BASELINE}) scale(${GLYPH_SCALE} ${-GLYPH_SCALE})`} fill={ink} />)}
    </svg>
  )
}
