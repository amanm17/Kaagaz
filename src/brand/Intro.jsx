import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PAGE, CORNER, K, K_TRANSFORM } from './mark'
import './intro.css'

const SEEN = 'kz-intro-seen'
// specks of paper dust in the lamp light: [x%, y%, size px]
const DUST = [[14, 62, 3], [22, 38, 2], [31, 70, 4], [38, 30, 2], [44, 66, 3], [52, 34, 2], [58, 72, 3], [63, 28, 4], [69, 60, 2], [74, 40, 3], [80, 68, 2], [86, 34, 3], [26, 52, 2], [76, 52, 2]]

/** Play the opening once per session (each app launch, each new browser tab). */
export function shouldPlayIntro() {
  try { return !sessionStorage.getItem(SEEN) } catch { return true }
}

/**
 * The opening title: a page rises, its K is inked in, the corner folds down,
 * "Kaagaz" is set beside it, "by Aman" signs it off, and then the whole title
 * lifts away like a turned page onto the desk.
 */
export default function Intro({ onDone, onLeave }) {
  const [phase, setPhase] = useState('wait') // wait → play → leave
  const word = useRef(null)
  const root = useRef(null)
  const timers = useRef([])
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const finish = useCallback(() => {
    try { sessionStorage.setItem(SEEN, '1') } catch { /* private mode */ }
    onDone?.()
  }, [onDone])

  const leave = useCallback(() => {
    timers.current.forEach(clearTimeout)
    setPhase((p) => { if (p !== 'leave') onLeave?.(); return 'leave' })
    timers.current = [window.setTimeout(finish, reduced ? 350 : 900)]
  }, [finish, reduced, onLeave])

  // measure the wordmark so the page can start centred and slide aside for it
  useLayoutEffect(() => {
    const go = () => {
      const w = word.current?.getBoundingClientRect().width || 0
      root.current?.style.setProperty('--shift', `${w / 2}px`)
      setPhase('play')
    }
    let done = false
    const once = () => { if (!done) { done = true; go() } }
    document.fonts?.ready.then(once)
    const t = window.setTimeout(once, 450)
    return () => window.clearTimeout(t)
  }, [])

  useEffect(() => {
    if (phase !== 'play') return
    timers.current = [window.setTimeout(leave, reduced ? 1700 : 3550)]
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
      <div className="kz-intro-lockup">
        <div className="kz-intro-mark">
          <svg viewBox="112 88 284 340" aria-hidden="true">
            <defs>
              <linearGradient id="kzi-paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fbf3df" /><stop offset="1" stopColor="#e3cfa4" /></linearGradient>
              <linearGradient id="kzi-flap" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e2cb9b" /><stop offset="1" stopColor="#c9ad78" /></linearGradient>
              <linearGradient id="kzi-shine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff6dc" stopOpacity=".75" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
              <clipPath id="kzi-clip"><path d={PAGE} /><path d={CORNER} /></clipPath>
            </defs>
            <path className="kzi-page" d={PAGE} fill="url(#kzi-paper)" />
            <path className="kzi-k-ink" d={K} transform={K_TRANSFORM} />
            <path className="kzi-k-line" d={K} transform={K_TRANSFORM} pathLength="1" />
            <g clipPath="url(#kzi-clip)"><rect className="kzi-shine" x="40" y="80" width="90" height="360" fill="url(#kzi-shine)" /></g>
            <path className="kzi-corner" d={CORNER} />
          </svg>
        </div>
        <div className="kz-intro-words">
          <h1 ref={word} className="kz-intro-word">
            {'Kaagaz'.split('').map((c, i) => <span key={i} style={{ '--i': i }}>{c}</span>)}
          </h1>
          <div className="kz-intro-rule" />
          <p className="kz-intro-by">by Aman</p>
        </div>
      </div>
      <button type="button" className="kz-intro-skip" onClick={(e) => { e.stopPropagation(); leave() }}>Skip</button>
    </div>
  )
}
