//! Kaagaz desktop shell.
//!
//! The reading desk itself is the web app in `../src`; this shell gives it a
//! native window and the few things a browser tab can't do on its own:
//! opening books from Finder ("Open With → Kaagaz" or a double-click),
//! saving exports through a real Save dialog, and opening web links in the
//! default browser instead of inside the app.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::ipc::{InvokeBody, Request, Response};
#[allow(unused_imports)]
use tauri::RunEvent;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// Books opened from the OS before the page was ready to receive them.
#[derive(Default)]
struct OpenedFiles(Mutex<Vec<String>>);

const BOOK_EXTENSIONS: &[&str] = &["pdf", "epub", "cbz", "md", "markdown", "txt", "png", "jpg", "jpeg", "webp", "gif"];

fn is_book(path: &Path) -> bool {
  path.is_file()
    && path
      .extension()
      .and_then(|e| e.to_str())
      .map(|e| BOOK_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
      .unwrap_or(false)
}

/// Queue books for the page and tell it they're waiting.
fn hand_over(app: &AppHandle, paths: Vec<PathBuf>) {
  let paths: Vec<String> = paths
    .into_iter()
    .filter(|p| is_book(p))
    .map(|p| p.to_string_lossy().into_owned())
    .collect();
  if paths.is_empty() {
    return;
  }
  if let Some(state) = app.try_state::<OpenedFiles>() {
    state.0.lock().unwrap().extend(paths);
  }
  let _ = app.emit("kaagaz://open-files", ());
  if let Some(win) = app.get_webview_window("main") {
    let _ = win.unminimize();
    let _ = win.set_focus();
  }
}

/// The page asks for any books waiting to be placed on the desk.
#[tauri::command]
fn take_opened_files(state: State<'_, OpenedFiles>) -> Vec<String> {
  std::mem::take(&mut *state.0.lock().unwrap())
}

/// Read a book the user opened from Finder. Only book files are served.
#[tauri::command]
fn read_book_file(path: String) -> Result<Response, String> {
  let p = PathBuf::from(&path);
  if !is_book(&p) {
    return Err("Kaagaz can only open books and images.".into());
  }
  std::fs::read(&p).map(Response::new).map_err(|e| e.to_string())
}

fn percent_decode(s: &str) -> String {
  let bytes = s.as_bytes();
  let mut out = Vec::with_capacity(bytes.len());
  let mut i = 0;
  while i < bytes.len() {
    if bytes[i] == b'%' && i + 2 < bytes.len() {
      if let Ok(b) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
        out.push(b);
        i += 3;
        continue;
      }
    }
    out.push(bytes[i]);
    i += 1;
  }
  String::from_utf8_lossy(&out).into_owned()
}

/// Save an export (notes, a page image, a notebook) through the native Save dialog.
/// The file's bytes arrive as the raw request body; its suggested name in a header.
/// Returns false if the user cancelled.
#[tauri::command]
async fn save_file(app: AppHandle, request: Request<'_>) -> Result<bool, String> {
  let InvokeBody::Raw(bytes) = request.body() else {
    return Err("expected file bytes".into());
  };
  let name = request
    .headers()
    .get("x-file-name")
    .and_then(|v| v.to_str().ok())
    .map(percent_decode)
    .unwrap_or_else(|| "Kaagaz export".into());
  let Some(target) = app.dialog().file().set_file_name(&name).blocking_save_file() else {
    return Ok(false);
  };
  let path = target.into_path().map_err(|e| e.to_string())?;
  std::fs::write(path, bytes).map_err(|e| e.to_string())?;
  Ok(true)
}

/// Open a web link (from a notebook, a book or the app) in the default browser.
#[tauri::command]
fn open_external(app: AppHandle, url: String) -> Result<(), String> {
  if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:")) {
    return Err("only web and mail links can be opened".into());
  }
  app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let app = tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .manage(OpenedFiles::default())
    .invoke_handler(tauri::generate_handler![take_opened_files, read_book_file, save_file, open_external])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      // Windows and Linux pass opened files as arguments.
      let args: Vec<PathBuf> = std::env::args().skip(1).map(PathBuf::from).collect();
      hand_over(app.handle(), args);
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building Kaagaz");

  app.run(|_handle, _event| {
    // macOS hands over books opened from Finder (double-click, Open With, dropping on the Dock icon).
    #[cfg(any(target_os = "macos", target_os = "ios"))]
    if let RunEvent::Opened { urls } = &_event {
      let paths = urls.iter().filter_map(|u| u.to_file_path().ok()).collect();
      hand_over(_handle, paths);
    }
  });
}
