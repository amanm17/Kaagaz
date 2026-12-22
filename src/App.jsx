import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { FeedbackProvider } from './ui/feedback'
import Library from './library/Library'
import { db } from './db/indexedDb'
import { listenForOpenedBooks, isDesktopApp } from './lib/desktop'
import Intro, { shouldPlayIntro } from './brand/Intro'
import EinkRefresh from './eink/EinkRefresh'
import { einkRefresh, installEinkHotkey } from './eink/eink'
import { importFiles } from './lib/importBooks'

const Reader = lazy(() => import('./reader/Reader'))
const NotebookEditor = lazy(() => import('./notebook/NotebookEditor'))

export default function App() {
  const [route, setRoute] = useState({ view: 'library' })
  const [intro, setIntro] = useState(shouldPlayIntro)
  const [arrive, setArrive] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.theme = 'walnut'
  }, [])
  useEffect(() => installEinkHotkey(), [])
  // on e-ink, moving between the desk, a book and a notebook is a full-screen refresh
  const firstRoute = useRef(true)
  useEffect(() => {
    if (firstRoute.current) { firstRoute.current = false; return }
    einkRefresh('full')
  }, [route.view, route.bookId, route.id])

  // Keep the browser's back button / iPad swipe-back meaningful
  useEffect(() => {
    const onPop = () => setRoute({ view: 'library' })
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const go = useCallback((next) => {
    if (next.view !== 'library') window.history.pushState({ kaagaz: next.view }, '')
    setRoute(next)
  }, [])

  const openBook = useCallback(async (bookId) => {
    await db.books.update(bookId, { openedAt: Date.now() })
    go({ view: 'reader', bookId })
  }, [go])

  // books opened from Finder go straight onto the desk; a single book opens right away
  useEffect(() => listenForOpenedBooks(async (files) => {
    const { added } = await importFiles(files)
    const ids = added.map((b) => b.id || b)
    if (ids.length === 1) openBook(ids[0])
    else setRoute({ view: 'library' })
  }), [openBook])

  const goHome = useCallback(() => {
    if (window.history.state?.kaagaz) window.history.back()
    else setRoute({ view: 'library' })
  }, [])

  return (
    <FeedbackProvider>
      {isDesktopApp && <div className="app-drag-strip" data-tauri-drag-region aria-hidden="true" />}
      <EinkRefresh />
      {intro && <Intro onLeave={() => setArrive(true)} onDone={() => setIntro(false)} />}
      <div className={arrive ? 'app-arrive' : undefined} onAnimationEnd={(e) => { if (e.target === e.currentTarget) setArrive(false) }}>
      <Suspense fallback={<div className="route-loading"><span className="hand">opening…</span></div>}>
        {route.view === 'library' && <Library onOpenBook={openBook} onOpenNotebook={(id) => go({ view: 'notebook', id })} />}
        {route.view === 'reader' && <Reader key={route.bookId} bookId={route.bookId} onHome={goHome} />}
        {route.view === 'notebook' && <NotebookEditor key={route.id} notebookId={route.id} onHome={goHome} />}
      </Suspense>
      </div>
    </FeedbackProvider>
  )
}
