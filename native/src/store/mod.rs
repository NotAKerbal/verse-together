mod annotations;
mod journal;
mod migrations;
mod models;
mod scripture;
mod sync_queue;
#[cfg(test)]
mod tests;

pub use migrations::SCHEMA_VERSION;
pub use models::*;
pub use scripture::adjacent;

use rusqlite::{Connection, OpenFlags};
use std::{
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

pub type Result<T> = std::result::Result<T, String>;

fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn next_rev(connection: &Connection) -> Result<i64> {
    connection
        .query_row(
            "INSERT INTO counters(name,value) VALUES('rev',1) ON CONFLICT(name) DO UPDATE SET value=value+1 RETURNING value",
            [],
            |r| r.get(0),
        )
        .map_err(error)
}

pub struct Store {
    pub scripture_path: PathBuf,
    scripture: Connection,
    study: Connection,
    owner: String,
}

impl Store {
    pub fn open(directory: &Path) -> Result<Self> {
        fs::create_dir_all(directory).map_err(error)?;
        let scripture_path =
            directory.join(concat!("scriptures-", env!("VERSE_DATA_HASH"), ".sqlite"));
        if !scripture_path.exists() {
            let temp = directory.join(format!("scriptures-{}.tmp", std::process::id()));
            fs::write(
                &temp,
                include_bytes!(concat!(env!("OUT_DIR"), "/scriptures.sqlite")),
            )
            .map_err(error)?;
            fs::rename(&temp, &scripture_path).map_err(error)?;
        }
        let scripture =
            Connection::open_with_flags(&scripture_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
                .map_err(error)?;
        let mut study = Connection::open(directory.join("study.sqlite")).map_err(error)?;
        study.busy_timeout(Duration::from_secs(10)).map_err(error)?;
        study
            .execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;")
            .map_err(error)?;
        migrations::migrate(&mut study, directory)?;
        Ok(Self {
            scripture_path,
            scripture,
            study,
            owner: String::new(),
        })
    }

    pub fn set_owner(&mut self, owner: &str) {
        self.owner = owner.to_string();
    }

    #[cfg(test)]
    pub fn owner(&self) -> &str {
        &self.owner
    }

    fn is_account(&self) -> bool {
        !self.owner.is_empty()
    }

    pub fn preferences(&self) -> Result<Preferences> {
        match self
            .study
            .query_row("SELECT json FROM preferences WHERE id=1", [], |r| {
                r.get::<_, String>(0)
            }) {
            Ok(json) => serde_json::from_str(&json).map_err(error),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(Preferences::default()),
            Err(e) => Err(error(e)),
        }
    }

    pub fn save_preferences(&self, p: &Preferences) -> Result<()> {
        self.study
            .execute(
                "INSERT INTO preferences VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET json=excluded.json",
                [serde_json::to_string(p).map_err(error)?],
            )
            .map_err(error)?;
        Ok(())
    }

    pub fn forget_owner(&mut self, owner: &str) -> Result<()> {
        if owner.is_empty() {
            return Err("This device's own study can't be removed this way.".into());
        }
        let tx = self.study.transaction().map_err(error)?;
        for table in [
            "annotations",
            "reading",
            "notes",
            "reading_log",
            "guide_marks",
            "note_status",
            "entry_drafts",
        ] {
            tx.execute(&format!("DELETE FROM {table} WHERE owner=?1"), [owner])
                .map_err(error)?;
        }
        tx.commit().map_err(error)
    }
}
