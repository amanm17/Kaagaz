import { Moon, Sun, LampDesk, Contrast, Palette } from 'lucide-react'
import { EINK_MODES, useEink, useEinkDark, getEink, getEinkDark, setEink, setEinkDark } from './eink'

const LABEL = { off: 'Lamplight', mono: 'E-ink', color: 'Colour e-ink' }

/**
 * The e-ink switch: a little hardware slider with three stops.
 * Lamplight · Ink · Colour. On Ink and Colour, a moon button beside it turns the panel dark. Click a stop, or the knob to step through them.
 */
export default function EinkSwitch({ compact = false, vertical = false }) {
  const [mode, set] = useEink()
  const [dark, setDark] = useEinkDark()
  const i = EINK_MODES.indexOf(mode)
  return (
    <div className="eink-switch-wrap">
    <div
      className={`eink-switch ${compact ? 'compact' : ''} ${vertical ? 'vertical' : ''}`}
      role="radiogroup"
      aria-label="Display"
      data-tip={`Display: ${LABEL[mode]}  ⇧E`}
      style={{ '--i': i }}
    >
      <span className="es-track" aria-hidden="true"><span className="es-knob" /></span>
      {EINK_MODES.map((m) => (
        <button key={m} role="radio" aria-checked={mode === m} aria-label={LABEL[m]} className={`es-stop es-${m}`} onClick={() => set(m)}>
          <i aria-hidden="true" />
          {!compact && <span>{m === 'off' ? 'Lamplight' : m === 'mono' ? 'Ink' : 'Colour'}</span>}
        </button>
      ))}
    </div>
    {mode !== 'off' && (
      <button className="eink-dark-btn" aria-pressed={dark} aria-label={dark ? 'Light panel' : 'Dark panel'} data-tip={dark ? 'Light panel' : 'Dark panel'} onClick={() => setDark(!dark)}>
        {dark ? <Sun /> : <Moon />}
      </button>
    )}
    </div>
  )
}

export function cycleEink(mode, set) {
  set(EINK_MODES[(EINK_MODES.indexOf(mode) + 1) % EINK_MODES.length])
}

/** Command-palette entries for the display mode, shared by the library, reader and notebooks. */
export function einkCommands() {
  const mode = getEink()
  const list = [
    mode !== 'off' && { id: 'eink-off', label: 'Display: Lamplight', group: 'Display', icon: LampDesk, run: () => setEink('off') },
    mode !== 'mono' && { id: 'eink-mono', label: 'Display: E-ink', group: 'Display', icon: Contrast, keywords: 'eink e-ink kindle paper', hint: '⇧E', run: () => setEink('mono') },
    mode !== 'color' && { id: 'eink-color', label: 'Display: Colour e-ink', group: 'Display', icon: Palette, keywords: 'eink e-ink kaleido colour color', run: () => setEink('color') },
    mode !== 'off' && { id: 'eink-dark', label: getEinkDark() ? 'E-ink: light panel' : 'E-ink: dark panel', group: 'Display', icon: getEinkDark() ? Sun : Moon, keywords: 'dark night', run: () => setEinkDark(!getEinkDark()) },
  ]
  return list.filter(Boolean)
}
