use super::{Book, Location, Result, SearchHit, SearchResults, Store, Verse, error};
use rusqlite::{Connection, OpenFlags, params};
use std::path::Path;

impl Store {
    pub fn books(&self) -> Result<Vec<Book>> {
        Self::books_from(&self.scripture)
    }

    fn books_from(connection: &Connection) -> Result<Vec<Book>> {
        let mut stmt = connection
            .prepare("SELECT volume,volume_title,book,label,short_title,chapters FROM books ORDER BY position")
            .map_err(error)?;
        stmt.query_map([], |r| {
            Ok(Book {
                volume: r.get(0)?,
                volume_title: r.get(1)?,
                id: r.get(2)?,
                label: r.get(3)?,
                short_title: r.get(4)?,
                chapters: r.get(5)?,
            })
        })
        .map_err(error)?
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
    }

    pub fn chapter(&self, location: &Location) -> Result<Vec<Verse>> {
        let mut stmt = self
            .scripture
            .prepare_cached(
                "SELECT verse,text FROM verses WHERE volume=?1 AND book=?2 AND chapter=?3 ORDER BY verse",
            )
            .map_err(error)?;
        stmt.query_map(
            params![location.volume, location.book, location.chapter],
            |r| {
                Ok(Verse {
                    number: r.get(0)?,
                    text: r.get(1)?,
                })
            },
        )
        .map_err(error)?
        .collect::<std::result::Result<_, _>>()
        .map_err(error)
    }

    pub fn search(
        path: &Path,
        query: &str,
        volume: Option<&str>,
        bible_only: bool,
    ) -> Result<SearchResults> {
        let conn =
            Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(error)?;
        let query = query.trim();
        if query.is_empty() {
            return Ok(SearchResults::default());
        }
        let reference =
            regex::Regex::new(r"^(.+?)\s+(\d+)(?::(\d+)(?:\s*[-–]\s*(\d+))?)?$").unwrap();
        let mut hits = Vec::new();
        if let Some(captures) = reference.captures(query) {
            let normalize = |s: &str| {
                s.chars()
                    .filter(|c| c.is_alphanumeric())
                    .flat_map(char::to_lowercase)
                    .collect::<String>()
            };
            let name = normalize(&captures[1]);
            if let Some(book) = Self::books_from(&conn)?.into_iter().find(|b| {
                volume.is_none_or(|v| b.volume == v)
                    && (!bible_only || crate::reader_tools::is_bible(&b.volume))
                    && [b.label.as_str(), b.short_title.as_str(), b.id.as_str()]
                        .iter()
                        .any(|s| normalize(s) == name)
            }) {
                let chapter = captures[2].parse::<u32>().unwrap_or(0);
                let first = captures
                    .get(3)
                    .and_then(|v| v.as_str().parse::<u32>().ok())
                    .unwrap_or(0);
                let last = captures
                    .get(4)
                    .and_then(|v| v.as_str().parse::<u32>().ok())
                    .unwrap_or(if first == 0 { u32::MAX } else { first });
                let mut stmt = conn
                    .prepare("SELECT volume,book,chapter,verse,text,reference FROM verses WHERE volume=?1 AND book=?2 AND chapter=?3 AND verse BETWEEN ?4 AND ?5 ORDER BY verse LIMIT 101")
                    .map_err(error)?;
                hits = stmt
                    .query_map(
                        params![book.volume, book.id, chapter, first, last],
                        read_hit,
                    )
                    .map_err(error)?
                    .collect::<std::result::Result<_, _>>()
                    .map_err(error)?;
            }
        } else {
            let words = query
                .split(|c: char| !c.is_alphanumeric())
                .filter(|w| !w.is_empty())
                .take(16)
                .map(|w| format!("\"{w}\"*"))
                .collect::<Vec<_>>();
            if !words.is_empty() {
                let expression = words.join(" AND ");
                let mut stmt = conn
                    .prepare("SELECT v.volume,v.book,v.chapter,v.verse,v.text,v.reference FROM verse_search s JOIN verses v ON v.id=s.rowid WHERE verse_search MATCH ?1 AND (?2 IS NULL OR v.volume=?2) AND (?3=0 OR v.volume IN ('oldtestament','newtestament')) ORDER BY rank LIMIT 101")
                    .map_err(error)?;
                hits = stmt
                    .query_map(params![expression, volume, bible_only], read_hit)
                    .map_err(error)?
                    .collect::<std::result::Result<_, _>>()
                    .map_err(error)?;
            }
        }
        let more = hits.len() > 100;
        hits.truncate(100);
        Ok(SearchResults { hits, more })
    }
}

fn read_hit(r: &rusqlite::Row<'_>) -> rusqlite::Result<SearchHit> {
    Ok(SearchHit {
        location: Location {
            volume: r.get(0)?,
            book: r.get(1)?,
            chapter: r.get(2)?,
        },
        verse: r.get(3)?,
        text: r.get(4)?,
        reference: r.get(5)?,
    })
}

pub fn adjacent(books: &[Book], l: &Location, direction: i32) -> Option<Location> {
    let index = books
        .iter()
        .position(|b| b.volume == l.volume && b.id == l.book)?;
    if direction > 0 {
        if l.chapter < books[index].chapters {
            return Some(Location {
                chapter: l.chapter + 1,
                ..l.clone()
            });
        }
        let next = books.get(index + 1)?;
        Some(Location {
            volume: next.volume.clone(),
            book: next.id.clone(),
            chapter: 1,
        })
    } else {
        if l.chapter > 1 {
            return Some(Location {
                chapter: l.chapter - 1,
                ..l.clone()
            });
        }
        let prev = books.get(index.checked_sub(1)?)?;
        Some(Location {
            volume: prev.volume.clone(),
            book: prev.id.clone(),
            chapter: prev.chapters,
        })
    }
}
