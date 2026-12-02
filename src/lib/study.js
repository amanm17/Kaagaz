import { db, getSetting, saveSetting } from '../db/indexedDb'

/** Reading time: a per-day log (global) plus a running total per book. */

export function dayKey(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

let pending = { log: 0, books: {} }
let timer = null

export function recordStudy(bookId, seconds = 1) {
  pending.log += seconds
  pending.books[bookId] = (pending.books[bookId] || 0) + seconds
  if (!timer) timer = window.setTimeout(flushStudy, 15000)
}

export async function flushStudy() {
  window.clearTimeout(timer)
  timer = null
  const batch = pending
  pending = { log: 0, books: {} }
  if (!batch.log) return
  const log = await getSetting('studyLog', {})
  const key = dayKey()
  log[key] = (log[key] || 0) + batch.log
  // keep a year of history
  const keys = Object.keys(log).sort()
  while (keys.length > 400) delete log[keys.shift()]
  await saveSetting('studyLog', log)
  for (const [bookId, secs] of Object.entries(batch.books)) {
    const cur = await db.bookSettings.get(bookId)
    const timeSpent = (cur?.timeSpent || 0) + secs
    await db.bookSettings.put({ ...(cur || {}), bookId, timeSpent, updatedAt: Date.now() })
    await db.books.update(bookId, { timeSpent })
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushStudy)
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushStudy() })
}

export async function studySummary() {
  const log = await getSetting('studyLog', {})
  const today = new Date()
  const week = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(today.getDate() - i)
    week.push({ key: dayKey(d), label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), seconds: log[dayKey(d)] || 0, today: i === 0 })
  }
  let streak = 0
  for (let i = 0; i < 400; i++) {
    const d = new Date(today)
    d.setDate(today.getDate() - i)
    if ((log[dayKey(d)] || 0) >= 60) streak += 1
    else if (i > 0) break
  }
  const total = Object.values(log).reduce((a, b) => a + b, 0)
  return { week, weekTotal: week.reduce((a, b) => a + b.seconds, 0), today: log[dayKey()] || 0, streak, total }
}

export function fmtDuration(seconds, { short = false } = {}) {
  const s = Math.max(0, Math.round(seconds || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h) return short ? `${h}h ${m}m` : `${h}h ${String(m).padStart(2, '0')}m`
  if (m) return `${m}m`
  return s ? `${s}s` : '0m'
}
