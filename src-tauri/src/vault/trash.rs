use super::*;
use std::path::Component;

const BIN: &str = ".folio-trash";

#[derive(Serialize)]
pub struct TrashEntry {
    key: String,
    relative: String,
}

fn normal_path(path: &Path) -> bool {
    !path.as_os_str().is_empty()
        && path
            .components()
            .all(|c| matches!(c, Component::Normal(n) if !n.to_string_lossy().starts_with('.')))
}

fn directory(path: &Path, create: bool) -> Result<()> {
    if create {
        match fs::create_dir(path) {
            Err(e) if e.kind() != ErrorKind::AlreadyExists => return Err(message(e)),
            _ => {}
        }
    }
    if !fs::symlink_metadata(path).map_err(message)?.is_dir() {
        return Err("Папка недоступна".into());
    }
    Ok(())
}

fn descend(root: &Path, relative: &Path, create: bool) -> Result<PathBuf> {
    let mut path = root.to_path_buf();
    for part in relative.components() {
        match part {
            Component::Normal(name) if !name.to_string_lossy().starts_with('.') => path.push(name),
            _ => return Err("Путь к файлу изменился".into()),
        }
        directory(&path, create)?;
    }
    Ok(path)
}

impl Vault {
    // The path below each unique ticket is the original relative path. The file
    // remains recoverable on another device or after rebuilding the local index.
    pub fn trashed(&self) -> Result<Vec<TrashEntry>> {
        let bin = self.root.join(BIN);
        if !bin.try_exists().map_err(message)? {
            return Ok(Vec::new());
        }
        directory(&bin, false)?;
        let mut entries = Vec::new();
        for entry in WalkDir::new(&bin).min_depth(2) {
            let entry = entry.map_err(message)?;
            let path = entry.path();
            if !entry.file_type().is_file()
                || !path
                    .extension()
                    .is_some_and(|x| x.eq_ignore_ascii_case("md"))
            {
                continue;
            }
            let key = path.strip_prefix(&bin).map_err(message)?;
            if !normal_path(key) {
                continue;
            }
            let mut parts = key.components();
            if !parts
                .next()
                .is_some_and(|x| x.as_os_str().to_string_lossy().starts_with("note-"))
            {
                continue;
            }
            entries.push(TrashEntry {
                key: key.to_string_lossy().into_owned(),
                relative: parts.as_path().to_string_lossy().into_owned(),
            });
        }
        entries.sort_by_cached_key(|e| e.relative.to_lowercase());
        Ok(entries)
    }

    pub fn trash_note(&mut self, id: i64) -> Result<()> {
        let source = self.location(id)?;
        let relative = source.strip_prefix(&self.root).map_err(message)?;
        if !normal_path(relative) || !fs::symlink_metadata(&source).map_err(message)?.is_file() {
            return Err("Недоступный файл".into());
        }
        let bin = self.root.join(BIN);
        directory(&bin, true)?;
        let ticket = tempfile::Builder::new()
            .prefix("note-")
            .tempdir_in(&bin)
            .map_err(message)?
            .keep();
        descend(&ticket, relative.parent().unwrap(), true)?;
        self.relocate(&source, &ticket.join(relative))
    }

    pub fn restore_note(&mut self, key: &str) -> Result<String> {
        let key = Path::new(key);
        if !normal_path(key)
            || !key
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("md"))
        {
            return Err("Недоступный файл".into());
        }
        let mut parts = key.components();
        let ticket = parts.next().ok_or("Недоступный файл")?.as_os_str();
        let rel = parts.as_path();
        if !ticket.to_string_lossy().starts_with("note-") || !normal_path(rel) {
            return Err("Недоступный файл".into());
        }
        let bin = self.root.join(BIN);
        directory(&bin, false)?;
        let source_dir = descend(&bin, key.parent().unwrap(), false)?;
        let source = source_dir.join(rel.file_name().unwrap());
        if !fs::symlink_metadata(&source).map_err(message)?.is_file() {
            return Err("Недоступный файл".into());
        }
        let dest_dir = descend(&self.root, rel.parent().unwrap(), true)?;
        for n in 1.. {
            let dest = if n == 1 {
                dest_dir.join(rel.file_name().unwrap())
            } else {
                dest_dir.join(format!(
                    "{} ({n}).{}",
                    stem(rel),
                    rel.extension().unwrap().to_string_lossy()
                ))
            };
            if dest.symlink_metadata().is_ok() {
                continue;
            }
            if let Err(e) = self.relocate(&source, &dest) {
                if dest.symlink_metadata().is_ok() && source.is_file() {
                    continue;
                }
                return Err(e);
            }
            // Only remove now-empty directories in this ticket.
            for parent in source_dir.ancestors().take_while(|p| *p != bin) {
                if fs::remove_dir(parent).is_err() {
                    break;
                }
            }
            return Ok(dest
                .strip_prefix(&self.root)
                .map_err(message)?
                .to_string_lossy()
                .into_owned());
        }
        unreachable!()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn another_index_can_restore_only_from_its_selected_vault() {
        let first = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let mut writer = Vault::open(
            Connection::open_in_memory().unwrap(),
            first.path().to_owned(),
        )
        .unwrap();
        let id = writer.create("Глава", "текст", "").unwrap();
        writer.trash_note(id).unwrap();
        let key = writer.trashed().unwrap().pop().unwrap().key;
        let mut reader = Vault::open(
            Connection::open_in_memory().unwrap(),
            other.path().to_owned(),
        )
        .unwrap();
        assert!(reader.trashed().unwrap().is_empty());
        assert!(reader.restore_note(&key).is_err());
        reader.choose(first.path()).unwrap();
        assert_eq!(reader.trashed().unwrap()[0].key, key);
        reader.restore_note(&key).unwrap();
        let recovered = reader.list("").unwrap().notes[0].id;
        assert_eq!(reader.read(recovered).unwrap().1, "текст");
    }
    #[test]
    fn restores_nested_notes_without_overwriting_and_preserves_history_link() {
        let dir = tempfile::tempdir().unwrap();
        let mut v =
            Vault::open(Connection::open_in_memory().unwrap(), dir.path().to_owned()).unwrap();
        v.new_folder("", "Черновики").unwrap();
        let id = v.create("Глава", "исходник", "Черновики").unwrap();
        v.trash_note(id).unwrap();
        assert!(v.save(id, "Глава", "поздняя правка", "исходник").is_err());
        assert!(v.list("").unwrap().notes.is_empty());
        fs::remove_dir(dir.path().join("Черновики")).unwrap();
        let key = v.trashed().unwrap().pop().unwrap().key;
        assert_eq!(
            v.restore_note(&key).unwrap(),
            "Черновики/Глава.md".replace('/', std::path::MAIN_SEPARATOR_STR)
        );
        v.trash_note(id).unwrap();
        let other = v.create("Глава", "новый", "Черновики").unwrap();
        let key = v.trashed().unwrap().pop().unwrap().key;
        v.restore_note(&key).unwrap();
        assert_eq!(v.read(id).unwrap(), ("Глава (2)".into(), "исходник".into()));
        assert_eq!(v.read(other).unwrap().1, "новый");
        assert!(v.trashed().unwrap().is_empty());
        assert!(v.restore_note("../x.md").is_err());
    }
}
