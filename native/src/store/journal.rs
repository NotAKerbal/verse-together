use super::{
    EntryDraft, Location, LoggedReading, NOTE_MARKDOWN_MAX, NOTE_TITLE_MAX, Note, NoteSaved,
    NoteSource, Reading, Result, Store, error, new_id, next_rev, now, status_is_read_only, today,
};
use rusqlite::{Connection, params};

pub(super) const NOTE_COLUMNS: &str =
    "id,title,body,journal_date,reading_at,source,created,updated,rev";

pub(super) fn read_note(r: &rusqlite::Row<'_>) -> rusqlite::Result<Note> {
    let source: Option<String> = r.get(5)?;
    Ok(Note {
        id: r.get(0)?,
        title: r.get(1)?,
        body: r.get(2)?,
        journal_date: r.get(3)?,
        reading_at: r.get(4)?,
        source: source.and_then(|s| serde_json::from_str(&s).ok()),
        created: r.get(6)?,
        updated: r.get(7)?,
        rev: r.get(8)?,
    })
}

pub(super) fn source_json(source: Option<&NoteSource>) -> Result<Option<String>> {
    source.map(serde_json::to_string).transpose().map_err(error)
}

pub(super) fn read_reading(r: &rusqlite::Row<'_>) -> rusqlite::Result<Option<Reading>> {
    let source: String = r.get(2)?;
    Ok(serde_json::from_str(&source).ok().map(|source| Reading {
        id: r.get(0).unwrap_or_default(),
        journal_date: r.get(1).unwrap_or_default(),
        source,
        read_at: r.get(3).unwrap_or_default(),
        origin: r.get(4).unwrap_or_default(),
    }))
}

fn note_status_in(c: &Connection, owner: &str, id: &str) -> Result<String> {
    match c.query_row(
        "SELECT COALESCE(s.status,'draft') FROM notes n LEFT JOIN note_status s ON s.owner=n.owner AND s.remote_id=n.remote_id WHERE n.owner=?1 AND n.id=?2",
        params![owner, id],
        |r| r.get(0),
    ) {
        Ok(status) => Ok(status),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok("draft".into()),
        Err(e) => Err(error(e)),
    }
}

fn note_in(
    tx: &rusqlite::Transaction<'_>,
    owner: &str,
    account: bool,
    note: &Note,
) -> Result<NoteSaved> {
    let source = source_json(note.source.as_ref())?;
    let title = note.title.trim().to_string();
    let existing = match tx.query_row(
        &format!("SELECT {NOTE_COLUMNS},deleted FROM notes WHERE owner=?1 AND id=?2"),
        params![owner, note.id],
        |r| Ok((read_note(r)?, r.get::<_, bool>(9)?)),
    ) {
        Ok(row) => Some(row),
        Err(rusqlite::Error::QueryReturnedNoRows) => None,
        Err(e) => return Err(error(e)),
    };
    let taken = existing.is_none()
        && tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM notes WHERE id=?1)",
                [&note.id],
                |r| r.get::<_, bool>(0),
            )
            .map_err(error)?;
    let read_only = match &existing {
        Some((stored, false)) if status_is_read_only(&note_status_in(tx, owner, &note.id)?) => {
            let text = stored.title != title || stored.body != note.body;
            if !text {
                let meta = stored.journal_date != note.journal_date
                    || stored.source != note.source
                    || stored.reading_at != note.reading_at;
                if meta {
                    return Err("Published notes can't be changed.".into());
                }
                return Ok(NoteSaved {
                    id: note.id.clone(),
                    rev: stored.rev,
                    forked: false,
                    read_only: false,
                });
            }
            true
        }
        _ => false,
    };
    let rev = next_rev(tx)?;
    let stale = existing
        .as_ref()
        .is_some_and(|(stored, deleted)| *deleted || stored.rev != note.rev);
    let saved = if read_only {
        let id = new_id();
        tx.execute(
            "INSERT INTO notes(id,owner,title,body,journal_date,source,reading_at,created,updated,dirty,rev,body_dirty,meta_dirty,request_id) VALUES(?1,?2,?3,?4,?5,?6,NULL,?7,?7,?8,?9,?8,?8,?10)",
            params![
                id,
                owner,
                title,
                note.body,
                note.journal_date,
                source,
                now(),
                account,
                rev,
                new_id()
            ],
        )
        .map_err(error)?;
        NoteSaved {
            id,
            rev,
            forked: true,
            read_only: true,
        }
    } else if taken || stale {
        let id = new_id();
        tx.execute(
            "INSERT INTO notes(id,owner,title,body,journal_date,source,reading_at,created,updated,dirty,rev,body_dirty,meta_dirty,request_id) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?8,?9,?10,?9,?9,?11)",
            params![
                id,
                owner,
                title,
                note.body,
                note.journal_date,
                source,
                note.reading_at,
                now(),
                account,
                rev,
                new_id()
            ],
        )
        .map_err(error)?;
        NoteSaved {
            id,
            rev,
            forked: existing.is_some() || taken,
            read_only: false,
        }
    } else if let Some((stored, _)) = &existing {
        let body = stored.title != title || stored.body != note.body;
        let meta = stored.journal_date != note.journal_date
            || stored.source != note.source
            || stored.reading_at != note.reading_at;
        if !body && !meta {
            return Ok(NoteSaved {
                id: note.id.clone(),
                rev: stored.rev,
                forked: false,
                read_only: false,
            });
        }
        tx.execute(
            "UPDATE notes SET title=?3, body=?4, journal_date=?5, source=?6, reading_at=?7, updated=?8, rev=?9,
                body_dirty=body_dirty|?10, meta_dirty=meta_dirty|?11, dirty=dirty|?10|?11 WHERE owner=?1 AND id=?2",
            params![
                owner,
                note.id,
                title,
                note.body,
                note.journal_date,
                source,
                note.reading_at,
                now(),
                rev,
                account && body,
                account && meta
            ],
        )
        .map_err(error)?;
        NoteSaved {
            id: note.id.clone(),
            rev,
            forked: false,
            read_only: false,
        }
    } else {
        tx.execute(
            "INSERT INTO notes(id,owner,title,body,journal_date,source,reading_at,created,updated,dirty,rev,body_dirty,meta_dirty,request_id) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?10,?10,?12)",
            params![
                note.id,
                owner,
                title,
                note.body,
                note.journal_date,
                source,
                note.reading_at,
                note.created,
                now(),
                account,
                rev,
                new_id()
            ],
        )
        .map_err(error)?;
        NoteSaved {
            id: note.id.clone(),
            rev,
            forked: false,
            read_only: false,
        }
    };
    Ok(saved)
}

impl Store {
    pub fn is_read(&self, l: &Location) -> Result<bool> {
        self.study
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM reading WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4 AND deleted=0)",
                params![self.owner, l.volume, l.book, l.chapter],
                |r| r.get(0),
            )
            .map_err(error)
    }

    pub fn read_chapters(&self, volume: &str, book: &str) -> Result<Vec<u32>> {
        let mut stmt = self
            .study
            .prepare_cached(
                "SELECT chapter FROM reading WHERE owner=?1 AND volume=?2 AND book=?3 AND deleted=0 ORDER BY chapter",
            )
            .map_err(error)?;
        stmt.query_map(params![self.owner, volume, book], |r| r.get(0))
            .map_err(error)?
            .collect::<std::result::Result<_, _>>()
            .map_err(error)
    }

    pub fn set_read(&mut self, l: &Location, source: &NoteSource, read: bool) -> Result<()> {
        let today = today();
        let account = self.is_account();
        let tx = self.study.transaction().map_err(error)?;
        let rev = next_rev(&tx)?;
        if read {
            tx.execute(
                "INSERT INTO reading(owner,volume,book,chapter,dirty,deleted,rev) VALUES(?1,?2,?3,?4,?5,0,?6)
                 ON CONFLICT(owner,volume,book,chapter) DO UPDATE SET deleted=0, dirty=excluded.dirty|dirty, rev=excluded.rev",
                params![self.owner, l.volume, l.book, l.chapter, account, rev],
            )
            .map_err(error)?;
            let logged: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM reading_log WHERE owner=?1 AND journal_date=?2 AND origin='chapter_mark' AND deleted=0 AND json_extract(source,'$.href')=?3)",
                    params![self.owner, today, source.href],
                    |r| r.get(0),
                )
                .map_err(error)?;
            if !logged {
                let id = new_id();
                tx.execute(
                    "INSERT INTO reading_log(id,owner,journal_date,source,read_at,origin,created,dirty,rev,request_id) VALUES(?1,?2,?3,?4,?5,'chapter_mark',?5,?6,?7,?1)",
                    params![
                        id,
                        self.owner,
                        today,
                        serde_json::to_string(source).map_err(error)?,
                        now(),
                        account,
                        rev
                    ],
                )
                .map_err(error)?;
            }
        } else if account {
            tx.execute(
                "UPDATE reading SET deleted=1, dirty=1, rev=?5 WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4",
                params![self.owner, l.volume, l.book, l.chapter, rev],
            )
            .map_err(error)?;
            tx.execute(
                "DELETE FROM reading_log WHERE owner=?1 AND journal_date=?2 AND origin='chapter_mark' AND attempted=0 AND remote_id IS NULL AND json_extract(source,'$.href')=?3",
                params![self.owner, today, source.href],
            )
            .map_err(error)?;
        } else {
            tx.execute(
                "DELETE FROM reading WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4",
                params![self.owner, l.volume, l.book, l.chapter],
            )
            .map_err(error)?;
            tx.execute(
                "UPDATE reading_log SET deleted=1 WHERE owner=?1 AND journal_date=?2 AND origin='chapter_mark' AND json_extract(source,'$.href')=?3",
                params![self.owner, today, source.href],
            )
            .map_err(error)?;
        }
        tx.commit().map_err(error)
    }

    pub fn notes_between(&self, from: &str, to: &str) -> Result<Vec<Note>> {
        let mut stmt = self
            .study
            .prepare_cached(&format!(
                "SELECT {NOTE_COLUMNS} FROM notes WHERE owner=?1 AND deleted=0 AND journal_date>=?2 AND journal_date<=?3 ORDER BY journal_date DESC, updated DESC"
            ))
            .map_err(error)?;
        stmt.query_map(params![self.owner, from, to], read_note)
            .map_err(error)?
            .collect::<std::result::Result<_, _>>()
            .map_err(error)
    }

    pub fn all_notes(&self) -> Result<Vec<Note>> {
        self.notes_between("0000-00-00", "9999-99-99")
    }

    pub fn notes_linking_verses(&self) -> Result<Vec<(Note, String)>> {
        let mut stmt = self
            .study
            .prepare_cached(&format!(
                "SELECT {}, COALESCE(s.status,'draft') FROM notes n LEFT JOIN note_status s ON s.owner=n.owner AND s.remote_id=n.remote_id WHERE n.owner=?1 AND n.deleted=0 AND instr(n.body,'#v-')>0 ORDER BY n.updated DESC",
                NOTE_COLUMNS
                    .split(',')
                    .map(|c| format!("n.{c}"))
                    .collect::<Vec<_>>()
                    .join(",")
            ))
            .map_err(error)?;
        stmt.query_map(params![self.owner], |r| {
            Ok((read_note(r)?, r.get::<_, String>(9)?))
        })
        .map_err(error)?
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
    }

    pub fn set_note_statuses(&mut self, statuses: &[(String, String)]) -> Result<()> {
        let tx = self.study.transaction().map_err(error)?;
        tx.execute("DELETE FROM note_status WHERE owner=?1", [&self.owner])
            .map_err(error)?;
        for (remote_id, status) in statuses {
            tx.execute(
                "INSERT OR REPLACE INTO note_status(owner,remote_id,status) VALUES(?1,?2,?3)",
                params![self.owner, remote_id, status],
            )
            .map_err(error)?;
        }
        tx.commit().map_err(error)
    }

    pub fn note(&self, id: &str) -> Result<Option<Note>> {
        match self.study.query_row(
            &format!("SELECT {NOTE_COLUMNS} FROM notes WHERE owner=?1 AND id=?2 AND deleted=0"),
            params![self.owner, id],
            read_note,
        ) {
            Ok(n) => Ok(Some(n)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(error(e)),
        }
    }

    pub fn read_only_notes(&self) -> Result<std::collections::HashMap<String, String>> {
        let mut stmt = self
            .study
            .prepare_cached(
                "SELECT n.id, s.status FROM notes n JOIN note_status s ON s.owner=n.owner AND s.remote_id=n.remote_id WHERE n.owner=?1 AND n.deleted=0 AND s.status<>'draft'",
            )
            .map_err(error)?;
        stmt.query_map([&self.owner], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(error)?
            .collect::<std::result::Result<_, _>>()
            .map_err(error)
    }

    pub fn note_status(&self, id: &str) -> Result<String> {
        note_status_in(&self.study, &self.owner, id)
    }

    pub fn save_note(&mut self, note: &Note) -> Result<NoteSaved> {
        self.write_note(note, false)
    }

    pub fn save_entry(&mut self, note: &Note) -> Result<NoteSaved> {
        self.write_note(note, true)
    }

    fn write_note(&mut self, note: &Note, entry: bool) -> Result<NoteSaved> {
        if note.title.chars().count() > NOTE_TITLE_MAX {
            return Err(format!("Keep the title to {NOTE_TITLE_MAX} characters."));
        }
        if note.body.len() > NOTE_MARKDOWN_MAX {
            return Err("This note is too long to save.".into());
        }
        let account = self.is_account();
        let tx = self.study.transaction().map_err(error)?;
        let saved = note_in(&tx, &self.owner, account, note)?;
        if entry {
            tx.execute("DELETE FROM entry_drafts WHERE owner=?1", [&self.owner])
                .map_err(error)?;
        }
        tx.commit().map_err(error)?;
        Ok(saved)
    }

    pub fn entry_draft(&mut self) -> Result<Option<EntryDraft>> {
        let stored: Option<String> = match self.study.query_row(
            "SELECT draft FROM entry_drafts WHERE owner=?1",
            [&self.owner],
            |r| r.get(0),
        ) {
            Ok(json) => Some(json),
            Err(rusqlite::Error::QueryReturnedNoRows) => None,
            Err(e) => return Err(error(e)),
        };
        let Some(json) = stored else {
            return Ok(None);
        };
        let Ok(draft) = serde_json::from_str::<EntryDraft>(&json) else {
            return Ok(None);
        };
        let saved = self
            .study
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM notes WHERE id=?1)",
                [&draft.id],
                |r| r.get::<_, bool>(0),
            )
            .map_err(error)?;
        if saved {
            self.save_entry_draft(None)?;
            return Ok(None);
        }
        Ok(Some(draft))
    }

    pub fn save_entry_draft(&mut self, draft: Option<&EntryDraft>) -> Result<()> {
        match draft {
            Some(d) => self.study.execute(
                "INSERT INTO entry_drafts(owner,draft,updated) VALUES(?1,?2,?3)
                 ON CONFLICT(owner) DO UPDATE SET draft=excluded.draft, updated=excluded.updated",
                params![self.owner, serde_json::to_string(d).map_err(error)?, now()],
            ),
            None => self
                .study
                .execute("DELETE FROM entry_drafts WHERE owner=?1", [&self.owner]),
        }
        .map(|_| ())
        .map_err(error)
    }

    pub fn delete_note(&mut self, id: &str) -> Result<()> {
        let account = self.is_account();
        let tx = self.study.transaction().map_err(error)?;
        if note_status_in(&tx, &self.owner, id)? == "published" {
            return Err("Published notes can't be deleted.".into());
        }
        let rev = next_rev(&tx)?;
        tx.execute(
            "UPDATE notes SET deleted=1, dirty=?4, updated=?3, rev=?5 WHERE owner=?1 AND id=?2",
            params![self.owner, id, now(), account, rev],
        )
        .map_err(error)?;
        if !account {
            tx.execute(
                "DELETE FROM notes WHERE owner=?1 AND id=?2",
                params![self.owner, id],
            )
            .map_err(error)?;
        }
        tx.commit().map_err(error)
    }

    pub fn readings_between(&self, from: &str, to: &str) -> Result<Vec<Reading>> {
        let mut stmt = self
            .study
            .prepare_cached(
                "SELECT id,journal_date,source,read_at,origin FROM reading_log WHERE owner=?1 AND deleted=0 AND journal_date>=?2 AND journal_date<=?3 ORDER BY read_at DESC",
            )
            .map_err(error)?;
        let rows = stmt
            .query_map(params![self.owner, from, to], read_reading)
            .map_err(error)?;
        let mut out = Vec::new();
        for row in rows {
            if let Some(reading) = row.map_err(error)? {
                out.push(reading);
            }
        }
        Ok(out)
    }

    pub fn chapter_reading_log(&self, chapter: u32) -> Result<Vec<LoggedReading>> {
        let mut stmt = self
            .study
            .prepare_cached(
                "SELECT id, 0, journal_date, read_at, source FROM reading_log WHERE owner=?1 AND deleted=0 AND json_extract(source,'$.chapter')=?2
                 UNION ALL
                 SELECT id, 1, journal_date, reading_at, source FROM notes WHERE owner=?1 AND deleted=0 AND reading_at IS NOT NULL AND source IS NOT NULL AND json_extract(source,'$.chapter')=?2
                 ORDER BY 3 DESC, 4 DESC",
            )
            .map_err(error)?;
        let rows = stmt
            .query_map(params![self.owner, chapter], |r| {
                let source: String = r.get(4)?;
                let (id, note, journal_date, read_at) =
                    (r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?);
                Ok(serde_json::from_str::<NoteSource>(&source)
                    .ok()
                    .map(|source| LoggedReading {
                        id,
                        note,
                        journal_date,
                        read_at,
                        source,
                    }))
            })
            .map_err(error)?;
        let mut out = vec![];
        for row in rows {
            out.extend(row.map_err(error)?);
        }
        Ok(out)
    }

    pub fn log_reading(&mut self, journal_date: &str, source: &NoteSource) -> Result<()> {
        let account = self.is_account();
        let tx = self.study.transaction().map_err(error)?;
        let rev = next_rev(&tx)?;
        let id = new_id();
        tx.execute(
            "INSERT INTO reading_log(id,owner,journal_date,source,read_at,origin,created,dirty,rev,request_id) VALUES(?1,?2,?3,?4,?5,'manual',?5,?6,?7,?1)",
            params![
                id,
                self.owner,
                journal_date,
                serde_json::to_string(source).map_err(error)?,
                now(),
                account,
                rev
            ],
        )
        .map_err(error)?;
        tx.commit().map_err(error)
    }

    pub fn delete_reading(&mut self, id: &str) -> Result<()> {
        let account = self.is_account();
        let tx = self.study.transaction().map_err(error)?;
        let rev = next_rev(&tx)?;
        if account {
            tx.execute(
                "DELETE FROM reading_log WHERE owner=?1 AND id=?2 AND attempted=0 AND remote_id IS NULL",
                params![self.owner, id],
            )
            .map_err(error)?;
        }
        tx.execute(
            "UPDATE reading_log SET deleted=1, dirty=?3, rev=?4 WHERE owner=?1 AND id=?2",
            params![self.owner, id, account, rev],
        )
        .map_err(error)?;
        tx.commit().map_err(error)
    }
}
