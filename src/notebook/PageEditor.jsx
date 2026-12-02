import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useEditor, useEditorState, EditorContent } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import StarterKit from '@tiptap/starter-kit'
import { TextStyleKit } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import TextAlign from '@tiptap/extension-text-align'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import { Bold, Italic, Underline as UIcon, Strikethrough, Link2, Highlighter } from 'lucide-react'
import { createPortal } from 'react-dom'
import { HIGHLIGHT_COLORS } from './constants'
import { SLASH_ITEMS } from './slash'

export function buildExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
    }),
    TextStyleKit,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: true } }),
    Image.configure({ allowBase64: true }),
    Placeholder.configure({
      placeholder: ({ node }) => (node.type.name === 'heading' ? 'Heading' : 'Write here, or press / for blocks…'),
      showOnlyCurrent: true,
    }),
  ]
}

/** One notebook page = one Tiptap editor. */
const PageEditor = memo(function PageEditor({ pageNo, content, onChange, onFocus, onInsert, registerEditor }) {
  const [slash, setSlash] = useState(null)
  const slashRef = useRef(null)
  slashRef.current = slash
  const extensions = useMemo(() => buildExtensions(), [])

  const editor = useEditor({
    extensions,
    content,
    editorProps: {
      attributes: { class: 'nb-prose', spellcheck: 'true', 'data-page': String(pageNo) },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Enter' && event.shiftKey && (event.metaKey || event.ctrlKey)) { onInsert('newpage', pageNo); return true }
        const s = slashRef.current
        if (!s) return false
        const items = filterSlash(s.query)
        if (event.key === 'ArrowDown') { setSlash({ ...s, index: (s.index + 1) % Math.max(1, items.length) }); return true }
        if (event.key === 'ArrowUp') { setSlash({ ...s, index: (s.index - 1 + items.length) % Math.max(1, items.length) }); return true }
        if (event.key === 'Enter' || event.key === 'Tab') {
          if (items[s.index]) { runSlash(items[s.index]); return true }
          return false
        }
        if (event.key === 'Escape') { setSlash(null); return true }
        return false
      },
    },
    onUpdate: ({ editor: ed }) => {
      onChange(pageNo, ed.getHTML())
      detectSlash(ed)
    },
    onSelectionUpdate: ({ editor: ed }) => detectSlash(ed),
    onFocus: ({ editor: ed }) => onFocus(pageNo, ed),
    onBlur: () => window.setTimeout(() => setSlash(null), 150),
  })

  useEffect(() => {
    registerEditor(pageNo, editor)
    return () => registerEditor(pageNo, null)
  }, [editor, pageNo, registerEditor])

  function detectSlash(ed) {
    const { state } = ed
    const { $from, empty } = state.selection
    if (!empty || $from.parent.type.name === 'codeBlock') { if (slashRef.current) setSlash(null); return }
    const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼')
    const match = before.match(/(?:^|\s)\/([\w-]{0,20})$/)
    if (!match) { if (slashRef.current) setSlash(null); return }
    const from = $from.pos - match[1].length - 1
    const coords = ed.view.coordsAtPos($from.pos)
    setSlash((cur) => ({ query: match[1], from, to: $from.pos, coords, index: cur && cur.query === match[1] ? cur.index : 0 }))
  }

  function runSlash(item) {
    const s = slashRef.current
    if (!editor || !s) return
    const chain = editor.chain().focus().deleteRange({ from: s.from, to: s.to })
    setSlash(null)
    if (item.external) { chain.run(); onInsert(item.id, pageNo); return }
    item.run(chain).run()
  }

  if (!editor) return null

  const items = slash ? filterSlash(slash.query) : []

  return (
    <>
      <EditorContent editor={editor} className="nb-editor" />
      <BubbleMenu editor={editor} options={{ placement: 'top', offset: 8 }} shouldShow={({ editor: ed, state }) => !state.selection.empty && ed.isEditable && !ed.isActive('image') && !ed.isActive('codeBlock')}>
        <BubbleContent editor={editor} onLink={() => onInsert('link', pageNo)} />
      </BubbleMenu>
      {slash && items.length > 0 && createPortal(
        <div className="popover nb-slash" style={{ left: Math.min(slash.coords.left, window.innerWidth - 280), top: Math.min(slash.coords.bottom + 8, window.innerHeight - 340) }} role="listbox">
          <div className="popover-title">Insert block</div>
          <div className="menu">
            {items.map((item, i) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  className={`menu-item ${i === slash.index ? 'focused' : ''}`}
                  onMouseDown={(e) => { e.preventDefault(); runSlash(item) }}
                  onMouseMove={() => slash.index !== i && setSlash({ ...slash, index: i })}
                >
                  <Icon /> <span>{item.label}</span>{item.hint && <span className="hint">{item.hint}</span>}
                </button>
              )
            })}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
})

function BubbleContent({ editor, onLink }) {
  const st = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      bold: ed.isActive('bold'), italic: ed.isActive('italic'), underline: ed.isActive('underline'),
      strike: ed.isActive('strike'), link: ed.isActive('link'),
    }),
  })
  const btn = (name, Icon, label, run) => (
    <button
      className={`icon-btn sm ${st[name] ? 'active' : ''}`}
      aria-label={label}
      aria-pressed={st[name]}
      onMouseDown={(e) => { e.preventDefault(); run() }}
    >
      <Icon />
    </button>
  )
  return (
    <div className="nb-bubble">
      {btn('bold', Bold, 'Bold', () => editor.chain().focus().toggleBold().run())}
      {btn('italic', Italic, 'Italic', () => editor.chain().focus().toggleItalic().run())}
      {btn('underline', UIcon, 'Underline', () => editor.chain().focus().toggleUnderline().run())}
      {btn('strike', Strikethrough, 'Strikethrough', () => editor.chain().focus().toggleStrike().run())}
      <span className="nb-bubble-sep" />
      {HIGHLIGHT_COLORS.slice(0, 4).map((c) => (
        <button key={c.key} className="swatch small" style={{ background: c.key }} aria-label={`Highlight ${c.label}`} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleHighlight({ color: c.key }).run() }} />
      ))}
      <button className="icon-btn sm" aria-label="Remove highlight" onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().unsetHighlight().unsetBackgroundColor().run() }}><Highlighter /></button>
      <span className="nb-bubble-sep" />
      {btn('link', Link2, 'Link', onLink)}
    </div>
  )
}

function filterSlash(q) {
  const term = (q || '').toLowerCase()
  if (!term) return SLASH_ITEMS
  return SLASH_ITEMS.filter((i) => `${i.label} ${i.keywords || ''}`.toLowerCase().includes(term))
}

export default PageEditor
