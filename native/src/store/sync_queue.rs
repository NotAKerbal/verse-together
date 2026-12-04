use super::{
    Annotation, DirtyAnnotation, DirtyChapter, DirtyNote, DirtyReading, GuideMark, KnownNote,
    Location, RemoteNote, RemoteReading, Result, Store,
    annotations::{ANNOTATION_COLUMNS, GUIDE_COLUMNS, read_annotation, read_guide_mark},
    error,
    journal::{NOTE_COLUMNS, read_note, read_reading, source_json},
    new_id, next_rev, now,
};
use rusqlite::params;

impl Store {
    pub fn dirty_annotations(&self, limit: usize) -> Result<Vec<DirtyAnnotation>> {
        let mut stmt = self
            .study
            .prepare(&format!(
                "SELECT volume,book,chapter,{ANNOTATION_COLUMNS},rev,marks_dirty,note_dirty FROM annotations WHERE owner=?1 AND dirty=1 ORDER BY rev LIMIT ?2"
            ))
            .map_err(error)?;
        stmt.query_map(params![self.owner, limit as i64], |r| {
            Ok(DirtyAnnotation {
                location: Location {
                    volume: r.get(0)?,
                    book: r.get(1)?,
                    chapter: r.get(2)?,
                },
                annotation: read_annotation(r, 3)?,
                rev: r.get(9)?,
                marks: r.get(10)?,
                note: r.get(11)?,
            })
        })
        .map_err(error)?
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
    }

    pub fn annotation_synced(&mut self, l: &Location, verse: u32, rev: i64) -> Result<()> {
        let tx = self.study.transaction().map_err(error)?;
        tx.execute(
            "UPDATE annotations SET dirty=0, marks_dirty=0, note_dirty=0 WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4 AND verse=?5 AND rev=?6",
            params![self.owner, l.volume, l.book, l.chapter, verse, rev],
        )
        .map_err(error)?;
        tx.execute(
            "DELETE FROM annotations WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4 AND verse=?5 AND dirty=0 AND note='' AND highlight_color IS NULL AND underline_color IS NULL AND text_marks='[]' AND bookmarked=0",
            params![self.owner, l.volume, l.book, l.chapter, verse],
        )
        .map_err(error)?;
        tx.commit().map_err(error)
    }

    pub fn apply_remote_chapter(&mut self, l: &Location, remote: &[Annotation]) -> Result<()> {
        let tx = self.study.transaction().map_err(error)?;
        let local: Vec<(Annotation, bool, bool)> = {
            let mut stmt = tx
                .prepare(&format!(
                    "SELECT {ANNOTATION_COLUMNS},marks_dirty,note_dirty FROM annotations WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4"
                ))
                .map_err(error)?;
            stmt.query_map(params![self.owner, l.volume, l.book, l.chapter], |r| {
                Ok((read_annotation(r, 0)?, r.get(6)?, r.get(7)?))
            })
            .map_err(error)?
            .collect::<std::result::Result<_, _>>()
            .map_err(error)?
        };
        let mut verses: Vec<u32> = local
            .iter()
            .map(|(a, _, _)| a.verse)
            .chain(remote.iter().map(|a| a.verse))
            .collect();
        verses.sort_unstable();
        verses.dedup();
        for verse in verses {
            let here = local.iter().find(|(a, _, _)| a.verse == verse);
            let there = remote.iter().find(|a| a.verse == verse);
            let (marks_dirty, note_dirty) = here.map(|(_, m, n)| (*m, *n)).unwrap_or_default();
            let current = here.map(|(a, _, _)| a.clone()).unwrap_or(Annotation {
                verse,
                ..Default::default()
            });
            let mut next = current.clone();
            if !marks_dirty {
                next.marks = there.map(|a| a.marks.clone()).unwrap_or_default();
            }
            if !note_dirty {
                next.note = there.map(|a| a.note.clone()).unwrap_or_default();
            }
            if next == current {
                continue;
            }
            let key = params![self.owner, l.volume, l.book, l.chapter, verse];
            if next.is_empty() && !marks_dirty && !note_dirty {
                tx.execute(
                    "DELETE FROM annotations WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4 AND verse=?5",
                    key,
                )
                .map_err(error)?;
                continue;
            }
            let rev = next_rev(&tx)?;
            let marks = serde_json::to_string(&next.marks.text_marks).map_err(error)?;
            tx.execute(
                "INSERT INTO annotations(owner,volume,book,chapter,verse,highlight_color,underline_color,text_marks,bookmarked,note,updated,dirty,rev) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,0,?12)
                ON CONFLICT(owner,volume,book,chapter,verse) DO UPDATE SET highlight_color=excluded.highlight_color,underline_color=excluded.underline_color,text_marks=excluded.text_marks,note=excluded.note,rev=excluded.rev",
                params![
                    self.owner,
                    l.volume,
                    l.book,
                    l.chapter,
                    verse,
                    next.marks.highlight.as_ref().map(|c| c.as_str()),
                    next.marks.underline.as_ref().map(|c| c.as_str()),
                    marks,
                    next.bookmarked,
                    next.note,
                    now(),
                    rev
                ],
            )
            .map_err(error)?;
        }
        tx.commit().map_err(error)
    }

    pub fn dirty_notes(&self, limit: usize) -> Result<Vec<DirtyNote>> {
        let mut stmt = self
            .study
            .prepare(&format!(
                "SELECT {NOTE_COLUMNS},deleted,remote_id,remote_revision,COALESCE(request_id,id),attempted,body_dirty,meta_dirty FROM notes WHERE owner=?1 AND dirty=1 ORDER BY rev LIMIT ?2"
            ))
            .map_err(error)?;
        stmt.query_map(params![self.owner, limit as i64], |r| {
            Ok(DirtyNote {
                note: read_note(r)?,
                deleted: r.get(9)?,
                remote_id: r.get(10)?,
                remote_revision: r.get(11)?,
                request_id: r.get(12)?,
                attempted: r.get(13)?,
                body: r.get(14)?,
                meta: r.get(15)?,
            })
        })
        .map_err(error)?
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
    }

    pub fn note_attempted(&mut self, id: &str) -> Result<()> {
        self.study
            .execute(
                "UPDATE notes SET attempted=1 WHERE owner=?1 AND id=?2",
                params![self.owner, id],
            )
            .map_err(error)?;
        Ok(())
    }

    pub fn note_synced(
        &mut self,
        id: &str,
        rev: i64,
        remote_id: &str,
        revision: i64,
        remote_updated: Option<&str>,
    ) -> Result<()> {
        let tx = self.study.transaction().map_err(error)?;
        tx.execute(
            "UPDATE notes SET remote_id=?3, remote_revision=?4, remote_updated=COALESCE(?6,remote_updated),
                dirty=CASE WHEN rev=?5 THEN 0 ELSE dirty END, body_dirty=CASE WHEN rev=?5 THEN 0 ELSE body_dirty END,
                meta_dirty=CASE WHEN rev=?5 THEN 0 ELSE meta_dirty END WHERE owner=?1 AND id=?2",
            params![self.owner, id, remote_id, revision, rev, remote_updated],
        )
        .map_err(error)?;
        tx.execute(
            "DELETE FROM notes WHERE owner=?1 AND id=?2 AND deleted=1 AND dirty=0",
            params![self.owner, id],
        )
        .map_err(error)?;
        tx.commit().map_err(error)
    }

    pub fn note_gone(&mut self, id: &str, rev: i64) -> Result<()> {
        self.study
            .execute(
                "DELETE FROM notes WHERE owner=?1 AND id=?2 AND deleted=1 AND rev=?3",
                params![self.owner, id, rev],
            )
            .map_err(error)?;
        Ok(())
    }

    pub fn note_conflict(&mut self, id: &str) -> Result<()> {
        self.study
            .execute(
                "UPDATE notes SET remote_id=NULL, remote_revision=NULL, remote_updated=NULL, request_id=?3, attempted=0, dirty=1, body_dirty=1, meta_dirty=1 WHERE owner=?1 AND id=?2",
                params![self.owner, id, new_id()],
            )
            .map_err(error)?;
        Ok(())
    }

    pub fn note_read_only(&mut self, id: &str) -> Result<Option<(String, i64)>> {
        let tx = self.study.transaction().map_err(error)?;
        let row = match tx.query_row(
            &format!(
                "SELECT {NOTE_COLUMNS},body_dirty,deleted FROM notes WHERE owner=?1 AND id=?2"
            ),
            params![self.owner, id],
            |r| Ok((read_note(r)?, r.get::<_, bool>(9)?, r.get::<_, bool>(10)?)),
        ) {
            Ok(row) => row,
            Err(rusqlite::Error::QueryReturnedNoRows) => return Ok(None),
            Err(e) => return Err(error(e)),
        };
        let (note, body_dirty, deleted) = row;
        let mut copy = None;
        if body_dirty && !deleted && !(note.title.trim().is_empty() && note.body.trim().is_empty())
        {
            let rev = next_rev(&tx)?;
            let copy_id = new_id();
            tx.execute(
                "INSERT INTO notes(id,owner,title,body,journal_date,source,reading_at,created,updated,dirty,rev,body_dirty,meta_dirty,request_id) VALUES(?1,?2,?3,?4,?5,?6,NULL,?7,?7,1,?8,1,1,?9)",
                params![
                    copy_id,
                    self.owner,
                    note.title,
                    note.body,
                    note.journal_date,
                    source_json(note.source.as_ref())?,
                    now(),
                    rev,
                    new_id()
                ],
            )
            .map_err(error)?;
            copy = Some((copy_id, rev));
        }
        let rev = next_rev(&tx)?;
        tx.execute(
            "UPDATE notes SET deleted=0, dirty=0, body_dirty=0, meta_dirty=0, remote_revision=-1, remote_updated=NULL, rev=?3 WHERE owner=?1 AND id=?2",
            params![self.owner, id, rev],
        )
        .map_err(error)?;
        tx.commit().map_err(error)?;
        Ok(copy)
    }

    pub fn remote_notes(&self) -> Result<Vec<KnownNote>> {
        let mut stmt = self
            .study
            .prepare(
                "SELECT id,remote_id,COALESCE(remote_revision,0),remote_updated,dirty FROM notes WHERE owner=?1 AND remote_id IS NOT NULL",
            )
            .map_err(error)?;
        stmt.query_map([&self.owner], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })
        .map_err(error)?
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
    }

    pub fn apply_remote_note(&mut self, remote: &RemoteNote) -> Result<()> {
        let tx = self.study.transaction().map_err(error)?;
        let existing = match tx.query_row(
            &format!(
                "SELECT {NOTE_COLUMNS},body_dirty,meta_dirty,COALESCE(remote_revision,0),deleted FROM notes WHERE owner=?1 AND remote_id=?2"
            ),
            params![self.owner, remote.remote_id],
            |r| {
                Ok((
                    read_note(r)?,
                    r.get::<_, bool>(9)?,
                    r.get::<_, bool>(10)?,
                    r.get::<_, i64>(11)?,
                    r.get::<_, bool>(12)?,
                ))
            },
        ) {
            Ok(row) => Some(row),
            Err(rusqlite::Error::QueryReturnedNoRows) => None,
            Err(e) => return Err(error(e)),
        };
        let source = source_json(remote.source.as_ref())?;
        match existing {
            Some((_, _, _, _, true)) => {}
            Some((stored, body_dirty, meta_dirty, base, false)) => {
                let mut next = stored.clone();
                let mut revision = base;
                if !body_dirty && let Some((title, body)) = &remote.text {
                    next.title = title.clone();
                    next.body = body.clone();
                    revision = remote.revision;
                }
                if !meta_dirty {
                    next.journal_date = remote.journal_date.clone();
                    next.source = remote.source.clone();
                    next.reading_at = remote.reading_at;
                }
                let changed = next != stored;
                let rev = if changed { next_rev(&tx)? } else { stored.rev };
                tx.execute(
                    "UPDATE notes SET title=?3,body=?4,journal_date=?5,source=?6,reading_at=?7,updated=CASE WHEN ?11 THEN ?8 ELSE updated END,remote_revision=?9,remote_updated=?10,rev=?12 WHERE owner=?1 AND id=?2",
                    params![
                        self.owner,
                        stored.id,
                        next.title,
                        next.body,
                        next.journal_date,
                        source_json(next.source.as_ref())?,
                        next.reading_at,
                        remote.updated,
                        revision,
                        remote.updated_at,
                        changed,
                        rev
                    ],
                )
                .map_err(error)?;
            }
            None => {
                let (title, body) = remote.text.clone().unwrap_or_default();
                let rev = next_rev(&tx)?;
                tx.execute(
                    "INSERT INTO notes(id,owner,title,body,journal_date,source,reading_at,created,updated,remote_id,remote_revision,remote_updated,dirty,rev) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,0,?13)",
                    params![
                        new_id(),
                        self.owner,
                        title,
                        body,
                        remote.journal_date,
                        source,
                        remote.reading_at,
                        remote.created,
                        remote.updated,
                        remote.remote_id,
                        remote.revision,
                        remote.updated_at,
                        rev
                    ],
                )
                .map_err(error)?;
            }
        }
        tx.commit().map_err(error)
    }

    pub fn retain_remote_notes(&mut self, listed: &[String]) -> Result<()> {
        for (id, remote, _, _, dirty) in self.remote_notes()? {
            if !dirty && !listed.contains(&remote) {
                self.study
                    .execute(
                        "DELETE FROM notes WHERE owner=?1 AND id=?2",
                        params![self.owner, id],
                    )
                    .map_err(error)?;
            }
        }
        Ok(())
    }

    pub fn dirty_readings(&self, limit: usize) -> Result<Vec<DirtyReading>> {
        let mut stmt = self
            .study
            .prepare(
                "SELECT id,journal_date,source,read_at,origin,deleted,remote_id,attempted,rev FROM reading_log WHERE owner=?1 AND dirty=1 ORDER BY rev LIMIT ?2",
            )
            .map_err(error)?;
        let rows = stmt
            .query_map(params![self.owner, limit as i64], |r| {
                Ok(
                    read_reading(r)?.map(|reading| -> rusqlite::Result<DirtyReading> {
                        Ok(DirtyReading {
                            reading,
                            deleted: r.get(5)?,
                            remote_id: r.get(6)?,
                            attempted: r.get(7)?,
                            rev: r.get(8)?,
                        })
                    }),
                )
            })
            .map_err(error)?;
        let mut out = Vec::new();
        for row in rows {
            if let Some(row) = row.map_err(error)? {
                out.push(row.map_err(error)?);
            }
        }
        Ok(out)
    }

    pub fn reading_attempted(&mut self, id: &str) -> Result<()> {
        self.study
            .execute(
                "UPDATE reading_log SET attempted=1 WHERE owner=?1 AND id=?2",
                params![self.owner, id],
            )
            .map_err(error)?;
        Ok(())
    }

    pub fn reading_synced(&mut self, id: &str, rev: i64, remote_id: Option<&str>) -> Result<()> {
        let tx = self.study.transaction().map_err(error)?;
        tx.execute(
            "UPDATE reading_log SET remote_id=COALESCE(?4,remote_id), dirty=CASE WHEN rev=?3 THEN 0 ELSE dirty END WHERE owner=?1 AND id=?2",
            params![self.owner, id, rev, remote_id],
        )
        .map_err(error)?;
        tx.execute(
            "DELETE FROM reading_log WHERE owner=?1 AND id=?2 AND deleted=1 AND dirty=0",
            params![self.owner, id],
        )
        .map_err(error)?;
        tx.commit().map_err(error)
    }

    pub fn apply_remote_readings(&mut self, remote: &[RemoteReading]) -> Result<()> {
        let tx = self.study.transaction().map_err(error)?;
        for reading in remote {
            let source = serde_json::to_string(&reading.source).map_err(error)?;
            let updated = tx
                .execute(
                    "UPDATE reading_log SET remote_id=?2 WHERE owner=?1 AND remote_id IS NULL AND (id=?3 OR request_id=?3)",
                    params![self.owner, reading.remote_id, reading.request_id],
                )
                .map_err(error)?;
            let known: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM reading_log WHERE owner=?1 AND remote_id=?2)",
                    params![self.owner, reading.remote_id],
                    |r| r.get(0),
                )
                .map_err(error)?;
            if updated == 0 && known {
                tx.execute(
                    "UPDATE reading_log SET journal_date=?3, source=?4, read_at=?5, origin=?6 WHERE owner=?1 AND remote_id=?2 AND dirty=0",
                    params![
                        self.owner,
                        reading.remote_id,
                        reading.journal_date,
                        source,
                        reading.read_at,
                        reading.origin
                    ],
                )
                .map_err(error)?;
            } else if !known {
                let rev = next_rev(&tx)?;
                tx.execute(
                    "INSERT INTO reading_log(id,owner,journal_date,source,read_at,origin,created,remote_id,request_id,dirty,rev) VALUES(?1,?2,?3,?4,?5,?6,?5,?7,?8,0,?9)",
                    params![
                        new_id(),
                        self.owner,
                        reading.journal_date,
                        source,
                        reading.read_at,
                        reading.origin,
                        reading.remote_id,
                        reading.request_id,
                        rev
                    ],
                )
                .map_err(error)?;
            }
        }
        let listed: Vec<&str> = remote.iter().map(|r| r.remote_id.as_str()).collect();
        let known: Vec<(String, String)> = {
            let mut stmt = tx
                .prepare(
                    "SELECT id,remote_id FROM reading_log WHERE owner=?1 AND remote_id IS NOT NULL AND dirty=0",
                )
                .map_err(error)?;
            stmt.query_map([&self.owner], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(error)?
                .collect::<std::result::Result<_, _>>()
                .map_err(error)?
        };
        for (id, remote_id) in known {
            if !listed.contains(&remote_id.as_str()) {
                tx.execute(
                    "DELETE FROM reading_log WHERE owner=?1 AND id=?2",
                    params![self.owner, id],
                )
                .map_err(error)?;
            }
        }
        tx.commit().map_err(error)
    }

    pub fn dirty_chapters(&self, limit: usize) -> Result<Vec<DirtyChapter>> {
        let mut stmt = self
            .study
            .prepare(
                "SELECT volume,book,chapter,deleted,rev FROM reading WHERE owner=?1 AND dirty=1 ORDER BY rev LIMIT ?2",
            )
            .map_err(error)?;
        stmt.query_map(params![self.owner, limit as i64], |r| {
            Ok(DirtyChapter {
                location: Location {
                    volume: r.get(0)?,
                    book: r.get(1)?,
                    chapter: r.get(2)?,
                },
                read: !r.get::<_, bool>(3)?,
                rev: r.get(4)?,
            })
        })
        .map_err(error)?
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
    }

    pub fn chapter_synced(&mut self, l: &Location, rev: i64) -> Result<()> {
        let tx = self.study.transaction().map_err(error)?;
        tx.execute(
            "UPDATE reading SET dirty=0 WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4 AND rev=?5",
            params![self.owner, l.volume, l.book, l.chapter, rev],
        )
        .map_err(error)?;
        tx.execute(
            "DELETE FROM reading WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4 AND deleted=1 AND dirty=0",
            params![self.owner, l.volume, l.book, l.chapter],
        )
        .map_err(error)?;
        tx.commit().map_err(error)
    }

    pub fn apply_remote_book(&mut self, volume: &str, book: &str, read: &[u32]) -> Result<()> {
        let tx = self.study.transaction().map_err(error)?;
        tx.execute(
            "DELETE FROM reading WHERE owner=?1 AND volume=?2 AND book=?3 AND dirty=0",
            params![self.owner, volume, book],
        )
        .map_err(error)?;
        for chapter in read {
            tx.execute(
                "INSERT OR IGNORE INTO reading(owner,volume,book,chapter,dirty,deleted,rev) VALUES(?1,?2,?3,?4,0,0,0)",
                params![self.owner, volume, book, chapter],
            )
            .map_err(error)?;
        }
        tx.commit().map_err(error)
    }

    pub fn dirty_guide_marks(&self, limit: usize) -> Result<Vec<(GuideMark, i64)>> {
        let mut stmt = self
            .study
            .prepare(&format!(
                "SELECT {GUIDE_COLUMNS},rev FROM guide_marks WHERE owner=?1 AND dirty=1 ORDER BY rev LIMIT ?2"
            ))
            .map_err(error)?;
        stmt.query_map(params![self.owner, limit as i64], |r| {
            Ok((read_guide_mark(r)?, r.get(13)?))
        })
        .map_err(error)?
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
    }

    pub fn guide_mark_synced(&mut self, m: &GuideMark, rev: i64) -> Result<()> {
        let a = &m.anchor;
        let key = params![
            self.owner,
            m.guide,
            m.part,
            a.start_block,
            a.start_offset as i64,
            a.end_block,
            a.end_offset as i64,
            a.exact,
            rev
        ];
        self.study
            .execute(
                "UPDATE guide_marks SET dirty=0 WHERE owner=?1 AND guide=?2 AND part=?3 AND start_block=?4 AND start_offset=?5 AND end_block=?6 AND end_offset=?7 AND exact=?8 AND rev=?9",
                key,
            )
            .map_err(error)?;
        self.study
            .execute(
                "DELETE FROM guide_marks WHERE owner=?1 AND dirty=0 AND highlight_color IS NULL AND underline_color IS NULL AND body=''",
                [&self.owner],
            )
            .map_err(error)?;
        Ok(())
    }

    pub fn apply_remote_guide(&mut self, guide: &str, remote: &[GuideMark]) -> Result<()> {
        let tx = self.study.transaction().map_err(error)?;
        tx.execute(
            "DELETE FROM guide_marks WHERE owner=?1 AND guide=?2 AND dirty=0",
            params![self.owner, guide],
        )
        .map_err(error)?;
        for m in remote {
            let a = &m.anchor;
            tx.execute(
                "INSERT OR IGNORE INTO guide_marks(owner,guide,part,start_block,start_offset,end_block,end_offset,exact,prefix,suffix,highlight_color,underline_color,body,updated,dirty,rev)
                VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,0,0)",
                params![
                    self.owner,
                    guide,
                    m.part,
                    a.start_block,
                    a.start_offset as i64,
                    a.end_block,
                    a.end_offset as i64,
                    a.exact,
                    a.prefix,
                    a.suffix,
                    m.highlight.as_ref().map(|c| c.as_str()),
                    m.underline.as_ref().map(|c| c.as_str()),
                    m.body,
                    now()
                ],
            )
            .map_err(error)?;
        }
        tx.commit().map_err(error)
    }

    pub fn unsynced(&self, owner: &str) -> Result<usize> {
        let mut total = 0;
        for table in [
            "annotations",
            "notes",
            "reading_log",
            "reading",
            "guide_marks",
        ] {
            total += self
                .study
                .query_row(
                    &format!("SELECT COUNT(*) FROM {table} WHERE owner=?1 AND dirty=1"),
                    [owner],
                    |r| r.get::<_, i64>(0),
                )
                .map_err(error)? as usize;
        }
        Ok(total)
    }
}
