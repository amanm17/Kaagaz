import { useRef, useState } from 'react'
import InkLayer from '../lib/ink/InkLayer'
import InkToolbar, { useInkPrefs } from '../lib/ink/InkToolbar'
import { strokesToPng } from '../lib/ink/ink'
import EinkSwitch from '../eink/EinkSwitch'
import { useEink } from '../eink/eink'
import { Minus, Plus, ImagePlus, Play, Pause, RotateCcw, Columns2, Square, Maximize, MoveHorizontal, Sparkles, Flame, Clock3, Hourglass, BookOpen, ScrollText } from 'lucide-react'
import { JACKETS } from '../lib/jackets'
import { bookmarkPresets, Keepsake } from '../data/botanicals.jsx'
import { fmtDuration } from '../lib/study'

export const DEFAULT_PREFS = {
  spread: 'auto',
  flow: 'pages', // fixed layouts: 'pages' (turn) or 'scroll' (one continuous column)
  spreadCover: true,
  effect: 'curl',
  autoHide: false,
  showProgress: true,
  fixedTheme: 'normal',
  brightness: 0,
  reflow: { font: 'georgia', size: 19, lineHeight: 1.65, margins: 'normal', justify: true, pageTheme: 'paper' },
}

export const FONTS = [
  ['georgia', 'Georgia', 'Georgia, "Times New Roman", serif'],
  ['newsreader', 'Newsreader', '"Newsreader Variable", Georgia, serif'],
  ['sans', 'Sans', 'var(--sans)'],
  ['mono', 'Mono', 'ui-monospace, "SF Mono", Menlo, monospace'],
]

function Row({ label, children }) {
  return (
    <div className="ctl-row">
      <span className="ctl-label">{label}</span>
      <div className="ctl-body">{children}</div>
    </div>
  )
}

function Seg({ value, options, onChange }) {
  return (
    <div className="segmented">
      {options.map(([k, l, Icon]) => (
        <button key={String(k)} className={value === k ? 'active' : ''} onClick={() => onChange(k)} aria-pressed={value === k}>{Icon && <Icon />}{l}</button>
      ))}
    </div>
  )
}

export function JacketPicker({ jacket, setJacket, onCustom, compact = false }) {
  const type = jacket?.type || 'walnut'
  return (
    <div className={`jacket-swatches ${compact ? 'compact' : ''}`}>
      {JACKETS.map((j) => (
        <button key={j.key} className={`jacket-swatch desk-${j.key} ${type === j.key ? 'active' : ''}`} data-tip={j.label} aria-label={`${j.label} jacket`} onClick={() => setJacket({ type: j.key, value: '' })} />
      ))}
      <label className={`jacket-swatch upload ${type === 'custom' ? 'active' : ''}`} data-tip="Your own image" style={type === 'custom' && jacket?.value ? { backgroundImage: `url(${jacket.value})` } : undefined}>
        {!(type === 'custom' && jacket?.value) && <ImagePlus size={14} />}
        <input type="file" accept="image/*" hidden onChange={(e) => onCustom(e.target.files?.[0])} />
      </label>
    </div>
  )
}

export function DisplayControls({ layout, prefs, setPrefs, zoom, setZoom, jacket, setJacket, onCustomJacket, phone }) {
  const rf = prefs.reflow
  const setRf = (patch) => setPrefs({ reflow: { ...rf, ...patch } })
  const spreadVal = prefs.spread === 'auto' ? 'auto' : prefs.spread ? 'two' : 'one'
  const scroll = layout === 'fixed' && prefs.flow === 'scroll'
  const [eink] = useEink()
  return (
    <div className="display-controls">
      <Row label="Screen">
        <EinkSwitch />
      </Row>
      {layout === 'fixed' && (
        <Row label="Reading">
          <Seg value={scroll ? 'scroll' : 'pages'} options={[['pages', 'Turn pages', BookOpen], ['scroll', 'Scroll', ScrollText]]} onChange={(v) => setPrefs({ flow: v })} />
        </Row>
      )}
      {!phone && !scroll && (
        <Row label="Layout">
          <Seg value={spreadVal} options={[['one', 'One', Square], ['two', 'Two', Columns2], ['auto', 'Auto', Sparkles]]} onChange={(v) => setPrefs({ spread: v === 'auto' ? 'auto' : v === 'two' })} />
        </Row>
      )}
      {layout === 'fixed' && spreadVal !== 'one' && !phone && !scroll && (
        <label className="switch"><span>Cover page on its own</span><input type="checkbox" checked={prefs.spreadCover} onChange={(e) => setPrefs({ spreadCover: e.target.checked })} /></label>
      )}

      {layout === 'fixed' ? (
        <>
          <Row label="Zoom">
            <Seg
              value={zoom.mode}
              options={[['page', scroll ? 'Comfortable' : 'Fit page', Maximize], ['width', 'Fit width', MoveHorizontal], ['custom', `${Math.round((zoom.mode === 'custom' ? zoom.value : 1) * 100)}%`]]}
              onChange={(m) => setZoom(m === 'custom' ? { mode: 'custom', value: zoom.value || 1.25 } : { mode: m, value: 1 })}
            />
          </Row>
          {zoom.mode === 'custom' && (
            <input type="range" min="0.5" max="3" step="0.05" value={zoom.value} onChange={(e) => setZoom({ mode: 'custom', value: Number(e.target.value) })} aria-label="Zoom level" />
          )}
          <Row label="Paper">
            <div className="paper-picker">
              {[['normal', 'Original', 'paper'], ['sepia', 'Sepia', 'sepia'], ['night', 'Night', 'night']].map(([k, l, c]) => (
                <button key={k} className={`paper-${c} ${prefs.fixedTheme === k ? 'active' : ''}`} onClick={() => setPrefs({ fixedTheme: k })}>{l}</button>
              ))}
            </div>
          </Row>
          <Row label="Dim">
            <input type="range" min="0" max="60" value={-prefs.brightness} onChange={(e) => setPrefs({ brightness: -Number(e.target.value) })} aria-label="Dim pages" />
          </Row>
        </>
      ) : (
        <>
          <Row label="Typeface">
            <div className="font-picker">
              {FONTS.map(([k, l, f]) => (
                <button key={k} className={(rf.font === k || (rf.font === 'serif' && k === 'georgia')) ? 'active' : ''} style={{ fontFamily: f }} onClick={() => setRf({ font: k })}>
                  <span>Aa</span><small>{l}</small>
                </button>
              ))}
            </div>
          </Row>
          <Row label="Size">
            <div className="stepper">
              <button className="icon-btn sm" aria-label="Smaller text" onClick={() => setRf({ size: Math.max(13, rf.size - 1) })}><Minus /></button>
              <span>{rf.size}px</span>
              <button className="icon-btn sm" aria-label="Larger text" onClick={() => setRf({ size: Math.min(32, rf.size + 1) })}><Plus /></button>
            </div>
          </Row>
          <Row label="Spacing">
            <Seg value={rf.lineHeight} options={[[1.4, 'Snug'], [1.65, 'Cosy'], [1.9, 'Airy']]} onChange={(v) => setRf({ lineHeight: v })} />
          </Row>
          <Row label="Margins">
            <Seg value={rf.margins} options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']]} onChange={(v) => setRf({ margins: v })} />
          </Row>
          <Row label="Paper">
            <div className="paper-picker">
              {[['paper', 'Paper'], ['sepia', 'Sepia'], ['night', 'Night']].map(([k, l]) => (
                <button key={k} className={`paper-${k} ${rf.pageTheme === k ? 'active' : ''}`} onClick={() => setRf({ pageTheme: k })}>{l}</button>
              ))}
            </div>
          </Row>
          <label className="switch"><span>Justify text</span><input type="checkbox" checked={rf.justify} onChange={(e) => setRf({ justify: e.target.checked })} /></label>
        </>
      )}

      <hr />
      <Row label="Book jacket">
        <JacketPicker jacket={jacket} setJacket={setJacket} onCustom={onCustomJacket} />
      </Row>
      {!scroll && eink !== 'off' && <p className="eink-note">Pages redraw with an e-ink refresh instead of a page turn.</p>}
      {!scroll && eink === 'off' && <Row label="Page turn">
        <Seg value={prefs.effect} options={[['curl', 'Curl'], ['slide', 'Slide'], ['none', 'None']]} onChange={(v) => setPrefs({ effect: v })} />
      </Row>}
      <label className="switch"><span>Hide toolbar while reading</span><input type="checkbox" checked={prefs.autoHide} onChange={(e) => setPrefs({ autoHide: e.target.checked })} /></label>
    </div>
  )
}

export function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`
}

function Ring({ p, live, children }) {
  return (
    <div className={`focus-ring ${live ? 'running' : ''}`} style={{ '--p': p }}>
      {children}
    </div>
  )
}

export function TimerControls({
  mode, setMode, session, total, today, summary,
  tracking, setTracking, trackAuto, setTrackAuto, onResetSpent,
  focus, setFocus, autoStart, setAutoStart,
}) {
  const week = summary?.week || []
  const max = Math.max(1800, ...week.map((d) => d.seconds))
  const setMinutes = (m) => {
    const mins = Math.max(1, Math.min(240, Math.round(Number(m) || 0)))
    setFocus({ minutes: mins, remaining: mins * 60, running: false })
  }
  const timerStarted = focus.running || focus.remaining < focus.minutes * 60
  return (
    <div className="timer-controls">
      <div className="segmented full clock-tabs" role="tablist">
        <button role="tab" aria-selected={mode === 'spent'} className={mode === 'spent' ? 'active' : ''} onClick={() => setMode('spent')}><Clock3 size={15} /> Time spent</button>
        <button role="tab" aria-selected={mode === 'timer'} className={mode === 'timer' ? 'active' : ''} onClick={() => setMode('timer')}><Hourglass size={15} /> Timer</button>
      </div>

      {mode === 'spent' ? (
        <div className="focus-timer" key="spent">
          <Ring p={(total % 3600) / 3600} live={tracking}>
            <span>{fmtTime(total)}</span>
            <small>{tracking ? 'reading' : 'paused'}</small>
          </Ring>
          <div className="focus-body">
            <p className="clock-help">Tracks how long you read this book. It pauses on its own when you step away.</p>
            <div className="focus-actions">
              <button className="btn small primary" onClick={() => setTracking(!tracking)}>
                <span>{tracking ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Start</>}</span>
              </button>
              <button className="icon-btn sm" aria-label="Reset time spent" data-tip="Reset time spent" onClick={onResetSpent}><RotateCcw /></button>
            </div>
            <label className="switch tiny"><span>Start tracking when I open a book</span><input type="checkbox" checked={!!trackAuto} onChange={(e) => setTrackAuto(e.target.checked)} /></label>
          </div>
        </div>
      ) : (
        <div className="focus-timer" key="timer">
          <Ring p={timerStarted ? 1 - focus.remaining / (focus.minutes * 60) : 0} live={focus.running}>
            <span>{fmtTime(focus.remaining)}</span>
            <small>{focus.running ? 'timer' : timerStarted ? 'paused' : 'ready'}</small>
          </Ring>
          <div className="focus-body">
            <div className="timer-set">
              <label className="timer-minutes">
                <input type="number" min="1" max="240" inputMode="numeric" value={focus.minutes} onChange={(e) => setMinutes(e.target.value)} aria-label="Timer minutes" />
                <span>min</span>
              </label>
              <div className="timer-presets">
                {[15, 25, 45, 60].map((m) => (
                  <button key={m} className={focus.minutes === m ? 'active' : ''} onClick={() => setMinutes(m)}>{m}</button>
                ))}
              </div>
            </div>
            <div className="focus-actions">
              <button className="btn small primary" onClick={() => setFocus({ ...focus, running: !focus.running, remaining: focus.remaining || focus.minutes * 60 })}>
                <span>{focus.running ? <><Pause size={14} /> Pause</> : <><Play size={14} /> {timerStarted ? 'Resume' : 'Start'}</>}</span>
              </button>
              <button className="icon-btn sm" aria-label="Reset timer" data-tip="Reset timer" onClick={() => setFocus({ ...focus, running: false, remaining: focus.minutes * 60 })}><RotateCcw /></button>
            </div>
            <label className="switch tiny"><span>Start the timer when I open a book</span><input type="checkbox" checked={!!autoStart} onChange={(e) => setAutoStart(e.target.checked)} /></label>
          </div>
        </div>
      )}

      <hr />
      <div className="timer-stats">
        <div><strong>{fmtDuration(session, { short: true })}</strong><span>this sitting</span></div>
        <div><strong>{fmtDuration(today, { short: true })}</strong><span>read today</span></div>
        <div><strong>{fmtDuration(total, { short: true })}</strong><span>with this book</span></div>
      </div>
      {week.length > 0 && (
        <div className="timer-week">
          <div className="week-bars">
            {week.map((d) => (
              <div key={d.key} className={`wk ${d.today ? 'today' : ''}`} data-tip={fmtDuration(d.seconds, { short: true })}>
                <i style={{ height: `${Math.max(4, (d.seconds / max) * 100)}%` }} />
                <small>{d.label}</small>
              </div>
            ))}
          </div>
          <div className="week-meta">
            <span>{fmtDuration(summary.weekTotal, { short: true })} this week</span>
            {summary.streak > 0 && <span className="streak"><Flame size={13} /> {summary.streak}-day streak</span>}
          </div>
        </div>
      )}
    </div>
  )
}

export const KEEPSAKE_GROUPS = ['Pressed flowers', 'Pressed leaves', 'Animals', 'Patterns']

/** Choose a pressed keepsake (or your own picture) for a new or existing bookmark. */
export function BookmarkPicker({ initial, onSave, onRemove, saveLabel = 'Press it in', imageUrl }) {
  const startPreset = bookmarkPresets.find((p) => p.id === initial?.flowerPreset) || bookmarkPresets[0]
  const [group, setGroup] = useState(initial?.ink?.length ? 'Draw' : initial?.image || initial?.category === 'Custom images' ? 'Your image' : startPreset.category)
  const [ink, setInk] = useState(initial?.ink || [])
  const hist = useRef({ undo: [], redo: [] })
  const [inkPrefs, setInkPrefs] = useInkPrefs()
  const padPrefs = { ...inkPrefs, tool: inkPrefs.tool === 'lasso' ? 'pen' : inkPrefs.tool, fingerDraws: true }
  const commitInk = (next) => { hist.current.undo.push(ink); hist.current.redo = []; setInk(next) }
  const undoInk = () => { const prev = hist.current.undo.pop(); if (prev) { hist.current.redo.push(ink); setInk(prev) } }
  const redoInk = () => { const nx = hist.current.redo.pop(); if (nx) { hist.current.undo.push(ink); setInk(nx) } }
  const drawing = group === 'Draw'
  const [presetId, setPresetId] = useState(startPreset.id)
  const [title, setTitle] = useState(initial?.title || '')
  const [note, setNote] = useState(initial?.note || '')
  const [image, setImage] = useState(null)
  const [preview, setPreview] = useState(imageUrl || null)
  const preset = bookmarkPresets.find((p) => p.id === presetId)
  const list = bookmarkPresets.filter((p) => p.category === group)
  return (
    <div className="bm-picker">
      <div className="bm-hero">
        {!drawing && <Keepsake preset={group === 'Your image' ? null : preset} imageUrl={group === 'Your image' ? preview : null} size={78} />}
        <div>
          <strong>{drawing ? 'Draw your own' : group === 'Your image' ? 'Your keepsake' : preset?.name}</strong>
          <p>{drawing ? 'Sketch a flower, a doodle or a word with your pencil or finger. It becomes a pressed sticker.' : group === 'Your image' ? 'A photo or scrap you want to keep between these pages.' : preset?.note}</p>
        </div>
      </div>
      <div className="bm-tabs" role="tablist">
        {[...KEEPSAKE_GROUPS, 'Draw', 'Your image'].map((g) => (
          <button key={g} role="tab" aria-selected={group === g} className={group === g ? 'active' : ''} onClick={() => setGroup(g)}>{g === 'Your image' ? 'Photo' : g.replace('Pressed ', '')}</button>
        ))}
      </div>
      {drawing ? (
        <div className="bm-draw">
          <div className="bm-draw-pad">
            <InkLayer strokes={ink} onCommit={commitInk} prefs={padPrefs} active unitWidth={220} />
          </div>
          <InkToolbar compact prefs={padPrefs} setPrefs={setInkPrefs} tools={['pen', 'pencil', 'highlighter', 'eraser']} onUndo={undoInk} onRedo={redoInk} canUndo={hist.current.undo.length > 0} canRedo={hist.current.redo.length > 0} />
        </div>
      ) : group === 'Your image' ? (
        <label className="bm-upload">
          {preview ? <img src={preview} alt="" /> : <><ImagePlus size={18} /><span>Choose an image</span></>}
          <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { setImage(f); setPreview(URL.createObjectURL(f)) } }} />
        </label>
      ) : (
        <div className="bm-grid">
          {list.map((p) => (
            <button key={p.id} className={p.id === presetId ? 'active' : ''} onClick={() => setPresetId(p.id)} data-tip={p.name} aria-label={p.name}>
              <Keepsake preset={p} size={44} />
            </button>
          ))}
        </div>
      )}
      <input className="bm-title" placeholder="Name this place (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="bm-note" rows={2} placeholder="A note to your future self…" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="bm-actions">
        {onRemove && <button className="btn small ghost danger" onClick={onRemove}>Remove</button>}
        <button
          className="btn small primary"
          disabled={(group === 'Your image' && !image && !preview) || (drawing && !ink.length)}
          onClick={async () => {
            if (drawing) {
              const png = await strokesToPng(ink, 220, 220, 360)
              onSave({ presetId: initial?.flowerPreset, title, note, image: png, custom: true, ink })
              return
            }
            onSave({ presetId: group === 'Your image' ? initial?.flowerPreset : presetId, title, note, image: group === 'Your image' ? image : null, custom: group === 'Your image', ink: null })
          }}
        >
          <span>{saveLabel}</span>
        </button>
      </div>
    </div>
  )
}
