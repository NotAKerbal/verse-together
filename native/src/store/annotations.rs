use super::{
    Annotation, GuideMark, Location, Result, Store, StudyEntry, VERSE_NOTE_MAX, error,
    models::parse_text_marks, next_rev, normalize_verse_note, now,
};
use crate::marks::{MarkColor, VerseMarks};
use rusqlite::{Connection, params};

pub(super) const ANNOTATION_COLUMNS: &str =
    "verse,highlight_color,underline_color,text_marks,bookmarked,note";

pub(super) const GUIDE_COLUMNS: &str = "guide,part,start_block,start_offset,end_block,end_offset,exact,prefix,suffix,highlight_color,underline_color,body,updated";

pub(super) fn read_annotation(
    r: &rusqlite::Row<'_>,
    offset: usize,
) -> rusqlite::Result<Annotation> {
    let color = |i: usize| -> rusqlite::Result<Option<MarkColor>> {
        Ok(r.get::<_, Option<String>>(offset + i)?
            .and_then(|c| MarkColor::parse(&c)))
    };
    let marks: String = r.get(offset + 3)?;
    Ok(Annotation {
        verse: r.get(offset)?,
        marks: VerseMarks {
            highlight: color(1)?,
            underline: color(2)?,
            text_marks: parse_text_marks(&marks),
        },
        bookmarked: r.get(offset + 4)?,
        note: r.get(offset + 5)?,
    })
}

pub(super) fn read_guide_mark(r: &rusqlite::Row<'_>) -> rusqlite::Result<GuideMark> {
    let color = |i: usize| -> rusqlite::Result<Option<MarkColor>> {
        Ok(r.get::<_, Option<String>>(i)?
            .and_then(|c| MarkColor::parse(&c)))
    };
    Ok(GuideMark {
        guide: r.get(0)?,
        part: r.get(1)?,
        anchor: crate::guide_text::Anchor {
            start_block: r.get(2)?,
            start_offset: r.get::<_, i64>(3)? as usize,
            end_block: r.get(4)?,
            end_offset: r.get::<_, i64>(5)? as usize,
            exact: r.get(6)?,
            prefix: r.get(7)?,
            suffix: r.get(8)?,
        },
        highlight: color(9)?,
        underline: color(10)?,
        body: r.get(11)?,
    })
}

impl Store {
    pub fn annotations(&self, l: &Location) -> Result<Vec<Annotation>> {
        let mut stmt = self
            .study
            .prepare_cached(&format!(
                "SELECT {ANNOTATION_COLUMNS} FROM annotations WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4 ORDER BY verse"
            ))
            .map_err(error)?;
        stmt.query_map(params![self.owner, l.volume, l.book, l.chapter], |r| {
            read_annotation(r, 0)
        })
        .map_err(error)?
        .filter(|a| a.as_ref().map_or(true, |a| !a.is_empty()))
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
    }

    pub fn save_annotation(&mut self, l: &Location, a: &Annotation) -> Result<()> {
        let transaction = self.study.transaction().map_err(error)?;
        Self::write_annotation(&transaction, &self.owner, l, a)?;
        transaction.commit().map_err(error)
    }

    pub fn save_annotations(&mut self, l: &Location, annotations: &[Annotation]) -> Result<()> {
        let transaction = self.study.transaction().map_err(error)?;
        for annotation in annotations {
            Self::write_annotation(&transaction, &self.owner, l, annotation)?;
        }
        transaction.commit().map_err(error)
    }

    fn write_annotation(
        connection: &Connection,
        owner: &str,
        l: &Location,
        a: &Annotation,
    ) -> Result<()> {
        if normalize_verse_note(&a.note).chars().count() > VERSE_NOTE_MAX {
            return Err(format!(
                "Keep a verse note to {VERSE_NOTE_MAX} characters (as on the website)."
            ));
        }
        let key = params![owner, l.volume, l.book, l.chapter, a.verse];
        let existing = match connection.query_row(
            &format!(
                "SELECT {ANNOTATION_COLUMNS} FROM annotations WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4 AND verse=?5"
            ),
            key,
            |r| read_annotation(r, 0),
        ) {
            Ok(row) => Some(row),
            Err(rusqlite::Error::QueryReturnedNoRows) => None,
            Err(e) => return Err(error(e)),
        };
        let before = existing.clone().unwrap_or(Annotation {
            verse: a.verse,
            ..Default::default()
        });
        let marks_changed = before.marks != a.marks;
        let note_changed = before.note != a.note;
        if !marks_changed && !note_changed && before.bookmarked == a.bookmarked {
            return Ok(());
        }
        let account = !owner.is_empty();
        let (marks_dirty, note_dirty) = if account {
            (marks_changed, note_changed)
        } else {
            (false, false)
        };
        if a.is_empty() && !account {
            connection
                .execute(
                    "DELETE FROM annotations WHERE owner=?1 AND volume=?2 AND book=?3 AND chapter=?4 AND verse=?5",
                    key,
                )
                .map_err(error)?;
            return Ok(());
        }
        let rev = next_rev(connection)?;
        let marks = serde_json::to_string(&a.marks.text_marks).map_err(error)?;
        connection
            .execute(
                "INSERT INTO annotations(owner,volume,book,chapter,verse,highlight_color,underline_color,text_marks,bookmarked,note,updated,dirty,rev,marks_dirty,note_dirty)
            VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12|?13,?14,?12,?13)
            ON CONFLICT(owner,volume,book,chapter,verse) DO UPDATE SET highlight_color=excluded.highlight_color,underline_color=excluded.underline_color,
              text_marks=excluded.text_marks,bookmarked=excluded.bookmarked,note=excluded.note,updated=excluded.updated,rev=excluded.rev,
              marks_dirty=marks_dirty|excluded.marks_dirty,note_dirty=note_dirty|excluded.note_dirty,
              dirty=marks_dirty|excluded.marks_dirty|note_dirty|excluded.note_dirty",
                params![
                    owner,
                    l.volume,
                    l.book,
                    l.chapter,
                    a.verse,
                    a.marks.highlight.as_ref().map(|c| c.as_str()),
                    a.marks.underline.as_ref().map(|c| c.as_str()),
                    marks,
                    a.bookmarked,
                    a.note,
                    now(),
                    marks_dirty,
                    note_dirty,
                    rev
                ],
            )
            .map_err(error)?;
        Ok(())
    }

    pub fn verse_notes_between(&self, from: i64, to: i64) -> Result<Vec<StudyEntry>> {
        self.study_entries("note<>'' AND updated>=?2 AND updated<?3", [from, to])
    }

    pub fn all_verse_annotations(&self) -> Result<Vec<(Location, Annotation)>> {
        let mut stmt = self
            .study
            .prepare(&format!(
                "SELECT volume,book,chapter,{ANNOTATION_COLUMNS} FROM annotations WHERE owner=?1 ORDER BY volume,book,chapter,verse"
            ))
            .map_err(error)?;
        stmt.query_map([&self.owner], |r| {
            Ok((
                Location {
                    volume: r.get(0)?,
                    book: r.get(1)?,
                    chapter: r.get(2)?,
                },
                read_annotation(r, 3)?,
            ))
        })
        .map_err(error)?
        .filter(|row| {
            row.as_ref()
                .map_or(true, |(_, a)| !a.note.trim().is_empty() || a.is_marked())
        })
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
    }

    fn study_entries<const N: usize>(
        &self,
        filter: &str,
        extra: [i64; N],
    ) -> Result<Vec<StudyEntry>> {
        let mut stmt = self
            .study
            .prepare(&format!(
                "SELECT volume,book,chapter,{ANNOTATION_COLUMNS},updated FROM annotations WHERE owner=?1 AND {filter} ORDER BY updated DESC,verse LIMIT 1000"
            ))
            .map_err(error)?;
        let mut args: Vec<&dyn rusqlite::ToSql> = vec![&self.owner];
        for value in &extra {
            args.push(value);
        }
        let items = stmt
            .query_map(args.as_slice(), |r| {
                Ok((
                    Location {
                        volume: r.get(0)?,
                        book: r.get(1)?,
                        chapter: r.get(2)?,
                    },
                    read_annotation(r, 3)?,
                    r.get::<_, i64>(9)?,
                ))
            })
            .map_err(error)?;
        let books = self.books()?;
        let mut entries = Vec::new();
        for item in items {
            let (location, a, updated) = item.map_err(error)?;
            let label = books
                .iter()
                .find(|b| b.volume == location.volume && b.id == location.book)
                .map(|b| b.label.as_str())
                .unwrap_or(&location.book);
            entries.push(StudyEntry {
                reference: format!("{label} {}:{}", location.chapter, a.verse),
                location,
                verse: a.verse,
                note: a.note,
                updated,
            });
        }
        Ok(entries)
    }

    pub fn guide_marks(&self, guide: &str) -> Result<Vec<GuideMark>> {
        let mut stmt = self
            .study
            .prepare_cached(&format!(
                "SELECT {GUIDE_COLUMNS} FROM guide_marks WHERE owner=?1 AND guide=?2 AND (highlight_color IS NOT NULL OR underline_color IS NOT NULL OR body<>'')"
            ))
            .map_err(error)?;
        stmt.query_map(params![self.owner, guide], read_guide_mark)
            .map_err(error)?
            .collect::<std::result::Result<_, _>>()
            .map_err(error)
    }

    pub fn save_guide_mark(&mut self, m: &GuideMark) -> Result<()> {
        if normalize_verse_note(&m.body).chars().count() > VERSE_NOTE_MAX {
            return Err(format!(
                "Keep a note to {VERSE_NOTE_MAX} characters (as on the website)."
            ));
        }
        let account = self.is_account();
        let tx = self.study.transaction().map_err(error)?;
        let a = &m.anchor;
        let key = params![
            self.owner,
            m.guide,
            m.part,
            a.start_block,
            a.start_offset as i64,
            a.end_block,
            a.end_offset as i64,
            a.exact
        ];
        if m.is_empty() && !account {
            tx.execute(
                "DELETE FROM guide_marks WHERE owner=?1 AND guide=?2 AND part=?3 AND start_block=?4 AND start_offset=?5 AND end_block=?6 AND end_offset=?7 AND exact=?8",
                key,
            )
            .map_err(error)?;
        } else {
            let rev = next_rev(&tx)?;
            tx.execute(
                "INSERT INTO guide_marks(owner,guide,part,start_block,start_offset,end_block,end_offset,exact,prefix,suffix,highlight_color,underline_color,body,updated,dirty,rev)
                VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
                ON CONFLICT(owner,guide,part,start_block,start_offset,end_block,end_offset,exact) DO UPDATE SET prefix=excluded.prefix,suffix=excluded.suffix,
                  highlight_color=excluded.highlight_color,underline_color=excluded.underline_color,body=excluded.body,updated=excluded.updated,dirty=excluded.dirty,rev=excluded.rev",
                params![
                    self.owner,
                    m.guide,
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
                    now(),
                    account,
                    rev
                ],
            )
            .map_err(error)?;
        }
        tx.commit().map_err(error)
    }

    pub fn all_guide_marks(&self) -> Result<Vec<GuideMark>> {
        let mut stmt = self
            .study
            .prepare(&format!(
                "SELECT {GUIDE_COLUMNS} FROM guide_marks WHERE owner=?1 AND (highlight_color IS NOT NULL OR underline_color IS NOT NULL OR body<>'')"
            ))
            .map_err(error)?;
        stmt.query_map([&self.owner], read_guide_mark)
            .map_err(error)?
            .collect::<std::result::Result<_, _>>()
            .map_err(error)
    }
}
