#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod store;
mod vault;
use rusqlite::Connection;
use serde::Serialize;
use std::{
    fs,
    io::Write,
    sync::{Mutex, MutexGuard},
};
use tauri::{Manager, State};
use vault::Vault;

struct Library(Mutex<Vault>);
type Result<T> = std::result::Result<T, String>;
fn message(e: impl std::fmt::Display) -> String {
    e.to_string()
}
impl Library {
    fn db(&self) -> Result<MutexGuard<'_, Vault>> {
        self.0.lock().map_err(message)
    }
}
#[tauri::command]
fn cloud_status(state: State<Library>, id: i64) -> Result<i32> {
    let vault = state.db()?;
    let path = vault.location(id)?;
    #[cfg(target_os = "macos")]
    {
        use std::{
            ffi::{c_char, CString},
            os::unix::ffi::OsStrExt,
        };
        extern "C" {
            fn folio_cloud_status(path: *const c_char) -> i32;
        }
        let native = CString::new(path.as_os_str().as_bytes()).map_err(message)?;
        // The NSString initializer copies this valid, NUL-terminated path synchronously.
        Ok(unsafe { folio_cloud_status(native.as_ptr()) })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        Ok(0)
    }
}
#[tauri::command]
fn entries(state: State<Library>, query: String) -> Result<vault::Listing> {
    state.db()?.list(&query)
}
#[tauri::command]
fn vault_path(state: State<Library>) -> Result<serde_json::Value> {
    let v = state.db()?;
    let mut stmt =
        v.db.prepare("SELECT path FROM roots ORDER BY path")
            .map_err(message)?;
    let paths = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(message)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(message)?;
    Ok(
        serde_json::json!({"root":v.root,"cloud":v.cloud,"paths":paths,"available":v.root.is_dir() || (v.root==v.cloud && v.cloud.parent().is_some_and(std::path::Path::is_dir))}),
    )
}
#[tauri::command]
fn switch_vault(state: State<Library>, path: String) -> Result<()> {
    let mut v = state.db()?;
    let root = std::path::PathBuf::from(&path);
    if root == v.cloud {
        if !root.is_dir() {
            std::fs::create_dir(&root)
                .map_err(|_| "Включите iCloud Drive, чтобы открыть это хранилище.")?;
        }
    } else if !v
        .db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM roots WHERE path=?)",
            [path],
            |r| r.get::<_, bool>(0),
        )
        .map_err(message)?
    {
        return Err("Сначала подключите папку".into());
    }
    v.choose(&root)
}
#[tauri::command]
async fn choose_vault(state: State<'_, Library>) -> Result<Option<String>> {
    let Some(folder) = rfd::AsyncFileDialog::new().pick_folder().await else {
        return Ok(None);
    };
    let mut v = state.db()?;
    v.choose(folder.path())?;
    Ok(Some(v.root.display().to_string()))
}
#[tauri::command]
fn create_note(
    state: State<Library>,
    title: String,
    content: String,
    folder: Option<String>,
) -> Result<i64> {
    state
        .db()?
        .create(&title, &content, folder.as_deref().unwrap_or(""))
}
#[tauri::command]
fn read_note(state: State<Library>, id: i64) -> Result<(String, String)> {
    state.db()?.read(id)
}
#[tauri::command]
fn save_note(
    state: State<Library>,
    id: i64,
    title: String,
    content: String,
    base: String,
) -> Result<vault::Saved> {
    state.db()?.save(id, &title, &content, &base)
}
#[tauri::command]
fn favorite(state: State<Library>, id: i64, value: bool) -> Result<()> {
    state
        .db()?
        .db
        .execute(
            "UPDATE notes SET favorite=?1 WHERE id=?2",
            rusqlite::params![value, id],
        )
        .map_err(message)?;
    Ok(())
}
#[derive(Serialize)]
struct Version {
    id: i64,
    title: String,
    saved: i64,
}
#[tauri::command]
fn versions(state: State<Library>, id: i64) -> Result<Vec<Version>> {
    let db = state.db()?;
    let mut statement = db
        .db
        .prepare("SELECT id,title,saved FROM versions WHERE note=? ORDER BY id DESC")
        .map_err(message)?;
    let rows = statement
        .query_map([id], |r| {
            Ok(Version {
                id: r.get(0)?,
                title: r.get(1)?,
                saved: r.get(2)?,
            })
        })
        .map_err(message)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(message)
}
#[tauri::command]
fn read_version(state: State<Library>, id: i64) -> Result<(String, String)> {
    state
        .db()?
        .db
        .query_row("SELECT title,content FROM versions WHERE id=?", [id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .map_err(message)
}
#[tauri::command]
async fn export_html(title: String, html: String) -> Result<bool> {
    let safe: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .take(100)
        .collect();
    let Some(file) = rfd::AsyncFileDialog::new()
        .add_filter("HTML", &["html"])
        .set_file_name(format!("{safe}.html"))
        .save_file()
        .await
    else {
        return Ok(false);
    };
    let path = file.path();
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().ok_or("Недоступная папка")?)
        .map_err(message)?;
    tmp.write_all(html.as_bytes()).map_err(message)?;
    tmp.as_file().sync_all().map_err(message)?;
    tmp.persist(path).map_err(message)?;
    Ok(true)
}
#[tauri::command]
fn new_folder(state: State<Library>, parent: String, name: String) -> Result<()> {
    state.db()?.new_folder(&parent, &name)
}
#[tauri::command]
fn move_note(state: State<Library>, id: i64, folder: String) -> Result<()> {
    state.db()?.move_note(id, &folder)
}

#[tauri::command]
fn trash_note(state: State<Library>, id: i64) -> Result<()> {
    state.db()?.trash_note(id)
}
#[tauri::command]
fn list_trash(state: State<Library>) -> Result<Vec<vault::trash::TrashEntry>> {
    state.db()?.trashed()
}
#[tauri::command]
fn restore_note(state: State<Library>, key: String) -> Result<String> {
    state.db()?.restore_note(&key)
}
#[tauri::command]
fn write_clipboard(text: String, html: Option<String>) -> Result<()> {
    let mut cb = arboard::Clipboard::new().map_err(|_| "Буфер обмена недоступен.")?;
    match html {
        Some(html) => cb.set_html(html, Some(text)),
        None => cb.set_text(text),
    }
    .map_err(|_| "Буфер обмена недоступен.".into())
}
#[tauri::command]
fn read_clipboard() -> Result<(String, Option<String>)> {
    let mut cb = arboard::Clipboard::new().map_err(|_| "Буфер обмена недоступен.")?;
    let html = cb.get().html().ok().filter(|v| !v.is_empty());
    let text = cb.get_text().unwrap_or_default();
    if text.is_empty() && html.is_none() {
        return Err("В буфере обмена нет текста.".into());
    }
    Ok((text, html))
}
#[tauri::command]
fn set_ui_language(app: tauri::AppHandle, language: String) -> Result<()> {
    #[cfg(target_os = "macos")]
    {
        let en = language == "en";
        let menu = app.menu().ok_or("Menu unavailable")?;
        // These sections match the default menu configured in install_menu.
        let sections = [
            (
                "Folio",
                "Folio",
                vec![
                    ("О Folio", "About Folio"),
                    ("", ""),
                    ("Настройки…", "Settings…"),
                    ("", ""),
                    ("Службы", "Services"),
                    ("", ""),
                    ("Скрыть Folio", "Hide Folio"),
                    ("Скрыть остальные", "Hide Others"),
                    ("", ""),
                    ("Завершить Folio", "Quit Folio"),
                ],
            ),
            ("Файл", "File", vec![("Закрыть вкладку", "Close Tab")]),
            (
                "Правка",
                "Edit",
                vec![
                    ("Отменить", "Undo"),
                    ("Повторить", "Redo"),
                    ("", ""),
                    ("Вырезать", "Cut"),
                    ("Копировать", "Copy"),
                    ("Вставить", "Paste"),
                    ("Выделить всё", "Select All"),
                    ("", ""),
                    ("Найти в тексте…", "Find in Document…"),
                    ("Найти и заменить…", "Find and Replace…"),
                ],
            ),
            (
                "Вид",
                "View",
                vec![
                    ("Полный экран", "Toggle Full Screen"),
                    ("", ""),
                    ("Оглавление", "Outline"),
                ],
            ),
            (
                "Окно",
                "Window",
                vec![
                    ("Свернуть", "Minimize"),
                    ("Развернуть", "Zoom"),
                    ("", ""),
                    ("Закрыть окно", "Close Window"),
                ],
            ),
            ("Справка", "Help", vec![]),
        ];
        for (section, (ru, eng, labels)) in menu.items().map_err(message)?.into_iter().zip(sections)
        {
            if let Some(sub) = section.as_submenu() {
                sub.set_text(if en { eng } else { ru }).map_err(message)?;
                for (item, (ru, eng)) in sub.items().map_err(message)?.into_iter().zip(labels) {
                    if ru.is_empty() {
                        continue;
                    }
                    let text = if en { eng } else { ru };
                    if let Some(i) = item.as_menuitem() {
                        i.set_text(text).map_err(message)?;
                    }
                    if let Some(i) = item.as_predefined_menuitem() {
                        i.set_text(text).map_err(message)?;
                    }
                }
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, language);
    Ok(())
}
#[cfg(target_os = "macos")]
fn install_menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::{
        menu::{Menu, MenuItem, PredefinedMenuItem},
        Emitter,
    };
    let handle = app.handle();
    let menu = Menu::default(handle)?;
    let items = menu.items()?;
    let app_menu = items[0].as_submenu_unchecked();
    app_menu.insert(
        &MenuItem::with_id(handle, "folio-settings", "Настройки…", true, Some("Cmd+,"))?,
        2,
    )?;
    app_menu.insert(&PredefinedMenuItem::separator(handle)?, 3)?;
    let file = items[1].as_submenu_unchecked();
    file.insert(
        &MenuItem::with_id(
            handle,
            "folio-close-tab",
            "Закрыть вкладку",
            true,
            Some("Cmd+W"),
        )?,
        0,
    )?;
    file.remove_at(1)?;
    let edit = items[2].as_submenu_unchecked();
    edit.append(&PredefinedMenuItem::separator(handle)?)?;
    edit.append(&MenuItem::with_id(
        handle,
        "folio-find",
        "Найти в тексте…",
        true,
        None::<&str>,
    )?)?;
    edit.append(&MenuItem::with_id(
        handle,
        "folio-replace",
        "Найти и заменить…",
        true,
        None::<&str>,
    )?)?;
    let view = items[3].as_submenu_unchecked();
    view.append(&PredefinedMenuItem::separator(handle)?)?;
    view.append(&MenuItem::with_id(
        handle,
        "folio-outline",
        "Оглавление",
        true,
        None::<&str>,
    )?)?;
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if let Some(command) = event.id().as_ref().strip_prefix("folio-") {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
                let _ = window.emit("folio-command", command);
            }
        }
    });
    Ok(())
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            #[cfg(target_os = "macos")]
            install_menu(app)?;
            let path = app.path().app_data_dir()?;
            fs::create_dir_all(&path)?;
            let db = Connection::open(path.join("folio.sqlite3"))?;
            #[cfg(target_os = "macos")]
            let drive = app
                .path()
                .home_dir()?
                .join("Library/Mobile Documents/com~apple~CloudDocs");
            #[cfg(not(target_os = "macos"))]
            let drive = app.path().home_dir()?.join("iCloudDrive");
            let vault = Vault::open(db, drive.join("Folio"))?;
            app.manage(Library(Mutex::new(vault)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            write_clipboard,
            read_clipboard,
            set_ui_language,
            cloud_status,
            vault_path,
            switch_vault,
            choose_vault,
            entries,
            create_note,
            new_folder,
            move_note,
            trash_note,
            list_trash,
            restore_note,
            read_note,
            save_note,
            favorite,
            versions,
            read_version,
            export_html
        ])
        .run(tauri::generate_context!())
        .expect("Folio failed to start");
}
