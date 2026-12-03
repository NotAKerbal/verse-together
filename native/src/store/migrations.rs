use super::{Result, error};
use rusqlite::Connection;
use std::path::Path;

pub const SCHEMA_VERSION: i64 = 6;

const SCHEMA_V2: &str = "
  CREATE TABLE IF NOT EXISTS preferences(id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL);
  CREATE TABLE annotations_v2(owner TEXT NOT NULL DEFAULT '', volume TEXT NOT NULL, book TEXT NOT NULL, chapter INTEGER NOT NULL, verse INTEGER NOT NULL,
    highlight_color TEXT, underline_color TEXT, text_marks TEXT NOT NULL DEFAULT '[]', bookmarked INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '', updated INTEGER NOT NULL, dirty INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(owner,volume,book,chapter,verse));
  CREATE TABLE reading_v2(owner TEXT NOT NULL DEFAULT '', volume TEXT NOT NULL, book TEXT NOT NULL, chapter INTEGER NOT NULL,
    PRIMARY KEY(owner,volume,book,chapter));
  CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY, owner TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '', journal_date TEXT NOT NULL, source TEXT, reading_at INTEGER, created INTEGER NOT NULL,
    updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, remote_id TEXT, remote_revision INTEGER, dirty INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS notes_by_day ON notes(owner, journal_date);
  CREATE TABLE IF NOT EXISTS reading_log(id TEXT PRIMARY KEY, owner TEXT NOT NULL DEFAULT '', journal_date TEXT NOT NULL,
    source TEXT NOT NULL, read_at INTEGER NOT NULL, origin TEXT NOT NULL, created INTEGER NOT NULL, remote_id TEXT,
    deleted INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS reading_by_day ON reading_log(owner, journal_date);
";

const SCHEMA_V3_COLUMNS: &[(&str, &str, &str)] = &[
    ("annotations", "rev", "INTEGER NOT NULL DEFAULT 0"),
    ("annotations", "marks_dirty", "INTEGER NOT NULL DEFAULT 0"),
    ("annotations", "note_dirty", "INTEGER NOT NULL DEFAULT 0"),
    ("reading", "dirty", "INTEGER NOT NULL DEFAULT 0"),
    ("reading", "deleted", "INTEGER NOT NULL DEFAULT 0"),
    ("reading", "rev", "INTEGER NOT NULL DEFAULT 0"),
    ("notes", "rev", "INTEGER NOT NULL DEFAULT 0"),
    ("notes", "body_dirty", "INTEGER NOT NULL DEFAULT 0"),
    ("notes", "meta_dirty", "INTEGER NOT NULL DEFAULT 0"),
    ("notes", "request_id", "TEXT"),
    ("notes", "attempted", "INTEGER NOT NULL DEFAULT 0"),
    ("notes", "remote_updated", "TEXT"),
    ("reading_log", "rev", "INTEGER NOT NULL DEFAULT 0"),
    ("reading_log", "attempted", "INTEGER NOT NULL DEFAULT 0"),
    ("reading_log", "request_id", "TEXT"),
];

const SCHEMA_V3: &str = "
  CREATE TABLE IF NOT EXISTS counters(name TEXT PRIMARY KEY, value INTEGER NOT NULL);
  UPDATE annotations SET marks_dirty=1, note_dirty=1 WHERE dirty=1 AND owner<>'';
  UPDATE annotations SET dirty=0 WHERE owner='';
  UPDATE notes SET body_dirty=1, meta_dirty=1 WHERE dirty=1 AND owner<>'';
  UPDATE notes SET request_id=id WHERE request_id IS NULL AND remote_id IS NULL;
  UPDATE reading_log SET request_id=id WHERE request_id IS NULL;
";

const SCHEMA_V4: &str = "
  CREATE TABLE IF NOT EXISTS guide_marks(owner TEXT NOT NULL DEFAULT '', guide TEXT NOT NULL, part TEXT NOT NULL,
    start_block TEXT NOT NULL, start_offset INTEGER NOT NULL, end_block TEXT NOT NULL, end_offset INTEGER NOT NULL,
    exact TEXT NOT NULL, prefix TEXT NOT NULL, suffix TEXT NOT NULL, highlight_color TEXT, underline_color TEXT,
    body TEXT NOT NULL DEFAULT '', updated INTEGER NOT NULL, dirty INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(owner, guide, part, start_block, start_offset, end_block, end_offset, exact));
";

const SCHEMA_V5: &str = "
  CREATE TABLE IF NOT EXISTS note_status(owner TEXT NOT NULL DEFAULT '', remote_id TEXT NOT NULL, status TEXT NOT NULL,
    PRIMARY KEY(owner, remote_id));
";

const SCHEMA_V6: &str = "
  CREATE TABLE IF NOT EXISTS entry_drafts(owner TEXT NOT NULL PRIMARY KEY, draft TEXT NOT NULL, updated INTEGER NOT NULL);
";

fn columns(connection: &Connection, table: &str) -> Result<Vec<String>> {
    let mut stmt = connection
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(error)?;
    stmt.query_map([], |r| r.get::<_, String>(1))
        .map_err(error)?
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
}

pub(super) fn migrate(study: &mut Connection, directory: &Path) -> Result<()> {
    let version: i64 = study
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(error)?;
    if version >= SCHEMA_VERSION {
        return Ok(());
    }
    let old_annotations = columns(study, "annotations")?;
    let old_reading = columns(study, "reading")?;
    let mut has_data = false;
    for table in [
        "annotations",
        "reading",
        "notes",
        "reading_log",
        "guide_marks",
        "entry_drafts",
    ] {
        if !columns(study, table)?.is_empty() {
            has_data |= study
                .query_row(&format!("SELECT EXISTS(SELECT 1 FROM {table})"), [], |r| {
                    r.get::<_, bool>(0)
                })
                .unwrap_or(true);
        }
    }
    let backup = directory.join(format!("study-before-v{SCHEMA_VERSION}.sqlite"));
    let earlier_backup = directory.join("study-before-v2.sqlite");
    if has_data && !backup.exists() && !(version < 2 && earlier_backup.exists()) {
        let path = if version < 2 {
            &earlier_backup
        } else {
            &backup
        };
        study
            .execute("VACUUM INTO ?1", [path.to_string_lossy()])
            .map_err(|e| format!("Could not back up study data before upgrading it: {e}"))?;
    }
    let tx = study.transaction().map_err(error)?;
    if version < 2 {
        tx.execute_batch(SCHEMA_V2).map_err(error)?;
        if old_annotations.iter().any(|c| c == "highlighted") {
            tx.execute_batch(
                "INSERT INTO annotations_v2(owner,volume,book,chapter,verse,highlight_color,bookmarked,note,updated)
                   SELECT '',volume,book,chapter,verse,CASE WHEN highlighted THEN 'yellow' END,bookmarked,note,updated FROM annotations;
                 DROP TABLE annotations;",
            )
            .map_err(error)?;
        }
        if !old_reading.is_empty() {
            tx.execute_batch(
                "INSERT OR IGNORE INTO reading_v2(owner,volume,book,chapter) SELECT '',volume,book,chapter FROM reading;
                 DROP TABLE reading;",
            )
            .map_err(error)?;
        }
        tx.execute_batch(
            "ALTER TABLE annotations_v2 RENAME TO annotations; ALTER TABLE reading_v2 RENAME TO reading;",
        )
        .map_err(error)?;
    }
    if version < 3 {
        for (table, column, declaration) in SCHEMA_V3_COLUMNS {
            if !columns(&tx, table)?.iter().any(|c| c == column) {
                tx.execute_batch(&format!(
                    "ALTER TABLE {table} ADD COLUMN {column} {declaration};"
                ))
                .map_err(error)?;
            }
        }
        tx.execute_batch(SCHEMA_V3).map_err(error)?;
    }
    tx.execute_batch(SCHEMA_V4).map_err(error)?;
    tx.execute_batch(SCHEMA_V5).map_err(error)?;
    tx.execute_batch(SCHEMA_V6).map_err(error)?;
    tx.pragma_update(None, "user_version", SCHEMA_VERSION)
        .map_err(error)?;
    tx.commit().map_err(error)
}
