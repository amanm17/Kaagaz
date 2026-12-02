from pathlib import Path
import shutil
import time

root = Path.cwd()
backup = root.parent / f"kaagaz-backup-before-trackpad-pinch-zoom-{int(time.time())}"
print(f"Creating backup at: {backup}")
shutil.copytree(root, backup)

pdf = Path("src/components/PdfReader.jsx")
notebook = Path("src/components/NotebookEditor.jsx")

# ------------------------------------------------------------
# 1. PDF Reader pinch zoom
# ------------------------------------------------------------
s = pdf.read_text()

if "Kaagaz trackpad pinch zoom for PDF reader" not in s:
    marker = """  useEffect(() => {
    saveSetting('fitToScreen', fitToScreen)
  }, [showProgress, flipMode, viewMode, showArrows, toolbarPosition, brightness, jacket, zoom, fitToScreen])"""

    insert = marker + """

  // Kaagaz trackpad pinch zoom for PDF reader
  useEffect(() => {
    function handleTrackpadZoom(event) {
      // Chromium/Tauri usually exposes pinch gestures as wheel events with ctrlKey.
      // metaKey support keeps Cmd + trackpad/scroll behaviour useful on macOS too.
      if (!event.ctrlKey && !event.metaKey) return

      event.preventDefault()

      const direction = event.deltaY > 0 ? -1 : 1
      const step = event.shiftKey ? 0.03 : 0.06

      setFitToScreen(false)
      setZoom((current) => {
        const next = current + direction * step
        return Math.max(0.65, Math.min(1.85, Number(next.toFixed(2))))
      })
    }

    window.addEventListener('wheel', handleTrackpadZoom, { passive: false })
    return () => window.removeEventListener('wheel', handleTrackpadZoom)
  }, [])"""

    if marker not in s:
        raise SystemExit("Could not find PdfReader settings useEffect insertion point.")

    s = s.replace(marker, insert, 1)
    pdf.write_text(s)
    print("PDF reader trackpad zoom added.")
else:
    print("PDF reader trackpad zoom already present.")

# ------------------------------------------------------------
# 2. Notebook pinch zoom
# ------------------------------------------------------------
s = notebook.read_text()

if "Kaagaz trackpad pinch zoom for notebooks" not in s:
    marker = """  useEffect(() => { activeBlockIdRef.current = activeBlockId }, [activeBlockId])"""

    insert = marker + """

  // Kaagaz trackpad pinch zoom for notebooks
  useEffect(() => {
    function handleTrackpadZoom(event) {
      if (!event.ctrlKey && !event.metaKey) return

      event.preventDefault()

      const direction = event.deltaY > 0 ? -1 : 1
      const step = event.shiftKey ? 0.03 : 0.06

      setFitNotebook(false)
      setNotebookZoom((current) => {
        const next = current + direction * step
        return Math.max(0.70, Math.min(1.40, Number(next.toFixed(2))))
      })
    }

    window.addEventListener('wheel', handleTrackpadZoom, { passive: false })
    return () => window.removeEventListener('wheel', handleTrackpadZoom)
  }, [])"""

    if marker not in s:
        raise SystemExit("Could not find NotebookEditor activeBlockId useEffect insertion point.")

    s = s.replace(marker, insert, 1)
    notebook.write_text(s)
    print("Notebook trackpad zoom added.")
else:
    print("Notebook trackpad zoom already present.")

print(f"Backup created at: {backup}")
