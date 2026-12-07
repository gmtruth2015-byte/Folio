pub mod trash;
use crate::{message, store, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
};
use walkdir::WalkDir;

pub struct Vault {
    pub db: Connection,
    pub root: PathBuf,
    pub cloud: PathBuf,
}

#[derive(Serialize)]
pub struct Item {
    id: i64,
    title: String,
    favorite: bool,
    relative: String,
}
#[derive(Serialize)]
pub struct Listing {
    pub notes: Vec<Item>,
    pub folders: Vec<String>,
}

#[derive(Serialize)]
pub struct Saved {
    pub title: String,
    pub conflict: bool,
}

fn stem(path: &Path) -> String {
    path.file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}
fn safe_name(title: &str) -> String {
    let mut name: String = title
        .trim()
        .chars()
        .take(100)
        .map(|c| {
            if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    name = name.trim_matches(['.', ' ']).to_owned();
    if name.is_empty() {
        name = "Без названия".into();
    }
    let head = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    if matches!(head.as_str(), "CON" | "PRN" | "NUL" | "AUX")
        || (head.len() == 4
            && (head.starts_with("COM") || head.starts_with("LPT"))
            && head.as_bytes()[3].is_ascii_digit())
    {
        name.insert(0, '_');
    }
    name
}
fn write_file(dir: &Path, content: &str) -> Result<tempfile::NamedTempFile> {
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(message)?;
    tmp.write_all(content.as_bytes()).map_err(message)?;
    tmp.as_file().sync_all().map_err(message)?;
    Ok(tmp)
}
fn create_unique(dir: &Path, title: &str, content: &str) -> Result<PathBuf> {
    let name = safe_name(title);
    let mut tmp = write_file(dir, content)?;
    for n in 1.. {
        let path = dir.join(if n == 1 {
            format!("{name}.md")
        } else {
            format!("{name} ({n}).md")
        });
        match tmp.persist_noclobber(&path) {
            Ok(_) => return Ok(path),
            Err(err) if err.error.kind() == ErrorKind::AlreadyExists => tmp = err.file,
            Err(err) => return Err(message(err)),
        }
    }
    unreachable!()
}
#[cfg(target_os = "macos")]
fn move_exclusive(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    // Both paths stay alive during this atomic, no-overwrite rename.
    if unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) } == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}
#[cfg(windows)]
fn move_exclusive(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileW(from: *const u16, to: *const u16) -> i32;
    }
    let from: Vec<u16> = from.as_os_str().encode_wide().chain([0]).collect();
    let to: Vec<u16> = to.as_os_str().encode_wide().chain([0]).collect();
    if unsafe { MoveFileW(from.as_ptr(), to.as_ptr()) } != 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}
#[cfg(not(any(windows, target_os = "macos")))]
fn move_exclusive(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::hard_link(from, to)?;
    if let Err(err) = fs::remove_file(from) {
        fs::remove_file(to)?;
        return Err(err);
    }
    Ok(())
}
impl Vault {
    pub fn open(db: Connection, default: PathBuf) -> Result<Self> {
        let default = default.canonicalize().unwrap_or_else(|_| {
            match (
                default.parent().and_then(|p| p.canonicalize().ok()),
                default.file_name(),
            ) {
                (Some(parent), Some(name)) => parent.join(name),
                _ => default.clone(),
            }
        });
        store::initialize(&db).map_err(message)?;
        db.execute_batch("CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY REFERENCES notes(id),root TEXT NOT NULL,relative TEXT NOT NULL, UNIQUE(root,relative));
            CREATE TABLE IF NOT EXISTS roots(path TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL);").map_err(message)?;
        let saved: Option<String> = db
            .query_row("SELECT value FROM preferences WHERE key='root'", [], |r| {
                r.get(0)
            })
            .optional()
            .map_err(message)?;
        let root = saved.map(PathBuf::from).unwrap_or_else(|| default.clone());
        Ok(Self {
            db,
            root,
            cloud: default,
        })
    }
    pub fn choose(&mut self, path: &Path) -> Result<()> {
        let root = path.canonicalize().map_err(message)?;
        fs::read_dir(&root).map_err(message)?;
        self.db
            .execute(
                "INSERT OR REPLACE INTO preferences VALUES('root',?)",
                [root.to_string_lossy()],
            )
            .map_err(message)?;
        self.db
            .execute(
                "INSERT OR IGNORE INTO roots VALUES(?)",
                [root.to_string_lossy()],
            )
            .map_err(message)?;
        self.root = root;
        Ok(())
    }
    fn root_key(&self) -> String {
        self.root.to_string_lossy().into_owned()
    }
    fn register(&self, path: &Path, content: &str) -> Result<i64> {
        let relative = path
            .strip_prefix(&self.root)
            .map_err(message)?
            .to_string_lossy();
        let tx = self.db.unchecked_transaction().map_err(message)?;
        tx.execute(
            "DELETE FROM files WHERE root=? AND relative=?",
            params![self.root_key(), relative],
        )
        .map_err(message)?;
        let id = store::create(&tx, &stem(path), content, content).map_err(message)?;
        tx.execute(
            "INSERT INTO files VALUES(?,?,?)",
            params![id, self.root_key(), relative],
        )
        .map_err(message)?;
        tx.commit().map_err(message)?;
        Ok(id)
    }
    pub fn list(&self, query: &str) -> Result<Listing> {
        let mut out = Vec::new();
        let mut folders = Vec::new();
        if !self.root.exists() {
            return Ok(Listing {
                notes: out,
                folders,
            });
        }
        let needle = query.to_lowercase();
        let walker = WalkDir::new(&self.root)
            .into_iter()
            .filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'));
        for entry in walker {
            let entry = entry.map_err(message)?;
            let path = entry.path();
            if entry.depth() > 0 && entry.file_type().is_dir() {
                folders.push(
                    path.strip_prefix(&self.root)
                        .map_err(message)?
                        .to_string_lossy()
                        .into_owned(),
                );
                continue;
            }
            if !entry.file_type().is_file()
                || !path
                    .extension()
                    .is_some_and(|s| s.eq_ignore_ascii_case("md"))
            {
                continue;
            }
            let relative = path
                .strip_prefix(&self.root)
                .map_err(message)?
                .to_string_lossy()
                .into_owned();
            let known:Option<(i64,bool)>=self.db.query_row("SELECT files.id,favorite FROM files JOIN notes USING(id) WHERE root=? AND relative=?",params![self.root_key(),relative],|r| Ok((r.get(0)?,r.get(1)?))).optional().map_err(message)?;
            let title = stem(path);
            let name_matches = relative.to_lowercase().contains(&needle);
            let text = if known.is_none() || !name_matches {
                match fs::read_to_string(path) {
                    Ok(s) => s,
                    Err(e) if e.kind() == ErrorKind::InvalidData => continue,
                    Err(e) => return Err(message(e)),
                }
            } else {
                String::new()
            };
            if !name_matches && !text.to_lowercase().contains(&needle) {
                continue;
            }
            let (id, favorite) = match known {
                Some(k) => k,
                None => (self.register(path, &text)?, false),
            };
            out.push(Item {
                id,
                title,
                favorite,
                relative,
            });
        }
        out.sort_by_cached_key(|e| e.relative.to_lowercase());
        Ok(Listing {
            notes: out,
            folders,
        })
    }
    pub fn location(&self, id: i64) -> Result<PathBuf> {
        let rel: String = self
            .db
            .query_row(
                "SELECT relative FROM files WHERE id=? AND root=?",
                params![id, self.root_key()],
                |r| r.get(0),
            )
            .map_err(message)?;
        if Path::new(&rel).starts_with(".folio-trash") {
            return Err("Документ находится в корзине".into());
        }
        let path = self.root.join(rel);
        let parent = path
            .parent()
            .ok_or("Недоступная папка")?
            .canonicalize()
            .map_err(message)?;
        if !parent.starts_with(self.root.canonicalize().map_err(message)?) || path.is_symlink() {
            return Err("Путь к файлу изменился".into());
        }
        Ok(path)
    }
    fn directory(&self, relative: &str) -> Result<PathBuf> {
        let mut dir = self.root.clone();
        for part in std::path::Path::new(relative).components() {
            match part {
                std::path::Component::Normal(name) if !name.to_string_lossy().starts_with('.') => {
                    dir.push(name)
                }
                _ => return Err("Папка должна находиться внутри хранилища".into()),
            }
        }
        let actual = dir.canonicalize().map_err(message)?;
        if !actual.is_dir() || !actual.starts_with(self.root.canonicalize().map_err(message)?) {
            return Err("Папка недоступна".into());
        }
        Ok(dir)
    }
    pub fn new_folder(&self, parent: &str, name: &str) -> Result<()> {
        self.ensure_root()?;
        if name.trim().is_empty() || safe_name(name) != name {
            return Err("Введите имя папки без точек по краям и служебных символов".into());
        }
        fs::create_dir(self.directory(parent)?.join(name)).map_err(message)
    }
    pub fn move_note(&mut self, id: i64, folder: &str) -> Result<()> {
        let src = self.location(id)?;
        let dest = self
            .directory(folder)?
            .join(src.file_name().ok_or("Недоступный файл")?);
        if src == dest {
            return Ok(());
        }
        self.relocate(&src, &dest)
    }
    fn relocate(&mut self, src: &Path, dest: &Path) -> Result<()> {
        let old = src
            .strip_prefix(&self.root)
            .map_err(message)?
            .to_string_lossy();
        let relative = dest
            .strip_prefix(&self.root)
            .map_err(message)?
            .to_string_lossy();
        let root = self.root_key();
        let tx = self.db.transaction().map_err(message)?;
        tx.execute(
            "DELETE FROM files WHERE root=? AND relative=?",
            params![root, relative],
        )
        .map_err(message)?;
        tx.execute(
            "UPDATE files SET relative=? WHERE root=? AND relative=?",
            params![relative, root, old],
        )
        .map_err(message)?;
        move_exclusive(src, dest).map_err(message)?;
        if let Err(e) = tx.commit() {
            move_exclusive(dest, src).map_err(message)?;
            return Err(message(e));
        }
        Ok(())
    }
    fn ensure_root(&self) -> Result<()> {
        if self.root == self.cloud && !self.root.is_dir() {
            if !self.root.parent().is_some_and(Path::is_dir) {
                return Err("Включите iCloud Drive или подключите папку в настройках.".into());
            }
            fs::create_dir(&self.root).map_err(message)?;
        }
        Ok(())
    }
    pub fn create(&self, title: &str, content: &str, folder: &str) -> Result<i64> {
        self.ensure_root()?;
        let path = create_unique(&self.directory(folder)?, title, content)?;
        self.register(&path, content)
    }
    pub fn read(&self, id: i64) -> Result<(String, String)> {
        let path = self.location(id)?;
        Ok((stem(&path), fs::read_to_string(path).map_err(message)?))
    }
    pub fn save(&mut self, id: i64, title: &str, content: &str, base: &str) -> Result<Saved> {
        let path = self.location(id)?;
        let disk = match fs::read_to_string(&path) {
            Ok(s) => Some(s),
            Err(e) if e.kind() == ErrorKind::NotFound => None,
            Err(e) => return Err(message(e)),
        };
        let conflict = disk.as_deref() != Some(base) && disk.as_deref() != Some(content);
        let parent = path.parent().ok_or("Недоступная папка")?;
        let target = if conflict {
            create_unique(
                parent,
                &format!("{} — локальная копия", safe_name(title)),
                content,
            )?
        } else if safe_name(title) != stem(&path) && title != stem(&path) {
            let dest = create_unique(parent, title, content)?;
            if fs::read_to_string(&path).ok().as_deref() == disk.as_deref() {
                fs::remove_file(&path).map_err(message)?;
            }
            dest
        } else {
            if disk.as_deref() != Some(content) {
                write_file(parent, content)?
                    .persist(&path)
                    .map_err(message)?;
            }
            path
        };
        let relative = target
            .strip_prefix(&self.root)
            .map_err(message)?
            .to_string_lossy();
        self.db
            .execute(
                "DELETE FROM files WHERE root=? AND relative=? AND id<>?",
                params![self.root_key(), relative, id],
            )
            .map_err(message)?;
        self.db
            .execute(
                "UPDATE files SET relative=? WHERE id=?",
                params![relative, id],
            )
            .map_err(message)?;
        store::save(&mut self.db, id, &stem(&target), content, content).map_err(message)?;
        Ok(Saved {
            title: stem(&target),
            conflict,
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn separate_vaults_remember_paths_and_keep_files_in_place() {
        let temp = tempfile::tempdir().unwrap();
        let cloud = temp.path().join("iCloudDrive/Folio");
        fs::create_dir(cloud.parent().unwrap()).unwrap();
        let obsidian = temp.path().join("Obsidian");
        fs::create_dir(&obsidian).unwrap();
        let store = temp.path().join("index.sqlite");
        let mut v = Vault::open(Connection::open(&store).unwrap(), cloud.clone()).unwrap();
        let id = v.create("Облако", "**Важное**", "").unwrap();
        v.choose(&obsidian).unwrap();
        assert!(v.read(id).is_err());
        assert!(v.list("").unwrap().notes.is_empty());
        v.create("Локальная заметка", "[[Ссылка]]", "").unwrap();
        drop(v);
        let mut v = Vault::open(Connection::open(store).unwrap(), cloud.clone()).unwrap();
        assert_eq!(v.list("").unwrap().notes[0].title, "Локальная заметка");
        v.choose(&cloud).unwrap();
        assert_eq!(v.read(id).unwrap().1, "**Важное**");
        assert!(!cloud.join("Локальная заметка.md").exists());
    }
    #[test]
    fn folders_and_moves_preserve_files_and_note_identity() {
        let dir = tempfile::tempdir().unwrap();
        let mut v =
            Vault::open(Connection::open_in_memory().unwrap(), dir.path().to_owned()).unwrap();
        v.new_folder("", "Роман").unwrap();
        v.new_folder("Роман", "Главы").unwrap();
        assert_eq!(v.list("").unwrap().folders.len(), 2);
        assert!(v.new_folder("..", "Снаружи").is_err());
        let id = v.create("Вступление", "черновик", "Роман").unwrap();
        v.move_note(id, "Роман/Главы").unwrap();
        assert_eq!(v.read(id).unwrap().1, "черновик");
        assert!(!dir.path().join("Роман/Вступление.md").exists());
        let other = v.create("Вступление", "другая версия", "Роман").unwrap();
        assert!(v.move_note(other, "Роман/Главы").is_err());
        assert_eq!(v.read(other).unwrap().1, "другая версия");
        assert_eq!(v.read(id).unwrap().1, "черновик");
    }
    #[test]
    fn vault_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let mut v =
            Vault::open(Connection::open_in_memory().unwrap(), dir.path().to_owned()).unwrap();
        fs::create_dir(dir.path().join("Главы")).unwrap();
        let path = dir.path().join("Главы/Лето.md");
        fs::write(&path, "# Глава").unwrap();
        let id = v.list("ГЛАВА").unwrap().notes[0].id;
        assert_eq!(v.read(id).unwrap().1, "# Глава");
        fs::write(&path, "Изменено снаружи").unwrap();
        assert!(
            v.save(id, "Лето", "Моя версия", "# Глава")
                .unwrap()
                .conflict
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), "Изменено снаружи");
        assert_eq!(v.list("").unwrap().notes.len(), 2);
        let new = v.create("Лето", "| A | B |", "").unwrap();
        v.save(new, "Осень", "Новый текст", "| A | B |").unwrap();
        assert_eq!(
            fs::read_to_string(dir.path().join("Осень.md")).unwrap(),
            "Новый текст"
        );
    }
}
