import { marked } from 'marked'
import { sanitizeHtml, escapeHtml, htmlToText } from './sanitize'

const CHAPTER_RE = /^\s*(chapter|part|book|prologue|epilogue|preface|introduction|afterword|section)\b[^\n]{0,80}$/i
const CHUNK = 36000

async function readText(blob) {
  const buf = await blob.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}

function paragraphsToHtml(block) {
  return block
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join('\n')
}

function chunkByLength(text, label) {
  const parts = []
  let rest = text
  while (rest.length > CHUNK * 1.3) {
    let cut = rest.lastIndexOf('\n\n', CHUNK)
    if (cut < CHUNK * 0.5) cut = CHUNK
    parts.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  parts.push(rest)
  return parts.map((body, i) => ({ title: parts.length > 1 ? `${label} ${i + 1}` : label, body }))
}

function splitPlainText(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const chapters = []
  let current = { title: 'Opening', lines: [] }
  for (const line of lines) {
    if (CHAPTER_RE.test(line) && line.trim().length < 90) {
      if (current.lines.join('').trim()) chapters.push(current)
      current = { title: line.trim(), lines: [] }
    } else {
      current.lines.push(line)
    }
  }
  if (current.lines.join('').trim()) chapters.push(current)
  const sections = chapters.length > 1
    ? chapters.flatMap((c) => chunkByLength(c.lines.join('\n'), c.title))
    : chunkByLength(text.replace(/\r\n?/g, '\n'), 'Part')
  return sections.map((s) => ({
    title: s.title,
    html: `${chapters.length > 1 ? `<h2>${escapeHtml(s.title)}</h2>` : ''}${paragraphsToHtml(s.body)}`,
  }))
}

function splitMarkdown(md) {
  const html = sanitizeHtml(marked.parse(md, { gfm: true, breaks: false }))
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const nodes = Array.from(doc.body.childNodes)
  const h1s = doc.body.querySelectorAll(':scope > h1').length
  const splitTag = h1s > 1 ? 'H1' : doc.body.querySelectorAll(':scope > h2').length > 1 ? 'H2' : null
  const sections = []
  let current = { title: doc.body.querySelector('h1,h2,h3')?.textContent?.trim() || 'Document', parts: [] }
  for (const node of nodes) {
    if (splitTag && node.nodeName === splitTag && current.parts.length) {
      sections.push(current)
      current = { title: node.textContent.trim() || 'Section', parts: [] }
    } else if (splitTag && node.nodeName === splitTag) {
      current.title = node.textContent.trim() || current.title
    }
    current.parts.push(node.outerHTML ?? escapeHtml(node.textContent || ''))
  }
  sections.push(current)
  return sections.map((s) => ({ title: s.title, html: s.parts.join('\n') }))
}

export async function openText(blob, format) {
  const text = await readText(blob)
  const sections = format === 'md' ? splitMarkdown(text) : splitPlainText(text)
  const firstHeading = format === 'md' ? (text.match(/^#\s+(.+)$/m)?.[1] || '') : ''
  return {
    format,
    layout: 'reflow',
    title: firstHeading,
    author: '',
    chapters: sections.map((s) => ({ title: s.title, size: s.html.length })),
    toc: sections.map((s, i) => ({ title: s.title, chapter: i, anchor: null, children: [] })),
    async loadChapter(i) { return { html: sections[i]?.html || '' } },
    async getChapterText(i) { return htmlToText(sections[i]?.html || '') },
    async cover() { return null },
    destroy() {},
  }
}
