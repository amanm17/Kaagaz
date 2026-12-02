/* Original Kaagaz artwork: the desk book, stickers, and doodles. */

export function DeskBook({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 560 620" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="kz-cover" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8a5a34" />
          <stop offset="0.55" stopColor="#6b4426" />
          <stop offset="1" stopColor="#4a2c17" />
        </linearGradient>
        <linearGradient id="kz-sheen" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0.18" />
          <stop offset="0.4" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <filter id="kz-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.10 0" />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
        <filter id="kz-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="26" stdDeviation="22" floodColor="#2b1a07" floodOpacity="0.28" />
        </filter>
      </defs>
      <g filter="url(#kz-shadow)">
        {/* page block */}
        <rect x="72" y="58" width="420" height="530" rx="34" fill="#efe3cc" />
        <path d="M86 572 h392" stroke="#d8c7a8" strokeWidth="3" />
        <path d="M86 562 h392" stroke="#e2d3b7" strokeWidth="2" />
        <path d="M86 552 h392" stroke="#e7dac0" strokeWidth="2" />
        {/* cover */}
        <rect x="52" y="36" width="420" height="520" rx="34" fill="url(#kz-cover)" />
        <rect x="52" y="36" width="420" height="520" rx="34" fill="url(#kz-sheen)" />
        <rect x="52" y="36" width="420" height="520" rx="34" filter="url(#kz-grain)" fill="#000" />
        <path d="M100 36 v520" stroke="#3b2312" strokeOpacity="0.35" strokeWidth="3" />
        {/* elastic band */}
        <rect x="420" y="36" width="16" height="520" fill="#ff6f1e" />
        <rect x="420" y="36" width="5" height="520" fill="#fff" fillOpacity="0.22" />
        {/* label */}
        <g transform="rotate(-2 280 210)">
          <rect x="160" y="150" width="236" height="118" rx="16" fill="#fffcf9" />
          <rect x="170" y="160" width="216" height="98" rx="11" stroke="#2b1a07" strokeWidth="2.5" />
          <rect x="176" y="166" width="204" height="86" rx="8" stroke="#2b1a07" strokeWidth="1" />
          <text x="278" y="222" textAnchor="middle" fontFamily="Georgia, serif" fontStyle="italic" fontWeight="400" fontSize="46" fill="#2b1a07">kaagaz</text>
        </g>
        {/* ribbon */}
        <path d="M330 556 v54 l-14 -12 l-14 12 v-54" fill="#ff6f1e" />
      </g>
      {/* pencil */}
      <g transform="rotate(-24 300 600)">
        <rect x="150" y="588" width="300" height="26" rx="6" fill="#f6c343" />
        <rect x="150" y="588" width="300" height="9" rx="4" fill="#fbd96d" />
        <rect x="130" y="588" width="26" height="26" rx="5" fill="#d4d0c8" />
        <rect x="112" y="588" width="22" height="26" rx="8" fill="#ff8aa6" />
        <path d="M450 588 l42 13 l-42 13 z" fill="#f2d7ae" />
        <path d="M480 597 l12 4 l-12 4 z" fill="#2b1a07" />
      </g>
    </svg>
  )
}

export function Emblem({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <rect x="3" y="3" width="34" height="34" rx="10" fill="var(--card)" stroke="var(--outline)" strokeWidth="2" />
      <path d="M12 10 h12 l6 6 v14 a2 2 0 0 1 -2 2 h-16 a2 2 0 0 1 -2 -2 v-18 a2 2 0 0 1 2 -2 z" fill="var(--canvas)" stroke="var(--outline)" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M24 10 v6 h6" fill="none" stroke="var(--outline)" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M14 21 h10 M14 25 h7" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export function CurlyArrow({ className = '' }) {
  return (
    <svg className={className} width="96" height="70" viewBox="0 0 96 70" fill="none" aria-hidden="true">
      <path d="M6 10 C 30 0, 58 8, 52 28 C 47 44, 26 40, 34 26 C 42 12, 72 22, 84 56" stroke="var(--ink)" strokeWidth="2" strokeLinecap="round" />
      <path d="M74 50 L85 58 L88 45" stroke="var(--ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Star({ className = '', fill = 'var(--accent)' }) {
  return (
    <svg className={className} width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <path d="M14 2.5 l2.9 7.4 7.6 .6 -5.8 5 1.9 7.6 -6.6 -4.1 -6.6 4.1 1.9 -7.6 -5.8 -5 7.6 -.6 z" fill={fill} stroke="var(--outline)" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

/** The wordmark: rounded lowercase letters with a gentle hand-set wobble. */
export function Wordmark({ text = 'kaagaz', className = '' }) {
  const tilts = [-3, 2, -1.5, 3, -2, 1.5, -2.5]
  const lifts = [0, -3, 2, -1, 3, -2, 1]
  return (
    <h1 className={`wordmark ${className}`} aria-label={text}>
      {Array.from(text).map((ch, i) => (
        <span key={i} aria-hidden="true" style={{ '--tilt': `${tilts[i % tilts.length]}deg`, '--lift': `${lifts[i % lifts.length]}px`, '--i': i }}>{ch}</span>
      ))}
    </h1>
  )
}

/** Generated cover for books with no artwork. */
export function GeneratedCover({ title, format, seed = '' }) {
  const palettes = [
    ['#5c3a20', '#f3e6c8'], ['#2e4632', '#f3e6c8'], ['#6a2420', '#f3e6c8'], ['#27325a', '#f3e6c8'],
    ['#b08a47', '#24160d'], ['#efe0bd', '#2a1a12'], ['#3d2240', '#f3e6c8'], ['#7a4524', '#f3e6c8'],
  ]
  let h = 0
  for (const c of String(seed || title)) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const [bg, fg] = palettes[h % palettes.length]
  return (
    <div className="generated-cover" style={{ background: bg, color: fg }}>
      <span className="gc-format">{format}</span>
      <strong>{title}</strong>
      <span className="gc-rule" style={{ background: fg }} />
    </div>
  )
}
