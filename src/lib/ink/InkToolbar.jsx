import { useCallback, useEffect, useState } from 'react'
import { PenLine, Pencil, Highlighter, Eraser, Lasso, Undo2, Redo2, Settings2, Check, Plus } from 'lucide-react'
import Popover, { usePopover } from '../../ui/Popover'
import { getSetting, saveSetting } from '../../db/indexedDb'
import { DEFAULT_INK, INK_COLORS, HIGHLIGHT_INKS, SIZES } from './ink'

export function useInkPrefs() {
  const [prefs, setState] = useState(DEFAULT_INK)
  useEffect(() => {
    getSetting('inkPrefs', null).then((saved) => {
      if (saved) setState({ ...DEFAULT_INK, ...saved, pen: { ...DEFAULT_INK.pen, ...saved.pen }, pencil: { ...DEFAULT_INK.pencil, ...saved.pencil }, highlighter: { ...DEFAULT_INK.highlighter, ...saved.highlighter }, eraser: { ...DEFAULT_INK.eraser, ...saved.eraser } })
    })
  }, [])
  const setPrefs = useCallback((patch) => {
    setState((p) => {
      const next = typeof patch === 'function' ? patch(p) : { ...p, ...patch }
      saveSetting('inkPrefs', next)
      return next
    })
  }, [])
  return [prefs, setPrefs]
}

const TOOLS = [
  ['pen', 'Pen', PenLine],
  ['pencil', 'Pencil', Pencil],
  ['highlighter', 'Highlighter', Highlighter],
  ['eraser', 'Eraser', Eraser],
  ['lasso', 'Lasso — select, move, recolour', Lasso],
]

/** The pen case: tools, colours, nib sizes and undo, floating over the page. */
export default function InkToolbar({ prefs, setPrefs, onUndo, onRedo, canUndo, canRedo, onDone, compact = false, tools = TOOLS.map((t) => t[0]) }) {
  const settings = usePopover()
  const tool = prefs.tool
  const conf = prefs[tool]
  const colors = tool === 'highlighter' ? HIGHLIGHT_INKS : INK_COLORS
  const setTool = (t) => setPrefs({ tool: t })
  const setConf = (patch) => setPrefs((p) => ({ ...p, [tool]: { ...p[tool], ...patch } }))
  const custom = conf?.color && !colors.some((c) => c.key === conf.color)

  return (
    <div className={`ink-bar ${compact ? 'compact' : ''}`} role="toolbar" aria-label="Pen tools" data-ink-ignore>
      <div className="ink-tools">
        {TOOLS.filter(([k]) => tools.includes(k)).map(([k, label, Icon]) => (
          <button
            key={k}
            className={`ink-tool tool-${k} ${tool === k ? 'active' : ''}`}
            aria-label={label}
            aria-pressed={tool === k}
            data-tip={label.split(' —')[0]}
            data-tip-side="top"
            style={prefs[k]?.color ? { '--nib': prefs[k].color } : undefined}
            onClick={() => setTool(k)}
          >
            <Icon />
            {prefs[k]?.color && <i className="ink-nib" />}
          </button>
        ))}
      </div>

      {conf?.color && (
        <>
          <span className="ink-sep" />
          <div className="ink-colors">
            {colors.map((c) => (
              <button key={c.key} className={`ink-dot ${conf.color === c.key ? 'active' : ''}`} style={{ '--c': c.key }} aria-label={c.label} data-tip={c.label} data-tip-side="top" onClick={() => setConf({ color: c.key })} />
            ))}
            <label className={`ink-dot custom ${custom ? 'active' : ''}`} style={custom ? { '--c': conf.color } : undefined} data-tip="Any colour" data-tip-side="top">
              {!custom && <Plus size={12} />}
              <input type="color" value={conf.color} onChange={(e) => setConf({ color: e.target.value })} />
            </label>
          </div>
        </>
      )}

      {SIZES[tool] && (
        <>
          <span className="ink-sep" />
          <div className="ink-sizes">
            {SIZES[tool].map((s, i) => (
              <button key={s} className={`ink-size ${Math.abs((conf.size || 0) - s) < 0.01 ? 'active' : ''}`} aria-label={['Fine', 'Medium', 'Bold'][i]} data-tip={['Fine', 'Medium', 'Bold'][i]} data-tip-side="top" onClick={() => setConf({ size: s })}>
                <i style={{ width: Math.min(22, 4 + i * 6), height: Math.min(22, 4 + i * 6), background: tool === 'eraser' ? 'transparent' : conf.color, opacity: tool === 'highlighter' ? 0.6 : 1 }} />
              </button>
            ))}
            {!compact && (
              <input
                type="range"
                className="ink-slider"
                aria-label="Nib size"
                min={SIZES[tool][0] * 0.5}
                max={SIZES[tool][2] * 1.6}
                step={tool === 'pen' || tool === 'pencil' ? 0.1 : 1}
                value={conf.size}
                onChange={(e) => setConf({ size: Number(e.target.value) })}
              />
            )}
          </div>
        </>
      )}
      {tool === 'eraser' && (
        <div className="segmented ink-erase-mode">
          <button className={prefs.eraser.mode === 'stroke' ? 'active' : ''} onClick={() => setConf({ mode: 'stroke' })}>Whole stroke</button>
          <button className={prefs.eraser.mode === 'partial' ? 'active' : ''} onClick={() => setConf({ mode: 'partial' })}>Precise</button>
        </div>
      )}

      <span className="ink-sep" />
      <button className="icon-btn sm" aria-label="Undo ink" data-tip="Undo" data-tip-side="top" disabled={!canUndo} onClick={onUndo}><Undo2 /></button>
      <button className="icon-btn sm" aria-label="Redo ink" data-tip="Redo" data-tip-side="top" disabled={!canRedo} onClick={onRedo}><Redo2 /></button>
      {!compact && <button className={`icon-btn sm ${settings.open ? 'active' : ''}`} aria-label="Pen settings" data-tip="Pen settings" data-tip-side="top" onClick={settings.toggle}><Settings2 /></button>}
      {onDone && <button className="btn small primary ink-done" onClick={onDone}><span><Check size={14} /> Done</span></button>}

      <Popover open={settings.open} anchor={settings.anchor} onClose={settings.close} side="top" align="end" title="Pen settings" className="ink-settings">
        <label className="switch"><span>Apple Pencil &amp; stylus always write<small>Fingers keep scrolling and typing</small></span><input type="checkbox" checked={prefs.penAuto} onChange={(e) => setPrefs({ penAuto: e.target.checked })} /></label>
        <label className="switch"><span>Draw with a finger too<small>For phones and tablets without a pen</small></span><input type="checkbox" checked={prefs.fingerDraws} onChange={(e) => setPrefs({ fingerDraws: e.target.checked })} /></label>
        <p className="ink-tip">Hold the pen still at the end of a line to straighten it. A stylus eraser end or barrel button erases.</p>
      </Popover>
    </div>
  )
}
