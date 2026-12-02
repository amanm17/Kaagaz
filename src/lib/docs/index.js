import { FORMATS, thumbnailFromBlob } from '../files'

/** Open any supported document. Heavy parsers load on demand. */
export async function openDocument(blob, format) {
  switch (format) {
    case 'pdf': return (await import('./pdfDoc')).openPdf(blob)
    case 'epub': return (await import('./epubDoc')).openEpub(blob)
    case 'md':
    case 'txt': return (await import('./textDoc')).openText(blob, format)
    case 'cbz': return (await import('./comicDoc')).openComic(blob)
    case 'image': return (await import('./comicDoc')).openImage(blob)
    default: throw new Error('This file type is not supported yet.')
  }
}

export function layoutOf(format) {
  return FORMATS[format]?.layout || 'fixed'
}

/** Build a library thumbnail (data URL) for a freshly opened document. */
export const THUMB_VERSION = 2

export async function makeThumbnail(doc) {
  try {
    // The book's own cover is its thumbnail: page 1 of a PDF, the EPUB cover image,
    // the first comic page or the image itself.
    if (doc.layout === 'fixed' && doc.format === 'pdf') return await doc.renderThumb(1, 360)
    let blob = doc.cover ? await doc.cover() : null
    if (!blob && doc.format === 'epub' && doc.firstImage) blob = await doc.firstImage()
    if (!blob) return null
    return await thumbnailFromBlob(blob, 360)
  } catch {
    return null
  }
}
