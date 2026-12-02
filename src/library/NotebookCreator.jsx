import { useEffect, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { db } from '../db/indexedDb'
import { Modal, useToast, useModalClose } from '../ui/feedback'
import { COVERS, PAGE_TYPES, PAGE_SHADES } from '../notebook/constants'
import { blobToDataUrl, compressImage } from '../lib/files'

export default function NotebookCreator({ open, onClose, onSaved, editNotebook = null }) {
  const [title, setTitle] = useState('')
  const [coverType, setCoverType] = useState('walnut')
  const [coverValue, setCoverValue] = useState('')
  const [pageType, setPageType] = useState('ruled')
  const [pageShade, setPageShade] = useState('cream')
  const [saving, setSaving] = useState(false)
  const toast = useToast()
  const editing = Boolean(editNotebook?.id)

  useEffect(() => {
    if (!open) return
    setTitle(editNotebook?.title || '')
    setCoverType(editNotebook?.coverType || 'walnut')
    setCoverValue(editNotebook?.coverValue || '')
    setPageType(editNotebook?.defaultPageType || 'ruled')
    setPageShade(editNotebook?.defaultPageShade || 'cream')
  }, [open, editNotebook])

  if (!open) return null

  async function pickCover(file) {
    if (!file?.type?.startsWith('image/')) return toast('Please choose an image file.')
    const small = await compressImage(file, 900, 0.85, 'image/jpeg')
    setCoverValue(await blobToDataUrl(small || file))
    setCoverType('custom')
  }

  async function save(e) {
    e?.preventDefault()
    const clean = title.trim()
    if (!clean || saving) return
    setSaving(true)
    try {
      const now = Date.now()
      const patch = {
        title: clean,
        coverType: coverType === 'custom' && !coverValue ? 'walnut' : coverType,
        coverValue: coverType === 'custom' ? coverValue : '',
        defaultPageType: pageType,
        defaultPageShade: pageShade,
        updatedAt: now,
      }
      if (editing) {
        await db.notebooks.update(editNotebook.id, patch)
        onSaved?.(editNotebook.id, true)
        toast('Notebook updated.')
      } else {
        const id = await db.notebooks.add({ type: 'notebook', ...patch, pageCount: 1, lastOpenedPage: 1, createdAt: now })
        await db.notebookPages.add({ notebookId: id, pageNumber: 1, pageType, pageShade, content: '', createdAt: now, updatedAt: now })
        onSaved?.(id, false)
      }
    } catch (err) {
      console.error(err)
      toast(`Could not save the notebook: ${err?.message || 'unknown error'}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal onClose={onClose} wide labelledBy="nb-title">
      <form className="nb-creator" onSubmit={save}>
        <div className="nb-creator-preview">
          <div className={`nb-preview-cover cover-${coverType}`} style={coverType === 'custom' && coverValue ? { backgroundImage: `url(${coverValue})` } : undefined}>
            <span className="nb-label"><strong>{title || 'Untitled'}</strong><small>notebook</small></span>
            <span className="nb-band" />
          </div>
          <div className={`nb-preview-page page-${pageType} shade-${pageShade}`} />
        </div>
        <div className="nb-creator-fields">
          <span className="hand nb-kicker">{editing ? 'a fresh coat of paint' : 'a blank book, just for you'}</span>
          <h2 id="nb-title">{editing ? 'Notebook settings' : 'New notebook'}</h2>
          <label className="field">
            <span>Title</span>
            <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Field notes, ideas, a diary…" />
          </label>
          <div className="field">
            <span>Cover</span>
            <div className="cover-swatches">
              {COVERS.map((c) => (
                <button type="button" key={c.key} className={`cover-swatch cover-${c.key} ${coverType === c.key ? 'active' : ''}`} onClick={() => setCoverType(c.key)} data-tip={c.label} aria-label={c.label} />
              ))}
              <label className={`cover-swatch upload ${coverType === 'custom' ? 'active' : ''}`} data-tip="Your own image" style={coverValue ? { backgroundImage: `url(${coverValue})` } : undefined}>
                {!coverValue && <ImagePlus size={16} />}
                <input type="file" accept="image/*" hidden onChange={(e) => pickCover(e.target.files?.[0])} />
              </label>
              {coverValue && (
                <button type="button" className="icon-btn sm" aria-label="Remove custom cover" data-tip="Remove image" onClick={() => { setCoverValue(''); if (coverType === 'custom') setCoverType('walnut') }}><X /></button>
              )}
            </div>
          </div>
          <div className="field">
            <span>Paper</span>
            <div className="segmented">
              {PAGE_TYPES.map((t) => (
                <button type="button" key={t.key} className={pageType === t.key ? 'active' : ''} onClick={() => setPageType(t.key)}>{t.label}</button>
              ))}
            </div>
          </div>
          <div className="field">
            <span>Shade</span>
            <div className="swatches">
              {PAGE_SHADES.map((s) => (
                <button type="button" key={s.key} className={`swatch ${pageShade === s.key ? 'active' : ''}`} style={{ background: s.color }} onClick={() => setPageShade(s.key)} data-tip={s.label} aria-label={s.label} />
              ))}
            </div>
          </div>
          {editing && <p className="muted small-note">Paper and shade apply to new pages. Existing pages keep their own look.</p>}
          <div className="modal-actions">
            <CancelButton />
            <button type="submit" className="btn small primary" disabled={!title.trim() || saving}><span>{editing ? 'Save changes' : 'Create notebook'}</span></button>
          </div>
        </div>
      </form>
    </Modal>
  )
}

function CancelButton() {
  const close = useModalClose()
  return <button type="button" className="btn-plain" onClick={close}>Cancel</button>
}
