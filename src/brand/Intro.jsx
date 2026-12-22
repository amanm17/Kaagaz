import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PAGE, FULL_PAGE, CORNER, K, K_TRANSFORM, WORD, WORD_END, BASELINE, GLYPH_SCALE, LOCKUP_VIEW as V, PAGE_TO_CENTRE, PAGE_CENTRE_X, PAGE_EDGE, FLIP_PAGES } from './mark'

// top of the stack first: K, a, a, g, a, z — then the page underneath is K again
const FLIP = [...FLIP_PAGES].reverse().concat([{ d: K, t: K_TRANSFORM }])
import './intro.css'

const SEEN = 'kz-intro-seen'
// specks of paper dust in the lamp light: [x%, y%, size px]
const DUST = [[14, 62, 3], [22, 38, 2], [31, 70, 4], [38, 30, 2], [44, 66, 3], [52, 34, 2], [58, 72, 3], [63, 28, 4], [69, 60, 2], [74, 40, 3], [80, 68, 2], [86, 34, 3], [26, 52, 2], [76, 52, 2]]

/** Play the opening once per session (each app launch, each new browser tab). */
export function shouldPlayIntro() {
  try { return !sessionStorage.getItem(SEEN) } catch { return true }
}

/**
 * The opening title: a flip chart rises and its pages flick over fast, one
 * letter each (K a a g a z), landing back on K. The corner folds down, the
 * page slides aside and "aagaz" flows out of it, "by Aman" signs it off, and
 * the whole title lifts away like a turned page onto the desk.
 */
export default function Intro({ onDone, onLeave }) {
  const [phase, setPhase] = useState('wait') // wait → play → leave
  const root = useRef(null)
  const timers = useRef([])
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const finish = useCallback(() => {
    try { sessionStorage.setItem(SEEN, '1') } catch { /* private mode */ }
    onDone?.()
  }, [onDone])

  const leave = useCallback(() => {
    timers.current.forEach(clearTimeout)
    setPhase((p) => {
      // tell the app after this render, not during it
      if (p !== 'leave') queueMicrotask(() => onLeave?.())
      return 'leave'
    })
    timers.current = [window.setTimeout(finish, reduced ? 350 : 900)]
  }, [finish, reduced, onLeave])

  // everything is drawn as shapes, so there are no fonts to wait for; one frame lets the page paint first
  useLayoutEffect(() => {
    const r = requestAnimationFrame(() => setPhase('play'))
    return () => cancelAnimationFrame(r)
  }, [])

  useEffect(() => {
    if (phase !== 'play') return
    timers.current = [window.setTimeout(leave, reduced ? 1700 : 4300)]
    return () => timers.current.forEach(clearTimeout)
  }, [phase, leave, reduced])

  useEffect(() => {
    const skip = () => leave()
    window.addEventListener('keydown', skip)
    return () => window.removeEventListener('keydown', skip)
  }, [leave])

  return (
    <div
      ref={root}
      className={`kz-intro phase-${phase} ${reduced ? 'reduced' : ''}`}
      onPointerDown={leave}
      role="presentation"
      aria-label="Kaagaz by Aman"
    >
      <div className="kz-intro-glow" />
      <div className="kz-intro-dust" aria-hidden="true">
        {DUST.map(([x, y, s], i) => <i key={i} style={{ '--i': i, left: `${x}%`, top: `${y}%`, width: s, height: s }} />)}
      </div>
      <svg className="kz-intro-lockup" viewBox={`${V.x} ${V.y - 20} ${V.w} ${V.h + 80}`} style={{ '--shift': `${PAGE_TO_CENTRE}px` }} aria-hidden="true">
        <defs>
          <linearGradient id="kzi-paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fbf3df" /><stop offset="1" stopColor="#e3cfa4" /></linearGradient>
          <linearGradient id="kzi-paper2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f7ecd2" /><stop offset="1" stopColor="#dcc597" /></linearGradient>
          <linearGradient id="kzi-shine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff6dc" stopOpacity=".75" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
          <clipPath id="kzi-clip"><path d={FULL_PAGE} /></clipPath>
          <clipPath id="kzi-wordclip"><rect x={PAGE_EDGE + 1} y="0" width="2000" height="1000" /></clipPath>
          <filter id="kzi-shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="16" stdDeviation="18" floodColor="#000" floodOpacity=".55" /></filter>
        </defs>

        {/* the rest of the name waits under the page, then flows out of it */}
        <g clipPath="url(#kzi-wordclip)">
          <g className="kzi-word" style={{ '--from': `${PAGE_EDGE - WORD_END - 8}px` }}>
            {WORD.map((g, i) => (
              <path key={i} className="kzi-letter" style={{ '--i': i }} d={g.d} transform={`translate(${g.x} ${BASELINE}) scale(${GLYPH_SCALE} ${-GLYPH_SCALE})`} />
            ))}
          </g>
        </g>

        <g className="kzi-pagegroup">
          <g className="kzi-pagelift">
            <circle className="kzi-ring" cx={PAGE_CENTRE_X} cy="257" r="190" />
            {/* the page it lands on: K, then its corner folds down */}
            <path className="kzi-page" d={PAGE} fill="url(#kzi-paper)" filter="url(#kzi-shadow)" />
            <path className="kzi-k-ink" d={K} transform={K_TRANSFORM} />
            <g clipPath="url(#kzi-clip)"><rect className="kzi-shine" x="40" y="80" width="90" height="360" fill="url(#kzi-shine)" /></g>
            <path className="kzi-corner" d={CORNER} />
            {/* the flip chart: K, a, a, g, a, z flick over the top, fast */}
            {FLIP.map((p, i) => (
              <g key={i} className="kzi-flip" style={{ '--i': FLIP.length - 1 - i }}>
                <path d={FULL_PAGE} fill={i % 2 ? 'url(#kzi-paper)' : 'url(#kzi-paper2)'} />
                <path d={p.d} transform={p.t} className="kzi-flip-ink" />
              </g>
            ))}
            <g className="kzi-binding">
              {[170, 202, 234, 266].map((x) => <g key={x}><circle cx={x} cy="100" r="9" /><circle className="hole" cx={x} cy="112" r="3.5" /></g>)}
            </g>
          </g>
        </g>
        <text className="kzi-by" x={WORD_END} y={BASELINE + 104} textAnchor="end">by Aman</text>
      </svg>
      <button type="button" className="kz-intro-skip" onClick={(e) => { e.stopPropagation(); leave() }}>Skip</button>
    </div>
  )
}
