import {
  Pilcrow, Heading1, Heading2, Heading3, List, ListOrdered, ListChecks, Quote, Code2, Minus, Table2, ImagePlus, TextCursorInput, CalendarDays,
} from 'lucide-react'

export const SLASH_ITEMS = [
  { id: 'text', label: 'Text', icon: Pilcrow, keywords: 'paragraph body', run: (c) => c.setParagraph() },
  { id: 'h1', label: 'Heading 1', icon: Heading1, hint: '#', keywords: 'title big', run: (c) => c.setHeading({ level: 1 }) },
  { id: 'h2', label: 'Heading 2', icon: Heading2, hint: '##', keywords: 'subtitle', run: (c) => c.setHeading({ level: 2 }) },
  { id: 'h3', label: 'Heading 3', icon: Heading3, hint: '###', keywords: 'small', run: (c) => c.setHeading({ level: 3 }) },
  { id: 'bullets', label: 'Bulleted list', icon: List, hint: '-', keywords: 'ul unordered', run: (c) => c.toggleBulletList() },
  { id: 'numbers', label: 'Numbered list', icon: ListOrdered, hint: '1.', keywords: 'ol ordered', run: (c) => c.toggleOrderedList() },
  { id: 'tasks', label: 'Checklist', icon: ListChecks, hint: '[ ]', keywords: 'todo task', run: (c) => c.toggleTaskList() },
  { id: 'quote', label: 'Quote', icon: Quote, hint: '>', keywords: 'blockquote', run: (c) => c.toggleBlockquote() },
  { id: 'code', label: 'Code block', icon: Code2, hint: '```', keywords: 'pre', run: (c) => c.toggleCodeBlock() },
  { id: 'divider', label: 'Divider', icon: Minus, hint: '---', keywords: 'hr rule line', run: (c) => c.setHorizontalRule() },
  { id: 'table', label: 'Table', icon: Table2, keywords: 'grid rows columns', run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  { id: 'date', label: "Today's date", icon: CalendarDays, keywords: 'date day', run: (c) => c.insertContent(new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) },
  { id: 'image', label: 'Image', icon: ImagePlus, keywords: 'picture photo', external: true },
  { id: 'textbox', label: 'Floating text box', icon: TextCursorInput, keywords: 'sticky free box', external: true },
]
