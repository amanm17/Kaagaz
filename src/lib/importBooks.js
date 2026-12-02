import { db } from '../db/indexedDb'
import { detectFormat, hashFile, stripExtension, FORMATS } from './files'
import { openDocument, makeThumbnail, THUMB_VERSION } from './docs'

/**
 * Import files into the local library. Returns { added: [ids], skipped: [names] }.
 * Each file is fingerprinted so re-adding the same book keeps its reading layer.
 */
export async function importFiles(fileList, onProgress) {
  const files = Array.from(fileList || [])
  const added = []
  const skipped = []
  for (const [i, file] of files.entries()) {
    const format = detectFormat(file)
    if (!format) { skipped.push(file.name); continue }
    onProgress?.({ index: i, total: files.length, name: file.name })
    try {
      const id = await hashFile(file)
      const existing = await db.books.get(id)
      const now = Date.now()
      let meta = {}
      if (!existing) {
        const doc = await openDocument(file, format)
        meta = {
          name: ((format === 'epub' || format === 'md') && doc.title) ? doc.title.trim() : stripExtension(file.name),
          author: doc.author || '',
          totalPages: doc.layout === 'fixed' ? doc.pageCount : 0,
          thumbnail: await makeThumbnail(doc),
        }
        doc.destroy?.()
      }
      await db.books.put({
        id,
        fileHash: id,
        format,
        name: existing?.name || meta.name,
        author: existing?.author ?? meta.author ?? '',
        fileName: file.name,
        lastPage: existing?.lastPage || 1,
        location: existing?.location || null,
        progress: existing?.progress || 0,
        lastBookmarkId: existing?.lastBookmarkId || null,
        totalPages: existing?.totalPages || meta.totalPages || 0,
        thumbnail: existing?.thumbnail || meta.thumbnail || null,
        thumbVersion: existing ? existing.thumbVersion || 0 : THUMB_VERSION,
        finishedAt: existing?.finishedAt || null,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        openedAt: existing?.openedAt || null,
      })
      await db.files.put({ bookId: id, blob: file, updatedAt: now })
      added.push(id)
    } catch (err) {
      console.error('Import failed', file.name, err)
      skipped.push(file.name)
    }
  }
  return { added, skipped }
}

export function formatLabel(format) {
  return FORMATS[format]?.label || 'Book'
}

/** Re-make covers for books whose thumbnail is missing or came from an older build. */
export async function refreshCovers(onUpdate) {
  const books = await db.books.toArray()
  for (const b of books) {
    if (b.thumbVersion === THUMB_VERSION) continue
    try {
      const f = await db.files.get(b.id)
      if (!f?.blob) continue
      const doc = await openDocument(f.blob, b.format || 'pdf')
      const thumbnail = await makeThumbnail(doc)
      doc.destroy?.()
      await db.books.update(b.id, { thumbnail: thumbnail || b.thumbnail || null, thumbVersion: THUMB_VERSION })
      onUpdate?.(b.id, thumbnail)
    } catch (err) {
      console.warn('Cover refresh failed', b.name, err)
      await db.books.update(b.id, { thumbVersion: THUMB_VERSION })
    }
    await new Promise((r) => setTimeout(r, 60))
  }
}
