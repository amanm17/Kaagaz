import { useEditorState } from '@tiptap/react'
import {
  Undo2, Redo2, Bold, Italic, Underline, Strikethrough, Code, Baseline, Highlighter, AlignLeft, AlignCenter, AlignRight, AlignJustify,
  List, ListOrdered, ListChecks, IndentIncrease, IndentDecrease, Link2, Plus, ChevronDown, Quote, Eraser, Table2, ImagePlus, Minus, TextCursorInput,
  Rows3, Columns3, Trash2,
} from 'lucide-react'
import Popover, { usePopover } from '../ui/Popover'
import { TEXT_COLORS, HIGHLIGHT_COLORS, FONTS, FONT_SIZES } from './constants'
import { MOD } from '../ui/hotkeys'

const BLOCKS = [
  { key: 'p', label: 'Text', is: (e) => e.isActive('paragraph'), run: (c) => c.setParagraph() },
  { key: 'h1', label: 'Heading 1', is: (e) => e.isActive('heading', { level: 1 }), run: (c) => c.setHeading({ level: 1 }), cls: 'h1' },
  { key: 'h2', label: 'Heading 2', is: (e) => e.isActive('heading', { level: 2 }), run: (c) => c.setHeading({ level: 2 }), cls: 'h2' },
  { key: 'h3', label: 'Heading 3', is: (e) => e.isActive('heading', { level: 3 }), run: (c) => c.setHeading({ level: 3 }), cls: 'h3' },
  { key: 'quote', label: 'Quote', is: (e) => e.isActive('blockquote'), run: (c) => c.toggleBlockquote(), cls: 'quote' },
  { key: 'code', label: 'Code', is: (e) => e.isActive('codeBlock'), run: (c) => c.toggleCodeBlock(), cls: 'code' },
]

export default function Toolbar({ editor, onInsert }) {
  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return null
      const ts = e.getAttributes('textStyle')
      return {
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
        block: BLOCKS.find((b) => b.is(e))?.key || 'p',
        bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'), code: e.isActive('code'),
        color: ts.color || null,
        font: ts.fontFamily || null,
        size: ts.fontSize || null,
        highlight: e.getAttributes('highlight').color || null,
        align: ['center', 'right', 'justify'].find((a) => e.isActive({ textAlign: a })) || 'left',
        bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), task: e.isActive('taskList'),
        link: e.isActive('link'),
        table: e.isActive('table'),
        inList: e.isActive('listItem') || e.isActive('taskItem'),
      }
    },
  })

  const blockPop = usePopover()
  const fontPop = usePopover()
  const colorPop = usePopover()
  const hlPop = usePopover()
  const alignPop = usePopover()
  const insertPop = usePopover()
  const tablePop = usePopover()

  const disabled = !editor || !st
  const c = () => editor.chain().focus()
  const keep = (e) => e.preventDefault()
  const btn = (active, label, Icon, run, tip) => (
    <button
      className={`icon-btn sm ${active ? 'active' : ''}`}
      disabled={disabled}
      aria-label={label}
      aria-pressed={!!active}
      data-tip={tip || label}
      onMouseDown={keep}
      onClick={run}
    >
      <Icon />
    </button>
  )

  const block = BLOCKS.find((b) => b.key === st?.block) || BLOCKS[0]
  const font = FONTS.find((f) => f.key === st?.font) || FONTS[0]
  const size = FONT_SIZES.find((f) => f.key === st?.size) || FONT_SIZES[0]
  const AlignIcon = { left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify }[st?.align || 'left']

  return (
    <div className={`nb-toolbar ${disabled ? 'is-idle' : ''}`} role="toolbar" aria-label="Formatting">
      {btn(false, 'Undo', Undo2, () => c().undo().run(), `Undo  ${MOD}Z`)}
      {btn(false, 'Redo', Redo2, () => c().redo().run(), `Redo  ⇧${MOD}Z`)}
      <span className="nb-sep" />

      <button className="nb-drop wide" disabled={disabled} onMouseDown={keep} onClick={blockPop.toggle} aria-haspopup="menu">
        <span>{block.label}</span><ChevronDown size={14} />
      </button>
      <button className="nb-drop" disabled={disabled} onMouseDown={keep} onClick={fontPop.toggle} aria-haspopup="menu" style={{ fontFamily: font.css }}>
        <span>{font.label}</span><ChevronDown size={14} />
      </button>
      <span className="nb-sep" />

      {btn(st?.bold, 'Bold', Bold, () => c().toggleBold().run(), `Bold  ${MOD}B`)}
      {btn(st?.italic, 'Italic', Italic, () => c().toggleItalic().run(), `Italic  ${MOD}I`)}
      {btn(st?.underline, 'Underline', Underline, () => c().toggleUnderline().run(), `Underline  ${MOD}U`)}
      {btn(st?.strike, 'Strikethrough', Strikethrough, () => c().toggleStrike().run(), `Strikethrough  ⇧${MOD}S`)}
      {btn(st?.code, 'Inline code', Code, () => c().toggleCode().run(), `Code  ${MOD}E`)}
      <button className="icon-btn sm color-btn" disabled={disabled} onMouseDown={keep} onClick={colorPop.toggle} aria-label="Text colour" data-tip="Text colour">
        <Baseline /><span className="color-bar" style={{ background: st?.color || 'var(--ink)' }} />
      </button>
      <button className="icon-btn sm color-btn" disabled={disabled} onMouseDown={keep} onClick={hlPop.toggle} aria-label="Highlight" data-tip="Highlight">
        <Highlighter /><span className="color-bar" style={{ background: st?.highlight || 'transparent' }} />
      </button>
      <span className="nb-sep" />

      <button className="icon-btn sm" disabled={disabled} onMouseDown={keep} onClick={alignPop.toggle} aria-label="Alignment" data-tip="Alignment"><AlignIcon /></button>
      {btn(st?.bullet, 'Bulleted list', List, () => c().toggleBulletList().run())}
      {btn(st?.ordered, 'Numbered list', ListOrdered, () => c().toggleOrderedList().run())}
      {btn(st?.task, 'Checklist', ListChecks, () => c().toggleTaskList().run())}
      {st?.inList && (
        <>
          {btn(false, 'Indent', IndentIncrease, () => (st.task ? c().sinkListItem('taskItem').run() : c().sinkListItem('listItem').run()), 'Indent  Tab')}
          {btn(false, 'Outdent', IndentDecrease, () => (st.task ? c().liftListItem('taskItem').run() : c().liftListItem('listItem').run()), 'Outdent  ⇧Tab')}
        </>
      )}
      <span className="nb-sep" />
      {btn(st?.link, 'Link', Link2, () => onInsert('link'), `Link  ${MOD}K`)}
      {btn(false, 'Clear formatting', Eraser, () => c().unsetAllMarks().clearNodes().run())}
      {st?.table && <button className="icon-btn sm active" onMouseDown={keep} onClick={tablePop.toggle} aria-label="Table options" data-tip="Table"><Table2 /></button>}
      <button className="nb-insert" onMouseDown={keep} onClick={insertPop.toggle} aria-haspopup="menu"><Plus size={16} /> Insert</button>

      {/* ---------- popovers ---------- */}
      <Popover open={blockPop.open} anchor={blockPop.anchor} onClose={blockPop.close}>
        <div className="menu nb-block-menu" onClick={blockPop.close}>
          {BLOCKS.map((b) => (
            <button key={b.key} className={`menu-item ${st?.block === b.key ? 'active' : ''}`} onMouseDown={keep} onClick={() => b.run(c()).run()}>
              <span className={`nb-block-sample ${b.cls || ''}`}>{b.label}</span>
            </button>
          ))}
        </div>
      </Popover>
      <Popover open={fontPop.open} anchor={fontPop.anchor} onClose={fontPop.close} title="Typeface">
        <div className="menu" onClick={fontPop.close}>
          {FONTS.map((f) => (
            <button key={f.label} className={`menu-item ${font.label === f.label ? 'active' : ''}`} style={{ fontFamily: f.css, fontSize: 16 }} onMouseDown={keep} onClick={() => (f.key ? c().setFontFamily(f.key).run() : c().unsetFontFamily().run())}>{f.label}</button>
          ))}
          <hr />
          <div className="popover-title">Size</div>
          <div className="nb-size-row">
            {FONT_SIZES.map((s) => (
              <button key={s.label} className={`segbtn ${size.label === s.label ? 'active' : ''}`} onMouseDown={keep} onClick={() => (s.key ? c().setFontSize(s.key).run() : c().unsetFontSize().run())}>{s.label}</button>
            ))}
          </div>
        </div>
      </Popover>
      <Popover open={colorPop.open} anchor={colorPop.anchor} onClose={colorPop.close} title="Text colour">
        <div className="swatches nb-swatches" onClick={colorPop.close}>
          {TEXT_COLORS.map((col) => (
            <button key={col.label} className={`swatch ${!col.key ? 'none' : ''} ${st?.color === col.key ? 'active' : ''}`} style={col.key ? { background: col.key } : undefined} data-tip={col.label} aria-label={col.label} onMouseDown={keep} onClick={() => (col.key ? c().setColor(col.key).run() : c().unsetColor().run())} />
          ))}
        </div>
      </Popover>
      <Popover open={hlPop.open} anchor={hlPop.anchor} onClose={hlPop.close} title="Highlight">
        <div className="swatches nb-swatches" onClick={hlPop.close}>
          <button className="swatch none" data-tip="None" aria-label="No highlight" onMouseDown={keep} onClick={() => c().unsetHighlight().unsetBackgroundColor().run()} />
          {HIGHLIGHT_COLORS.map((col) => (
            <button key={col.key} className={`swatch ${st?.highlight === col.key ? 'active' : ''}`} style={{ background: col.key }} data-tip={col.label} aria-label={col.label} onMouseDown={keep} onClick={() => c().setHighlight({ color: col.key }).run()} />
          ))}
        </div>
      </Popover>
      <Popover open={alignPop.open} anchor={alignPop.anchor} onClose={alignPop.close}>
        <div className="nb-align-row" onClick={alignPop.close}>
          {[['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight], ['justify', AlignJustify]].map(([a, Icon]) => (
            <button key={a} className={`icon-btn sm ${st?.align === a ? 'active' : ''}`} aria-label={`Align ${a}`} data-tip={a[0].toUpperCase() + a.slice(1)} onMouseDown={keep} onClick={() => c().setTextAlign(a).run()}><Icon /></button>
          ))}
        </div>
      </Popover>
      <Popover open={insertPop.open} anchor={insertPop.anchor} onClose={insertPop.close} align="end" title="Insert">
        <div className="menu" onClick={insertPop.close}>
          <button className="menu-item" disabled={disabled} onMouseDown={keep} onClick={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table2 /> Table</button>
          <button className="menu-item" onMouseDown={keep} onClick={() => onInsert('image')}><ImagePlus /> Image</button>
          <button className="menu-item" disabled={disabled} onMouseDown={keep} onClick={() => c().setHorizontalRule().run()}><Minus /> Divider</button>
          <button className="menu-item" disabled={disabled} onMouseDown={keep} onClick={() => c().toggleBlockquote().run()}><Quote /> Quote</button>
          <button className="menu-item" onMouseDown={keep} onClick={() => onInsert('textbox')}><TextCursorInput /> Floating text box</button>
          <hr />
          <span className="menu-tip muted">Tip: type <kbd>/</kbd> on any line</span>
        </div>
      </Popover>
      <Popover open={tablePop.open} anchor={tablePop.anchor} onClose={tablePop.close} title="Table">
        <div className="menu" onClick={tablePop.close}>
          <button className="menu-item" onMouseDown={keep} onClick={() => c().addRowAfter().run()}><Rows3 /> Add row below</button>
          <button className="menu-item" onMouseDown={keep} onClick={() => c().addColumnAfter().run()}><Columns3 /> Add column right</button>
          <button className="menu-item" onMouseDown={keep} onClick={() => c().deleteRow().run()}><Rows3 /> Delete row</button>
          <button className="menu-item" onMouseDown={keep} onClick={() => c().deleteColumn().run()}><Columns3 /> Delete column</button>
          <button className="menu-item" onMouseDown={keep} onClick={() => c().toggleHeaderRow().run()}><Table2 /> Toggle header row</button>
          <hr />
          <button className="menu-item danger" onMouseDown={keep} onClick={() => c().deleteTable().run()}><Trash2 /> Delete table</button>
        </div>
      </Popover>
    </div>
  )
}
