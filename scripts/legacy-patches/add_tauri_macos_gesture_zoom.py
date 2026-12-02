from pathlib import Path
import shutil
import time

root = Path.cwd()
backup = root.parent / f"kaagaz-backup-before-tauri-macos-gesture-zoom-{int(time.time())}"
print(f"Creating backup at: {backup}")
shutil.copytree(root, backup)

pdf = Path("src/components/PdfReader.jsx")
notebook = Path("src/components/NotebookEditor.jsx")

# ------------------------------------------------------------
# 1. PDF Reader: add macOS WebKit gesture zoom support
# ------------------------------------------------------------
s = pdf.read_text()

if "Kaagaz macOS/Tauri gesture zoom for PDF reader" not in s:
    marker = """  // Kaagaz trackpad pinch zoom for PDF reader"""

    if marker in s:
        insert_at = s.find(marker)
        existing_start = insert_at
        existing_end = s.find("\n\n", s.find("  }, [])", existing_start))
        if existing_end != -1:
            existing_end += 2
            s = s[:existing_start] + s[existing_end:]

    insertion_marker = """  useEffect(() => {
    saveSetting('fitToScreen', fitToScreen)
  }, [showProgress, flipMode, viewMode, showArrows, toolbarPosition, brightness, jacket, zoom, fitToScreen])"""

    effect = insertion_marker + """

  // Kaagaz macOS/Tauri gesture zoom for PDF reader
  useEffect(() => {
    let gestureStartZoom = 1

    function clampZoom(value) {
      return Math.max(0.65, Math.min(1.85, Number(value.toFixed(3))))
    }

    function applyZoom(nextZoom) {
      setFitToScreen(false)
      setZoom(clampZoom(nextZoom))
    }

    function handleWheelZoom(event) {
      if (!event.ctrlKey && !event.metaKey) return

      event.preventDefault()

      const direction = event.deltaY > 0 ? -1 : 1
      const step = event.shiftKey ? 0.025 : 0.045

      setFitToScreen(false)
      setZoom((current) => clampZoom(current + direction * step))
    }

    function handleGestureStart(event) {
      event.preventDefault()
      gestureStartZoom = zoom
      setFitToScreen(false)
    }

    function handleGestureChange(event) {
      event.preventDefault()

      const scale = Number(event.scale || 1)
      if (!Number.isFinite(scale) || scale <= 0) return

      applyZoom(gestureStartZoom * scale)
    }

    function handleGestureEnd(event) {
      event.preventDefault()
    }

    window.addEventListener('wheel', handleWheelZoom, { passive: false })
    window.addEventListener('gesturestart', handleGestureStart, { passive: false })
    window.addEventListener('gesturechange', handleGestureChange, { passive: false })
    window.addEventListener('gestureend', handleGestureEnd, { passive: false })

    return () => {
      window.removeEventListener('wheel', handleWheelZoom)
      window.removeEventListener('gesturestart', handleGestureStart)
      window.removeEventListener('gesturechange', handleGestureChange)
      window.removeEventListener('gestureend', handleGestureEnd)
    }
  }, [zoom])"""

    if insertion_marker not in s:
        raise SystemExit("Could not find PdfReader settings effect insertion point.")

    s = s.replace(insertion_marker, effect, 1)
    pdf.write_text(s)
    print("PDF macOS/Tauri gesture zoom added.")
else:
    print("PDF macOS/Tauri gesture zoom already present.")

# ------------------------------------------------------------
# 2. Notebook Editor: add macOS WebKit gesture zoom support
# ------------------------------------------------------------
s = notebook.read_text()

if "Kaagaz macOS/Tauri gesture zoom for notebooks" not in s:
    # Remove prior simple wheel zoom if present.
    marker = """  // Kaagaz trackpad pinch zoom for notebooks"""
    if marker in s:
        insert_at = s.find(marker)
        existing_start = insert_at
        existing_end = s.find("\n\n", s.find("  }, [])", existing_start))
        if existing_end != -1:
            existing_end += 2
            s = s[:existing_start] + s[existing_end:]

    insertion_marker = """  useEffect(() => { activeBlockIdRef.current = activeBlockId }, [activeBlockId])"""

    effect = insertion_marker + """

  // Kaagaz macOS/Tauri gesture zoom for notebooks
  useEffect(() => {
    let gestureStartZoom = 1

    function clampZoom(value) {
      return Math.max(0.70, Math.min(1.40, Number(value.toFixed(3))))
    }

    function applyZoom(nextZoom) {
      setFitNotebook(false)
      setNotebookZoom(clampZoom(nextZoom))
    }

    function handleWheelZoom(event) {
      if (!event.ctrlKey && !event.metaKey) return

      event.preventDefault()

      const direction = event.deltaY > 0 ? -1 : 1
      const step = event.shiftKey ? 0.025 : 0.045

      setFitNotebook(false)
      setNotebookZoom((current) => clampZoom(current + direction * step))
    }

    function handleGestureStart(event) {
      event.preventDefault()
      gestureStartZoom = notebookZoom
      setFitNotebook(false)
    }

    function handleGestureChange(event) {
      event.preventDefault()

      const scale = Number(event.scale || 1)
      if (!Number.isFinite(scale) || scale <= 0) return

      applyZoom(gestureStartZoom * scale)
    }

    function handleGestureEnd(event) {
      event.preventDefault()
    }

    window.addEventListener('wheel', handleWheelZoom, { passive: false })
    window.addEventListener('gesturestart', handleGestureStart, { passive: false })
    window.addEventListener('gesturechange', handleGestureChange, { passive: false })
    window.addEventListener('gestureend', handleGestureEnd, { passive: false })

    return () => {
      window.removeEventListener('wheel', handleWheelZoom)
      window.removeEventListener('gesturestart', handleGestureStart)
      window.removeEventListener('gesturechange', handleGestureChange)
      window.removeEventListener('gestureend', handleGestureEnd)
    }
  }, [notebookZoom])"""

    if insertion_marker not in s:
      raise SystemExit("Could not find NotebookEditor activeBlockId effect insertion point.")

    s = s.replace(insertion_marker, effect, 1)
    notebook.write_text(s)
    print("Notebook macOS/Tauri gesture zoom added.")
else:
    print("Notebook macOS/Tauri gesture zoom already present.")

print(f"Backup created at: {backup}")
