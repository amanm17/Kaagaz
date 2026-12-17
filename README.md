# Kaagaz

Kaagaz is a local-first reading desk. Drop in a book and it becomes a personal copy you can highlight, annotate, bookmark and come back to. Everything (files, highlights, notes, progress, notebooks) is stored in this browser's IndexedDB. Nothing is uploaded.

## What it reads

| Format | Layout | Notes |
| --- | --- | --- |
| PDF | Fixed pages | Text selection, search, outline, thumbnails (pdf.js) |
| EPUB | Reflowable | EPUB 2 & 3, table of contents, internal links, cover art |
| Markdown (.md) | Reflowable | Split into chapters at headings |
| Plain text (.txt) | Reflowable | Detects "Chapter …" headings, otherwise splits into parts |
| CBZ comics | Fixed pages | Images in natural order |
| Images (PNG, JPG, WebP, GIF, AVIF) | Fixed page | Single-page "book" |

Each format is behind one small adapter in `src/lib/docs/`. Adding a new format means writing one `open…()` function that returns either a fixed-layout or reflow document.

## Features

**Desk (library)**: drop files anywhere, multi-file import, search, filter and sort, "pick up where you left off", finished stamps, generated covers, rename/remove with undo.

**Reader**
- Select text for a floating menu: six highlight colours, four underline styles, margin notes, copy, find in book
- Pages only: mark an area (`A`) and pin sticky notes anywhere (`N`)
- Contents with chapters and page thumbnails, full-text search, bookmarks with pressed-flower keepsakes or your own image
- One or two pages, fit page/width/zoom, sepia/night page tones, dimming
- EPUB/text: typeface, size, spacing, margins, justification, paper/sepia/night
- Curl/slide/no page turns, swipe and trackpad turning, scrubbable progress bar
- Undo/redo for every annotation, export annotations to Markdown, save a page as PNG
- Reading time per book, focus timer, focus mode (full screen)
- `⌘/Ctrl K` command palette and `?` keyboard shortcut sheet everywhere

**Notebooks**: ruled/dotted/grid/plain paper in five shades, cloth covers, Tiptap rich-text editor (headings, lists, checklists, quotes, code, tables, images, links, colours, highlights, fonts, sizes, alignment), `/` block menu, selection toolbar, Markdown shortcuts, floating text boxes, one/two-page view, page grid, duplicate/delete page with undo, print/PDF and HTML export. Notebooks written in older Kaagaz builds are migrated automatically.

## Design

Paper-first: warm cream canvas, chocolate ink, tangerine accents, outlined "paper sticker" buttons and ruled index cards. The original walnut desk lives on as a dark theme (moon button). All tokens are in `src/styles/tokens.css`.

## Project layout

```
src/
  App.jsx               routes: library / reader / notebook (lazy loaded)
  db/indexedDb.js       Dexie schema (v4) + snapshot/restore helpers for undo
  lib/files.js          format detection, hashing, image helpers
  lib/docs/             format adapters (pdf, epub, text/markdown, comic/image)
  lib/importBooks.js    import pipeline (fingerprint, metadata, cover)
  library/              desk, shelf, notebook creator, original artwork
  reader/               Reader shell, FixedView, ReflowView, panels, selection menu
  notebook/             NotebookEditor, PageEditor (Tiptap), toolbar, slash menu, migration
  ui/                   dialogs, toasts, popovers, command palette, hotkeys, Esc layers
  styles/               tokens, base, motion, library, reader, notebook, covers
```

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # outputs dist/
npm run tauri:dev  # desktop shell (optional)
```

Deploy `dist/` as a static site (Cloudflare Pages/Workers: build `npm run build`, output `dist`).

The live site is deployed by hand with Wrangler:

```bash
npm run build
npx wrangler deploy --assets=./dist --name kaagaz --compatibility-date 2026-12-01
```

## Desktop app (macOS)

`src-tauri/` wraps the same web app in a native window:

- walnut window with the traffic lights tucked into the header (overlay title bar)
- open books from Finder: double-click, **Open With → Kaagaz**, or drop a file on the Dock icon
  (PDF, EPUB, CBZ, Markdown)
- exports (notes, page images, notebooks) go through a real **Save** dialog
- Focus mode makes the window full screen; web links open in your browser

Build it on the Mac (needs Rust and Xcode's command-line tools):

```bash
npm install
npm run tauri:build
```

The app lands in `src-tauri/target/release/bundle/macos/Kaagaz.app` and the installer in
`src-tauri/target/release/bundle/dmg/`. To change the icon, put a 1024×1024 PNG somewhere and run
`npx tauri icon path/to/icon.png`.
