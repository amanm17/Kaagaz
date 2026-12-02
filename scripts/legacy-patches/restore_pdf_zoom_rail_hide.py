from pathlib import Path
import shutil
import time
import re

root = Path.cwd()
backup = root.parent / f"kaagaz-backup-before-restore-pdf-zoom-hide-{int(time.time())}"
print(f"Creating backup at: {backup}")
shutil.copytree(root, backup)

pdf = Path("src/components/PdfReader.jsx")
theme = Path("src/styles/theme.css")

s = pdf.read_text()

# ------------------------------------------------------------
# 1. Add zoomRailHidden state near zoom/fit state.
# ------------------------------------------------------------
if "zoomRailHidden" not in s:
    s = s.replace(
        "  const [fitToScreen, setFitToScreen] = useState(true)",
        "  const [fitToScreen, setFitToScreen] = useState(true)\n  const [zoomRailHidden, setZoomRailHidden] = useState(false)",
        1
    )

# ------------------------------------------------------------
# 2. Replace PDF zoom rail with hide/show version.
# ------------------------------------------------------------
zoom_pattern = re.compile(
    r"""      <aside className="zoom-rail" aria-label="Zoom controls">[\s\S]*?      </aside>""",
    re.MULTILINE
)

new_zoom = """      <aside className={`zoom-rail ${zoomRailHidden ? 'is-hidden' : ''}`} aria-label="Zoom controls">
        {!zoomRailHidden && (
          <>
            <button className={`zoom-fit ${fitToScreen ? 'active' : ''}`} title="Fit page to screen" data-tooltip="Fit page" onClick={() => setFitToScreen((v) => !v)}>Fit</button>
            <input type="range" min="0.65" max="1.85" step="0.05" value={zoom} onChange={(e) => { setFitToScreen(false); setZoom(Number(e.target.value)) }} aria-label="Zoom PDF" />
            <span>{Math.round((fitToScreen ? 1 : zoom) * 100)}%</span>
            <button className="zoom-hide-btn" title="Hide magnification" data-tooltip="Hide magnification" onClick={() => setZoomRailHidden(true)}>›</button>
          </>
        )}

        {zoomRailHidden && (
          <button title="Show magnification" data-tooltip="Show magnification" className="zoom-peek" onClick={() => setZoomRailHidden(false)}>Zoom</button>
        )}
      </aside>"""

if zoom_pattern.search(s):
    s = zoom_pattern.sub(new_zoom, s, count=1)
else:
    raise SystemExit("Could not find PDF zoom-rail block in PdfReader.jsx.")

pdf.write_text(s)

# ------------------------------------------------------------
# 3. CSS to make PDF zoom rail behave like notebook zoom rail.
# ------------------------------------------------------------
with theme.open("a") as f:
    f.write(r"""

/* ---- PDF reader zoom rail hide/show restoration ---- */

.zoom-rail{
  transition:opacity .18s ease, transform .18s ease;
}

.zoom-rail.is-hidden{
  width:38px!important;
  min-width:38px!important;
  padding:8px 6px!important;
  opacity:.72;
}

.zoom-rail.is-hidden:hover{
  opacity:1;
}

.zoom-hide-btn{
  width:34px!important;
  height:30px!important;
  min-height:30px!important;
  display:grid!important;
  place-items:center!important;
  border:1px solid rgba(176,138,71,.24)!important;
  border-radius:999px!important;
  background:rgba(243,230,200,.07)!important;
  color:#d6bd8d!important;
  font-size:14px!important;
  font-weight:900!important;
  cursor:pointer!important;
}

.zoom-hide-btn:hover{
  border-color:rgba(252,220,139,.46)!important;
  color:#f4dfb9!important;
}

.zoom-peek{
  width:30px!important;
  height:72px!important;
  display:grid!important;
  place-items:center!important;
  writing-mode:vertical-rl!important;
  text-orientation:mixed!important;
  border:1px solid rgba(176,138,71,.24)!important;
  border-radius:999px!important;
  background:rgba(31,18,11,.72)!important;
  color:#f4dfb9!important;
  font-size:10px!important;
  font-weight:900!important;
  letter-spacing:.04em!important;
  cursor:pointer!important;
  box-shadow:0 10px 24px rgba(0,0,0,.24), inset 0 1px 0 rgba(255,255,255,.06)!important;
}

.zoom-peek:hover{
  border-color:rgba(252,220,139,.46)!important;
  background:rgba(31,18,11,.88)!important;
}

.zoom-rail.is-hidden input,
.zoom-rail.is-hidden span,
.zoom-rail.is-hidden .zoom-fit,
.zoom-rail.is-hidden .zoom-hide-btn{
  display:none!important;
}

""")

print("PDF zoom rail hide/show restored.")
print(f"Backup created at: {backup}")
