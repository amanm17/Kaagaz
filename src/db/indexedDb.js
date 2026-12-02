import Dexie from 'dexie'

export const db = new Dexie('kaagaz-local-reading-desk')

const v1 = {
  books: 'id,name,fileHash,lastPage,lastBookmarkId,totalPages,createdAt,updatedAt',
  files: 'bookId,blob,updatedAt',
  bookmarks: '++id,bookId,page,type,title,flowerPreset,createdAt,updatedAt,isLastActive',
  notes: '++id,bookId,page,bookmarkId,highlightId,content,createdAt,updatedAt',
  highlights: '++id,bookId,page,text,color,rects,createdAt,updatedAt',
  assets: '++id,bookId,bookmarkId,kind,blob,createdAt',
  settings: 'key',
}

db.version(1).stores(v1)
db.version(2).stores({ ...v1, bookSettings: 'bookId' })
db.version(3).stores({
  ...v1,
  bookSettings: 'bookId',
  notebooks: '++id, title, createdAt, updatedAt, lastOpenedPage, defaultPageType',
  notebookPages: '++id, [notebookId+pageNumber], notebookId, pageNumber, pageType, pageShade, updatedAt',
  notebookAssets: '++id, [notebookId+pageNumber], notebookId, pageNumber, type, updatedAt',
})
// v4: format-aware library + compound note lookup
db.version(4).stores({
  ...v1,
  books: 'id,name,format,fileHash,lastPage,lastBookmarkId,totalPages,createdAt,updatedAt',
  notes: '++id,bookId,page,[bookId+page],bookmarkId,highlightId,content,createdAt,updatedAt',
  bookSettings: 'bookId',
  notebooks: '++id, title, createdAt, updatedAt, lastOpenedPage, defaultPageType',
  notebookPages: '++id, [notebookId+pageNumber], notebookId, pageNumber, pageType, pageShade, updatedAt',
  notebookAssets: '++id, [notebookId+pageNumber], notebookId, pageNumber, type, updatedAt',
}).upgrade((tx) => tx.table('books').toCollection().modify((b) => { if (!b.format) b.format = 'pdf' }))

// v5: handwriting on book pages — one record per page (fixed) or chapter (reflow)
db.version(5).stores({
  ...v1,
  books: 'id,name,format,fileHash,lastPage,lastBookmarkId,totalPages,createdAt,updatedAt',
  notes: '++id,bookId,page,[bookId+page],bookmarkId,highlightId,content,createdAt,updatedAt',
  bookSettings: 'bookId',
  notebooks: '++id, title, createdAt, updatedAt, lastOpenedPage, defaultPageType',
  notebookPages: '++id, [notebookId+pageNumber], notebookId, pageNumber, pageType, pageShade, updatedAt',
  notebookAssets: '++id, [notebookId+pageNumber], notebookId, pageNumber, type, updatedAt',
  inks: 'id, bookId, updatedAt',
})

// A newer Kaagaz opened in another tab: step aside so it can upgrade the database.
db.on('versionchange', () => {
  db.close()
  if (typeof window !== 'undefined') window.location.reload()
  return false
})
// This tab needs to upgrade but an older tab is still holding the database.
db.on('blocked', () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('kz-db-blocked'))
})

export async function saveSetting(key, value) {
  await db.settings.put({ key, value, updatedAt: Date.now() })
}

export async function getSetting(key, fallback) {
  const item = await db.settings.get(key)
  return item?.value ?? fallback
}

export async function getSettings(defaults) {
  const rows = await db.settings.bulkGet(Object.keys(defaults))
  const out = { ...defaults }
  rows.forEach((row) => { if (row && row.value !== undefined) out[row.key] = row.value })
  return out
}

/** Snapshot every record that belongs to a book so it can be restored (undo). */
export async function snapshotBook(bookId) {
  const [book, file, bookSettings, bookmarks, notes, highlights, assets, inks] = await Promise.all([
    db.books.get(bookId),
    db.files.get(bookId),
    db.bookSettings.get(bookId),
    db.bookmarks.where('bookId').equals(bookId).toArray(),
    db.notes.where('bookId').equals(bookId).toArray(),
    db.highlights.where('bookId').equals(bookId).toArray(),
    db.assets.where('bookId').equals(bookId).toArray(),
    db.inks.where('bookId').equals(bookId).toArray(),
  ])
  return { book, file, bookSettings, bookmarks, notes, highlights, assets, inks }
}

export async function deleteBook(bookId) {
  await db.transaction('rw', [db.books, db.files, db.bookSettings, db.bookmarks, db.notes, db.highlights, db.assets, db.inks], async () => {
    await Promise.all([
      db.bookmarks.where('bookId').equals(bookId).delete(),
      db.notes.where('bookId').equals(bookId).delete(),
      db.highlights.where('bookId').equals(bookId).delete(),
      db.assets.where('bookId').equals(bookId).delete(),
      db.inks.where('bookId').equals(bookId).delete(),
      db.files.delete(bookId),
      db.bookSettings.delete(bookId),
      db.books.delete(bookId),
    ])
  })
}

export async function restoreBook(snap) {
  await db.transaction('rw', [db.books, db.files, db.bookSettings, db.bookmarks, db.notes, db.highlights, db.assets, db.inks], async () => {
    if (snap.book) await db.books.put(snap.book)
    if (snap.file) await db.files.put(snap.file)
    if (snap.bookSettings) await db.bookSettings.put(snap.bookSettings)
    await db.bookmarks.bulkPut(snap.bookmarks)
    await db.notes.bulkPut(snap.notes)
    await db.highlights.bulkPut(snap.highlights)
    await db.assets.bulkPut(snap.assets)
    if (snap.inks?.length) await db.inks.bulkPut(snap.inks)
  })
}

export async function snapshotNotebook(id) {
  const [notebook, pages, assets] = await Promise.all([
    db.notebooks.get(id),
    db.notebookPages.where('notebookId').equals(id).toArray(),
    db.notebookAssets.where('notebookId').equals(id).toArray(),
  ])
  return { notebook, pages, assets }
}

export async function deleteNotebook(id) {
  await db.transaction('rw', [db.notebooks, db.notebookPages, db.notebookAssets], async () => {
    await db.notebookPages.where('notebookId').equals(id).delete()
    await db.notebookAssets.where('notebookId').equals(id).delete()
    await db.notebooks.delete(id)
  })
}

export async function restoreNotebook(snap) {
  await db.transaction('rw', [db.notebooks, db.notebookPages, db.notebookAssets], async () => {
    if (snap.notebook) await db.notebooks.put(snap.notebook)
    await db.notebookPages.bulkPut(snap.pages)
    await db.notebookAssets.bulkPut(snap.assets)
  })
}

export async function markLastBookmark(bookId, bookmarkId, page) {
  await db.transaction('rw', db.bookmarks, db.books, async () => {
    await db.bookmarks.where('bookId').equals(bookId).modify((b) => { b.isLastActive = b.id === bookmarkId })
    await db.books.update(bookId, { lastBookmarkId: bookmarkId, lastPage: page, updatedAt: Date.now() })
  })
}
