use rusqlite::{params, Connection, OptionalExtension};
pub fn initialize(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS notes(
            id INTEGER PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL,
            plain TEXT NOT NULL, favorite INTEGER NOT NULL DEFAULT 0,
            updated INTEGER NOT NULL DEFAULT (unixepoch()));
        CREATE TABLE IF NOT EXISTS versions(
            id INTEGER PRIMARY KEY, note INTEGER NOT NULL REFERENCES notes(id), title TEXT NOT NULL,
            content TEXT NOT NULL, saved INTEGER NOT NULL DEFAULT (unixepoch()));",
    )
}

pub fn create(db: &Connection, title: &str, content: &str, plain: &str) -> rusqlite::Result<i64> {
    db.execute(
        "INSERT INTO notes(title,content,plain) VALUES(?,?,?)",
        params![title, content, plain],
    )?;
    Ok(db.last_insert_rowid())
}

pub fn save(
    db: &mut Connection,
    id: i64,
    title: &str,
    content: &str,
    plain: &str,
) -> rusqlite::Result<()> {
    let tx = db.transaction()?;
    let old = tx.query_row("SELECT title,content FROM notes WHERE id=?", [id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })?;
    if old.0 != title || old.1 != content {
        let last: Option<i64> = tx
            .query_row(
                "SELECT saved FROM versions WHERE note=? ORDER BY id DESC LIMIT 1",
                [id],
                |r| r.get(0),
            )
            .optional()?;
        let now: i64 = tx.query_row("SELECT unixepoch()", [], |r| r.get(0))?;
        if last.map_or(true, |t| now - t >= 60) {
            tx.execute(
                "INSERT INTO versions(note,title,content) VALUES(?,?,?)",
                params![id, old.0, old.1],
            )?;
            tx.execute("DELETE FROM versions WHERE note=?1 AND id NOT IN (SELECT id FROM versions WHERE note=?1 ORDER BY id DESC LIMIT 50)", [id])?;
        }
        tx.execute(
            "UPDATE notes SET title=?,content=?,plain=?,updated=unixepoch() WHERE id=?",
            params![title, content, plain, id],
        )?;
    }
    tx.commit()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn saves_table_and_previous_version_atomically() {
        let mut db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        let id = create(&db, "Глава", "{}", "").unwrap();
        let content = r#"{"type":"table","attrs":{"colwidth":[220]}}"#;
        save(&mut db, id, "Глава 2", content, "Лесная тропа").unwrap();
        assert_eq!(
            db.query_row("SELECT content FROM notes", [], |r| r.get::<_, String>(0))
                .unwrap(),
            content
        );
        assert_eq!(
            db.query_row("SELECT title FROM versions", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "Глава"
        );
    }
}
