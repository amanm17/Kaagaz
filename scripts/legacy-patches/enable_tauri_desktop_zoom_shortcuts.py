from pathlib import Path
import shutil
import time
import json

root = Path.cwd()
backup = root.parent / f"kaagaz-backup-before-tauri-desktop-zoom-shortcuts-{int(time.time())}"
print(f"Creating backup at: {backup}")
shutil.copytree(root, backup)

conf = Path("src-tauri/tauri.conf.json")
pdf = Path("src/components/PdfReader.jsx")
notebook = Path("src/components/NotebookEditor.jsx")

# ------------------------------------------------------------
# 1. Enable webview native zoom hotkeys in tauri.conf.json where supported.
# ------------------------------------------------------------
data = json.loads(conf.read_text())

windows = data.setdefault("app", {}).setdefault("windows", [])
if windows:
    windows[0]["zoomHotkeysEnabled"] = True

conf.write_text(json.dumps(data, indent=2) + "\n")

# ------------------------------------------------------------
# 2. Add Tauri permission for set webview zoom, if capability file exists.
# ------------------------------------------------------------
cap_dir = Path("src-tauri/capabilities")
cap_dir.mkdir(parents=True, exist_ok=True)

default_cap = cap_dir / "default.json"
if default_cap.exists():
    cap = json.loads(default_cap.read_text())
else:
    cap = {
        "$schema": "../gen/schemas/desktop-schema.json",
        "identifier": "default",
        "description": "Default permissions for Kaagaz",
        "windows": ["main"],
        "permissions": ["core:default"]
    }

permissions = cap.setdefault("permissions", [])
if "core:webview:allow-set-webview-zoom" not in permissions:
    permissions.append("core:webview:allow-set-webview-zoom")

default_cap.write_text(json.dumps(cap, indent=2) + "\n")

# ------------------------------------------------------------
# 3. Add dependable Cmd/Ctrl keyboard zoom shortcuts to PDF reader.
# ------------------------------------------------------------
s = pdf.read_text()

if "Kaagaz desktop keyboard zoom shortcuts for PDF reader" not in s:
    marker = """  useEffect(() => {
    saveSetting('fitToScreen', fitToScreen)
  }, [showProgress, flipMode, viewMode, showArrows, toolbarPosition, brightness, jacket, zoom, fitToScreen])"""

    effect = marker + """

  // Kaagaz desktop keyboard zoom shortcuts for PDF reader
  useEffect(() => {
    function handleDesktopZoomKeys(event) {
      if (!event.metaKey && !event.ctrlKey) return

      const key = event.key

      if (key === '+' || key === '=' || key === '-') {
        event.preventDefault()
        setFitToScreen(false)
        setZoom((current) => {
          const delta = key === '-' ? -0.08 : 0.08
          return Math.max(0.65, Math.min(1.85, Number((current + delta).toFixed(2))))
        })
      }

      if (key === '0') {
        event.preventDefault()
        setFitToScreen(true)
        setZoom(1)
      }
    }

    window.addEventListener('keydown', handleDesktopZoomKeys)
    return () => window.removeEventListener('keydown', handleDesktopZoomKeys)
  }, [])"""

    if marker not in s:
        raise SystemExit("Could not find PdfReader saveSetting effect.")
    s = s.replace(marker, effect, 1)
    pdf.write_text(s)

# ------------------------------------------------------------
# 4. Add dependable Cmd/Ctrl keyboard zoom shortcuts to notebooks.
# ------------------------------------------------------------
s = notebook.read_text()

if "Kaagaz desktop keyboard zoom shortcuts for notebooks" not in s:
    marker = """  useEffect(() => { activeBlockIdRef.current = activeBlockId }, [activeBlockId])"""

    effect = marker + """

  // Kaagaz desktop keyboard zoom shortcuts for notebooks
  useEffect(() => {
    function handleDesktopZoomKeys(event) {
      if (!event.metaKey && !event.ctrlKey) return

      const key = event.key

      if (key === '+' || key === '=' || key === '-') {
        event.preventDefault()
        setFitNotebook(false)
        setNotebookZoom((current) => {
          const delta = key === '-' ? -0.06 : 0.06
          return Math.max(0.70, Math.min(1.40, Number((current + delta).toFixed(2))))
        })
      }

      if (key === '0') {
        event.preventDefault()
        setFitNotebook(true)
        setNotebookZoom(viewMode === 'spread' ? 0.83 : 1)
      }
    }

    window.addEventListener('keydown', handleDesktopZoomKeys)
    return () => window.removeEventListener('keydown', handleDesktopZoomKeys)
  }, [viewMode])"""

    if marker not in s:
        raise SystemExit("Could not find NotebookEditor activeBlockId effect.")
    s = s.replace(marker, effect, 1)
    notebook.write_text(s)

print("Tauri desktop zoom shortcut support applied.")
print(f"Backup created at: {backup}")
