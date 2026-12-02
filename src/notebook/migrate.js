/**
 * Convert notebook HTML written by the old execCommand editor into markup
 * the Tiptap schema understands. Safe to run on already-migrated content.
 */
const SIZE_MAP = { 1: '12px', 2: '14px', 3: null, 4: '22px', 5: '28px', 6: '32px', 7: '40px' }

export function migrateLegacyHtml(html) {
  if (!html || !/<(div|font|input|span)[\s>]/i.test(html)) return html || ''
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const body = doc.body

  // <font face size color> → <span style>
  body.querySelectorAll('font').forEach((font) => {
    const span = doc.createElement('span')
    const styles = []
    if (font.getAttribute('face')) styles.push(`font-family: ${font.getAttribute('face')}`)
    if (font.getAttribute('color')) styles.push(`color: ${font.getAttribute('color')}`)
    const size = SIZE_MAP[font.getAttribute('size')]
    if (size) styles.push(`font-size: ${size}`)
    if (styles.length) span.setAttribute('style', styles.join('; '))
    span.append(...font.childNodes)
    font.replaceWith(span)
  })

  // background-color spans → <mark data-color>
  body.querySelectorAll('span[style*="background"]').forEach((span) => {
    const bg = span.style.backgroundColor
    if (!bg || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') { span.style.backgroundColor = ''; return }
    const mark = doc.createElement('mark')
    mark.setAttribute('data-color', bg)
    mark.setAttribute('style', `background-color: ${bg}; color: inherit`)
    span.style.backgroundColor = ''
    if (span.getAttribute('style')?.trim()) {
      mark.append(span.cloneNode(true))
      span.replaceWith(mark)
    } else {
      mark.append(...span.childNodes)
      span.replaceWith(mark)
    }
  })

  // Checklists: ul.notebook-checklist > li > label > input + span
  body.querySelectorAll('ul.notebook-checklist').forEach((ul) => {
    const list = doc.createElement('ul')
    list.setAttribute('data-type', 'taskList')
    ul.querySelectorAll(':scope > li').forEach((li) => {
      const input = li.querySelector('input[type="checkbox"]')
      const item = doc.createElement('li')
      item.setAttribute('data-type', 'taskItem')
      item.setAttribute('data-checked', input?.hasAttribute('checked') || input?.checked ? 'true' : 'false')
      const p = doc.createElement('p')
      p.textContent = li.textContent.trim()
      item.append(p)
      list.append(item)
    })
    ul.replaceWith(list)
  })
  body.querySelectorAll('input').forEach((el) => el.remove())

  // Top-level <div> lines → <p>
  Array.from(body.children).forEach((el) => {
    if (el.tagName === 'DIV') {
      const p = doc.createElement('p')
      if (el.getAttribute('style')) p.setAttribute('style', el.getAttribute('style'))
      if (el.innerHTML.trim() === '<br>') p.innerHTML = ''
      else p.innerHTML = el.innerHTML
      el.replaceWith(p)
    }
  })

  // Stray top-level text → paragraph
  Array.from(body.childNodes).forEach((node) => {
    if (node.nodeType === 3 && node.textContent.trim()) {
      const p = doc.createElement('p')
      p.textContent = node.textContent
      node.replaceWith(p)
    }
  })

  return body.innerHTML
}
