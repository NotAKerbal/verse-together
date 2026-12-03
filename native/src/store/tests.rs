use super::*;
use crate::marks::{MarkColor, VerseMarks};
use std::time::{SystemTime, UNIX_EPOCH};

fn directory() -> PathBuf {
    std::env::temp_dir().join(format!(
        "verse-test-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ))
}

#[test]
fn complete_dataset_and_navigation() {
    let dir = directory();
    let store = Store::open(&dir).unwrap();
    let books = store.books().unwrap();
    assert_eq!(books.len(), 87);
    assert_eq!(books.iter().map(|b| b.chapters).sum::<u32>(), 1582);
    assert_eq!(
        store
            .scripture
            .query_row("SELECT COUNT(*) FROM verses", [], |r| r.get::<_, u32>(0))
            .unwrap(),
        41995
    );
    let chapter = store.chapter(&Location::default()).unwrap();
    assert_eq!(chapter.len(), 20);
    assert!(chapter[0].text.starts_with("I, Nephi"));
    let last = Location {
        volume: "bookofmormon".into(),
        book: "1nephi".into(),
        chapter: 22,
    };
    let next = adjacent(&books, &last, 1).unwrap();
    assert_eq!(next.book, "2nephi");
    assert_eq!(adjacent(&books, &next, -1), Some(last));
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn reference_search_fts_and_safe_input() {
    let dir = directory();
    let store = Store::open(&dir).unwrap();
    let hits = Store::search(&store.scripture_path, "Alma 32:21", None, false).unwrap();
    assert_eq!(hits.hits.len(), 1);
    assert!(hits.hits[0].text.contains("faith"));
    assert_eq!(
        Store::search(&store.scripture_path, "John 3:16-17", None, false)
            .unwrap()
            .hits
            .len(),
        2
    );
    assert_eq!(
        Store::search(
            &store.scripture_path,
            "John 3:16",
            Some("bookofmormon"),
            false
        )
        .unwrap()
        .hits
        .len(),
        0
    );
    assert!(
        !Store::search(&store.scripture_path, "faith hope", None, false)
            .unwrap()
            .hits
            .is_empty()
    );
    for input in [
        "\"",
        "***",
        "OR NOT",
        "' OR 1=1; --",
        "John 999999999999999999999999999:1",
    ] {
        Store::search(&store.scripture_path, input, None, false).unwrap();
    }
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn range_marks_are_atomic_when_a_write_fails() {
    let dir = directory();
    let mut store = Store::open(&dir).unwrap();
    store.study.execute_batch("CREATE TRIGGER reject_four BEFORE INSERT ON annotations WHEN NEW.verse=4 BEGIN SELECT RAISE(ABORT,'test failure'); END;").unwrap();
    let annotations = (2..=5)
        .map(|verse| Annotation {
            verse,
            marks: VerseMarks {
                highlight: Some(MarkColor::Named("yellow")),
                ..Default::default()
            },
            ..Default::default()
        })
        .collect::<Vec<_>>();
    assert!(
        store
            .save_annotations(&Location::default(), &annotations)
            .is_err()
    );
    assert!(store.annotations(&Location::default()).unwrap().is_empty());
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn earlier_preferences_load_with_the_websites_reader_defaults() {
    let old: Preferences = serde_json::from_str(
        r#"{"dark":true,"font_size":22,"serif":true,"sidebar":true,"last":{"volume":"bookofmormon","book":"alma","chapter":32}}"#,
    )
    .unwrap();
    assert_eq!(old.version, 0);
    let migrated = old.migrate();
    assert_eq!(migrated.font_size, DEFAULT_FONT_SIZE);
    assert_eq!(migrated.text_width, TextWidth::Comfortable);
    assert!(migrated.dark);
    assert_eq!(migrated.last.chapter, 32);
    let chosen: Preferences = serde_json::from_str(r#"{"font_size":28,"sidebar":false}"#).unwrap();
    assert_eq!(chosen.migrate().font_size, MAX_FONT_SIZE);
    let current = Preferences {
        font_size: 18.0,
        ..Preferences::default()
    };
    assert_eq!(current.migrate().font_size, 18.0);
}

#[test]
fn notes_marks_preferences_and_read_state_survive_restart() {
    let dir = directory();
    let mut store = Store::open(&dir).unwrap();
    let l = Location::default();
    let mut annotation = Annotation {
        verse: 3,
        marks: VerseMarks {
            highlight: Some(MarkColor::Named("blue")),
            underline: Some(MarkColor::Custom("#123abc".into())),
            ..Default::default()
        },
        bookmarked: true,
        note: "A meaningful note\nwith Unicode: hébreu".into(),
    };
    store.save_annotation(&l, &annotation).unwrap();
    annotation.marks.highlight = None;
    store.save_annotation(&l, &annotation).unwrap();
    let prefs = Preferences {
        dark: true,
        font_size: 20.0,
        ..Preferences::default()
    };
    store.save_preferences(&prefs).unwrap();
    let source = NoteSource::scripture("1 Nephi", &l, None);
    store.set_read(&l, &source, true).unwrap();
    drop(store);
    let store = Store::open(&dir).unwrap();
    let saved = store.annotations(&l).unwrap();
    assert_eq!(saved[0].note, annotation.note);
    assert_eq!(saved[0].marks.highlight, None);
    assert_eq!(saved[0].marks.underline, annotation.marks.underline);
    assert!(saved[0].bookmarked);
    assert!(store.preferences().unwrap().dark);
    assert!(store.is_read(&l).unwrap());
    assert_eq!(store.verse_notes_between(0, i64::MAX).unwrap().len(), 1);
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

fn write_v1_profile(dir: &Path) {
    fs::create_dir_all(dir).unwrap();
    let c = Connection::open(dir.join("study.sqlite")).unwrap();
    c.execute_batch("PRAGMA journal_mode=WAL;
      CREATE TABLE annotations(volume TEXT, book TEXT, chapter INTEGER, verse INTEGER, highlighted INTEGER NOT NULL DEFAULT 0, bookmarked INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', updated INTEGER NOT NULL, PRIMARY KEY(volume,book,chapter,verse));
      CREATE TABLE preferences(id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL);
      CREATE TABLE reading(volume TEXT, book TEXT, chapter INTEGER, PRIMARY KEY(volume,book,chapter));
      INSERT INTO annotations VALUES('bookofmormon','alma',32,21,1,1,'Faith is not a perfect knowledge — hébreu ✓',1761600000);
      INSERT INTO annotations VALUES('bookofmormon','alma',32,22,0,0,'Only a note',1761600001);
      INSERT INTO reading VALUES('bookofmormon','alma',32);
      INSERT INTO preferences VALUES(1,'{\"dark\":true,\"font_size\":18}');").unwrap();
}

#[test]
fn earlier_profiles_migrate_without_losing_study_data() {
    let dir = directory();
    write_v1_profile(&dir);
    let alma = Location {
        volume: "bookofmormon".into(),
        book: "alma".into(),
        chapter: 32,
    };
    let store = Store::open(&dir).unwrap();
    let saved = store.annotations(&alma).unwrap();
    assert_eq!(saved.len(), 2);
    assert_eq!(saved[0].marks.highlight, Some(MarkColor::Named("yellow")));
    assert!(saved[0].bookmarked);
    assert_eq!(saved[0].note, "Faith is not a perfect knowledge — hébreu ✓");
    assert_eq!(saved[1].marks, VerseMarks::default());
    assert_eq!(saved[1].note, "Only a note");
    assert!(store.is_read(&alma).unwrap());
    assert!(store.preferences().unwrap().dark);
    let backup = Connection::open(dir.join("study-before-v2.sqlite")).unwrap();
    let old: i64 = backup
        .query_row(
            "SELECT COUNT(*) FROM annotations WHERE highlighted=1",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(old, 1);
    drop(store);
    let store = Store::open(&dir).unwrap();
    assert_eq!(store.annotations(&alma).unwrap().len(), 2);
    let version: i64 = store
        .study
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap();
    assert_eq!(version, SCHEMA_VERSION);
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_failed_migration_leaves_the_original_untouched() {
    let dir = directory();
    write_v1_profile(&dir);
    Connection::open(dir.join("study.sqlite"))
        .unwrap()
        .execute_batch("CREATE TABLE annotations_v2(x);")
        .unwrap();
    assert!(Store::open(&dir).is_err());
    let c = Connection::open(dir.join("study.sqlite")).unwrap();
    let rows: i64 = c
        .query_row(
            "SELECT COUNT(*) FROM annotations WHERE highlighted=1",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(
        rows, 1,
        "the original rows are still in their original table"
    );
    drop(c);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_journal_only_profile_is_backed_up_before_upgrade() {
    let dir = directory();
    let mut store = Store::open(&dir).unwrap();
    let mut note = Note::new("2026-10-28", None);
    note.body = "My only study data is this journal note.".into();
    store.save_note(&note).unwrap();
    store
        .study
        .execute_batch("DROP TABLE note_status; PRAGMA user_version=4;")
        .unwrap();
    drop(store);
    let store = Store::open(&dir).unwrap();
    assert_eq!(store.note(&note.id).unwrap().unwrap().body, note.body);
    let backup =
        Connection::open(dir.join(format!("study-before-v{SCHEMA_VERSION}.sqlite"))).unwrap();
    assert_eq!(
        backup
            .query_row("SELECT body FROM notes", [], |r| r.get::<_, String>(0))
            .unwrap(),
        note.body
    );
    assert_eq!(
        backup
            .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        4
    );
    drop(backup);
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_version_5_profile_upgrades_with_its_notes_and_marks_and_a_backup() {
    let dir = directory();
    let mut store = Store::open(&dir).unwrap();
    let l = Location::default();
    store
        .save_annotation(
            &l,
            &Annotation {
                verse: 2,
                note: "Marked before".into(),
                bookmarked: true,
                ..Default::default()
            },
        )
        .unwrap();
    let mut note = Note::new("2026-10-27", None);
    note.body = "  Exactly *this*\n\n- [ ] kept  \n".into();
    store.save_note(&note).unwrap();
    store.set_owner("account-a");
    let mut account_note = Note::new("2026-10-26", None);
    account_note.body = "Account note".into();
    store.save_note(&account_note).unwrap();
    store
        .study
        .execute_batch("DROP TABLE entry_drafts; PRAGMA user_version=5;")
        .unwrap();
    drop(store);
    let mut store = Store::open(&dir).unwrap();
    assert_eq!(store.note(&note.id).unwrap().unwrap().body, note.body);
    assert_eq!(store.annotations(&l).unwrap()[0].note, "Marked before");
    store.set_owner("account-a");
    assert_eq!(
        store.note(&account_note.id).unwrap().unwrap().body,
        "Account note"
    );
    assert_eq!(store.unsynced("account-a").unwrap(), 1);
    let backup = Connection::open(dir.join("study-before-v6.sqlite")).unwrap();
    assert_eq!(
        backup
            .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        2
    );
    assert_eq!(
        backup
            .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        5
    );
    drop(backup);
    let kept = EntryDraft {
        id: new_id(),
        text: "x".into(),
        day: "10/28/2026".into(),
        journal_date: "2026-10-28".into(),
        source: None,
        reading_at: None,
        prompt: None,
        edited: false,
    };
    store.save_entry_draft(Some(&kept)).unwrap();
    assert_eq!(store.entry_draft().unwrap(), Some(kept));
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

fn entry(text: &str) -> EntryDraft {
    EntryDraft {
        id: new_id(),
        text: text.into(),
        day: "10/27/2026".into(),
        journal_date: "2026-10-27".into(),
        source: Some(NoteSource::lesson("2026-10-26", "Come, Follow Me")),
        reading_at: Some(1_761_600_000),
        prompt: Some("What did you notice?".into()),
        edited: true,
    }
}

#[test]
fn an_unsaved_entry_is_kept_per_owner_and_saved_once() {
    let dir = directory();
    let mut store = Store::open(&dir).unwrap();
    let device = entry("  Device draft\n\n- \n\ttabbed  \n\n");
    store.save_entry_draft(Some(&device)).unwrap();
    store.set_owner("account-a");
    assert_eq!(store.entry_draft().unwrap(), None);
    let account = entry("Account draft");
    store.save_entry_draft(Some(&account)).unwrap();
    store.set_owner("");
    drop(store);
    let mut store = Store::open(&dir).unwrap();
    assert_eq!(store.entry_draft().unwrap(), Some(device.clone()));
    let mut note = Note::new(&device.journal_date, device.source.clone());
    note.id = device.id.clone();
    note.set_markdown(&device.text);
    let saved = store.save_entry(&note).unwrap();
    assert_eq!(saved.id, device.id);
    assert_eq!(store.entry_draft().unwrap(), None);
    assert_eq!(store.all_notes().unwrap().len(), 1);
    assert_eq!(
        store.note(&device.id).unwrap().unwrap().markdown(),
        device.text
    );
    store.save_entry_draft(Some(&device)).unwrap();
    assert_eq!(store.entry_draft().unwrap(), None);
    let rows: i64 = store
        .study
        .query_row(
            "SELECT COUNT(*) FROM entry_drafts WHERE owner=''",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(rows, 0);
    store.set_owner("account-a");
    assert_eq!(store.entry_draft().unwrap(), Some(account));
    store.forget_owner("account-a").unwrap();
    assert_eq!(store.entry_draft().unwrap(), None);
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_failed_save_entry_keeps_the_copy() {
    let dir = directory();
    let mut store = Store::open(&dir).unwrap();
    let kept = entry("Keep me");
    store.save_entry_draft(Some(&kept)).unwrap();
    store
        .study
        .execute_batch("CREATE TRIGGER no_notes BEFORE INSERT ON notes BEGIN SELECT RAISE(ABORT,'disk full'); END;")
        .unwrap();
    let mut note = Note::new(&kept.journal_date, None);
    note.id = kept.id.clone();
    note.body = kept.text.clone();
    assert!(store.save_entry(&note).is_err());
    assert_eq!(store.entry_draft().unwrap(), Some(kept));
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn accounts_and_the_device_never_see_each_others_study() {
    let dir = directory();
    let mut store = Store::open(&dir).unwrap();
    let l = Location::default();
    let note = |text: &str| Annotation {
        verse: 1,
        note: text.into(),
        ..Default::default()
    };
    store.save_annotation(&l, &note("device")).unwrap();
    let mut journal = Note::new("2026-10-27", None);
    journal.body = "Device reflection".into();
    store.save_note(&journal).unwrap();
    store.set_owner("account-a");
    assert!(store.annotations(&l).unwrap().is_empty());
    assert!(
        store
            .notes_between("2026-10-01", "2026-10-31")
            .unwrap()
            .is_empty()
    );
    assert!(store.note(&journal.id).unwrap().is_none());
    let mut stolen = journal.clone();
    stolen.body = "overwritten".into();
    let kept = store.save_note(&stolen).unwrap();
    assert!(
        kept.forked && kept.id != journal.id,
        "saved as the account's own note"
    );
    store.save_annotation(&l, &note("account")).unwrap();
    assert_eq!(store.unsynced("account-a").unwrap(), 2);
    store.forget_owner("account-a").unwrap();
    assert!(store.forget_owner("").is_err());
    store.set_owner("");
    assert_eq!(store.annotations(&l).unwrap()[0].note, "device");
    assert_eq!(
        store.note(&journal.id).unwrap().unwrap().body,
        "Device reflection"
    );
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn journal_notes_and_reading_log_persist_by_day() {
    let dir = directory();
    let mut store = Store::open(&dir).unwrap();
    let alma = Location {
        volume: "bookofmormon".into(),
        book: "alma".into(),
        chapter: 32,
    };
    let source = NoteSource::scripture("Alma", &alma, Some((21, 23)));
    assert_eq!(source.href, "/browse/bookofmormon/alma/32#v-21");
    assert_eq!(source.label, "Alma 32:21-23");
    assert_eq!(source.location(), Some((alma.clone(), Some(21))));
    let mut note = Note::new("2026-10-27", Some(source.clone()));
    note.title = "Faith".into();
    note.body = "# Seeds\n\nA **particle** of faith.".into();
    store.save_note(&note).unwrap();
    store.set_read(&alma, &source, true).unwrap();
    store.set_read(&alma, &source, true).unwrap();
    store
        .log_reading(
            "2026-10-26",
            &NoteSource::lesson("2026-10-26", "Jeremiah 31–33"),
        )
        .unwrap();
    drop(store);
    let mut store = Store::open(&dir).unwrap();
    let notes = store.notes_between("2026-10-27", "2026-10-27").unwrap();
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0].source, Some(source.clone()));
    assert_eq!(notes[0].excerpt(40), "Seeds A particle of faith.");
    assert_eq!(notes[0].display_title(), "Faith");
    let mut linked = notes[0].clone();
    linked.body =
        "He is **mighty**; read [Alma 32](/browse/bookofmormon/alma/32).\n> - Plant the seed"
            .into();
    assert_eq!(
        linked.excerpt(200),
        "He is mighty; read Alma 32. Plant the seed"
    );
    let today = today();
    let logged = store.readings_between(&today, &today).unwrap();
    assert_eq!(logged.len(), 1, "marking read twice logs once");
    assert_eq!(logged[0].origin, "chapter_mark");
    assert_eq!(
        store
            .readings_between("2026-10-26", "2026-10-26")
            .unwrap()
            .len(),
        1
    );
    store.set_read(&alma, &source, false).unwrap();
    assert!(store.readings_between(&today, &today).unwrap().is_empty());
    store.delete_note(&note.id).unwrap();
    assert!(store.note(&note.id).unwrap().is_none());
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn review_sync_ack_does_not_discard_a_second_edit_within_one_second() {
    let dir = directory();
    let mut store = Store::open(&dir).unwrap();
    store.set_owner("review-account");
    let location = Location::default();
    let mut annotation = Annotation {
        verse: 1,
        note: "First edit".into(),
        ..Default::default()
    };
    store.save_annotation(&location, &annotation).unwrap();
    let DirtyAnnotation {
        annotation: sent,
        rev: version,
        ..
    } = store.dirty_annotations(500).unwrap().remove(0);
    annotation.note = "Second edit, made while the first is being sent".into();
    store.save_annotation(&location, &annotation).unwrap();
    store.annotation_synced(&location, 1, version).unwrap();
    store.apply_remote_chapter(&location, &[sent]).unwrap();
    assert_eq!(
        store.annotations(&location).unwrap()[0].note,
        annotation.note,
        "acknowledging the first edit must not let a pull overwrite the second"
    );
    assert_eq!(
        store.dirty_annotations(500).unwrap().len(),
        1,
        "the second edit still needs to be sent"
    );
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn guide_marks_are_kept_per_owner_and_acknowledged_by_revision() {
    let dir = directory();
    let mut store = Store::open(&dir).unwrap();
    let mark = GuideMark {
        guide: "2026-10-26".into(),
        part: "reader".into(),
        anchor: crate::guide_text::Anchor {
            start_block: "jeremiah-31-1-3-everlasting-love".into(),
            start_offset: 10,
            end_block: "jeremiah-31-1-3-everlasting-love".into(),
            end_offset: 15,
            exact: "ḥesed".into(),
            prefix: "is ".into(),
            suffix: ", covenant".into(),
        },
        highlight: Some(MarkColor::Named("green")),
        underline: None,
        body: String::new(),
    };
    store.save_guide_mark(&mark).unwrap();
    assert_eq!(
        store.guide_marks("2026-10-26").unwrap(),
        std::slice::from_ref(&mark)
    );
    store.set_owner("account-a");
    assert!(store.guide_marks("2026-10-26").unwrap().is_empty());
    store.save_guide_mark(&mark).unwrap();
    let (sent, rev) = store.dirty_guide_marks(10).unwrap().remove(0);
    let mut later = sent.clone();
    later.body = "A note typed while the mark was being sent".into();
    store.save_guide_mark(&later).unwrap();
    store.guide_mark_synced(&sent, rev).unwrap();
    store.apply_remote_guide("2026-10-26", &[sent]).unwrap();
    assert_eq!(store.guide_marks("2026-10-26").unwrap()[0].body, later.body);
    assert_eq!(store.unsynced("account-a").unwrap(), 1);
    let mut cleared = later.clone();
    cleared.highlight = None;
    cleared.body.clear();
    store.save_guide_mark(&cleared).unwrap();
    assert!(store.guide_marks("2026-10-26").unwrap().is_empty());
    let (removal, rev) = store.dirty_guide_marks(10).unwrap().remove(0);
    assert!(removal.is_empty());
    store.guide_mark_synced(&removal, rev).unwrap();
    assert_eq!(store.unsynced("account-a").unwrap(), 0);
    store.set_owner("");
    assert_eq!(
        store.guide_marks("2026-10-26").unwrap().len(),
        1,
        "the device's own mark is untouched"
    );
    drop(store);
    fs::remove_dir_all(dir).unwrap();
}
