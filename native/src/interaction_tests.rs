use super::*;
use crate::select_text::Phase;
use crate::text_selection::Area;
use std::time::Duration;

fn directory() -> PathBuf {
    std::env::temp_dir().join(format!(
        "verse-ui-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ))
}

fn app() -> (App, PathBuf) {
    let directory = directory();
    (App::from_directory(&directory), directory)
}

fn alma_32() -> Location {
    Location {
        volume: "bookofmormon".into(),
        book: "alma".into(),
        chapter: 32,
    }
}

#[test]
fn the_readers_add_to_note_quotes_each_run_under_its_verse_link_like_the_website() {
    let (mut app, dir) = app();
    let _ = app.navigate(alma_32(), None);
    let text = |n: u32| {
        app.verses
            .iter()
            .find(|v| v.number == n)
            .unwrap()
            .text
            .clone()
    };
    let (v21, v22, v24) = (text(21), text(22), text(24));
    app.selected = BTreeSet::from([21, 22, 24]);
    let _ = app.update(Message::VersesInJournal);
    let open = app
        .journal
        .open
        .as_ref()
        .expect("a note opens with the passage");
    assert_eq!(
        open.note.source.as_ref().unwrap().href,
        "/browse/bookofmormon/alma/32#v-21"
    );
    assert_eq!(
        open.body.text(),
        format!(
            "**[Alma 32:21–22](</browse/bookofmormon/alma/32#v-21>)**\n> {v21}\n>\n> {v22}\n\n**[Alma 32:24](</browse/bookofmormon/alma/32#v-24>)**\n> {v24}\n\n"
        )
    );
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn selecting_range_marks_every_verse_and_never_edits_scripture() {
    let (mut app, dir) = app();
    let original = app.verses[0].text.clone();
    drag(&mut app, Area::Reader, (0, 0), (0, 40));
    assert_eq!(app.verses[0].text, original);
    let _ = app.update(Message::ClearWords);
    let _ = app.update(Message::SelectVerse(2));
    app.modifiers = keyboard::Modifiers::SHIFT;
    let _ = app.update(Message::SelectVerse(5));
    assert_eq!(app.selected, BTreeSet::from([2, 3, 4, 5]));
    let _ = app.update(Message::QuickMark(0, false));
    let yellow = Some(MarkColor::Named("yellow"));
    assert_eq!(
        app.annotations
            .iter()
            .filter(|a| a.marks.highlight == yellow)
            .count(),
        4
    );
    let _ = app.update(Message::Bookmark);
    assert_eq!(app.annotations.iter().filter(|a| a.bookmarked).count(), 4);
    let _ = app.update(Message::QuickMark(0, false));
    assert!(
        app.annotations
            .iter()
            .all(|a| a.marks.highlight.is_none() && a.bookmarked)
    );
    let _ = app.update(Message::QuickMark(5, false));
    assert!(app.mark_applied(MarkKind::Underline, &MarkColor::Named("red"), false));
    let custom = MarkColor::parse_input("A1B2C3").unwrap();
    let _ = app.update(Message::Mark(
        MarkKind::Highlight,
        Some(custom.clone()),
        false,
    ));
    assert!(app.mark_applied(MarkKind::Highlight, &custom, false));
    let _ = app.update(Message::AddPreset(MarkPreset::new(
        MarkKind::Highlight,
        custom.clone(),
    )));
    assert_eq!(app.preferences.presets().len(), 7);
    assert!(app.selected_passage().contains("1 Nephi 1:2–5"));
    app.selected = BTreeSet::from([2, 4, 5]);
    assert_eq!(app.selected_reference(), "1 Nephi 1:2, 4–5");
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

fn drag(app: &mut App, area: Area, from: (usize, usize), to: (usize, usize)) {
    let _ = app.update(Message::Pick(
        area,
        from.0,
        from.1,
        Phase::Press { clicks: 1 },
    ));
    let _ = app.update(Message::Pick(area, to.0, to.1, Phase::Drag));
    let _ = app.update(Message::Pick(area, to.0, to.1, Phase::Release));
}

#[test]
fn dragging_a_selection_past_the_window_edge_scrolls_the_page_until_it_ends() {
    let (mut app, dir) = app();
    let _ = app.navigate(alma_32(), None);
    app.window_height = 800.0;
    let area = text_selection::Area::Reader;
    let _ = app.update(Message::Pick(area, 2, 0, Phase::Press { clicks: 1 }));
    let _ = app.update(Message::Pick(area, 3, 4, Phase::Drag));
    assert!(app.drag.as_ref().is_some_and(|d| d.dragging));
    let _ = app.update(Message::DragAt(400.0));
    assert_eq!(app.edge_scroll, 0.0);
    let _ = app.update(Message::DragAt(812.0));
    assert_eq!(app.edge_scroll, 12.0);
    let _ = app.update(Message::DragAt(1200.0));
    assert_eq!(app.edge_scroll, 40.0);
    let _ = app.update(Message::DragAt(-6.0));
    assert_eq!(app.edge_scroll, -6.0);
    let _ = app.update(Message::EndDrag);
    assert_eq!(app.edge_scroll, 0.0);
    app.edge_scroll = 9.0;
    let _ = app.update(Message::Pick(area, 1, 0, Phase::Press { clicks: 1 }));
    assert_eq!(app.edge_scroll, 0.0);
    drop(app);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn the_selection_menu_sits_by_the_words_and_its_actions_work_on_them() {
    use crate::reader_tools::Panel;
    let (mut app, dir) = app();
    let _ = app.navigate(alma_32(), None);
    app.window_width = 1214.0;
    app.window_height = 733.0;
    app.pointer.set(iced::Point::new(300.0, 420.0));
    let _ = app.update(Message::Pick(
        Area::Reader,
        1,
        40,
        Phase::Press { clicks: 1 },
    ));
    app.pointer.set(iced::Point::new(520.0, 470.0));
    let _ = app.update(Message::Pick(Area::Reader, 2, 30, Phase::Drag));
    let _ = app.update(Message::Pick(Area::Reader, 2, 30, Phase::Release));
    let ranges = app.word_selection.clone();
    assert_eq!(app.word_verses(), vec![2, 3]);
    let height = app.selection_menu_height();
    let (left, top) = app.selection_menu_position(view_marks::SELECTION_MENU_WIDTH, height);
    assert_eq!(left, 410.0 - view_marks::SELECTION_MENU_WIDTH / 2.0);
    assert!((top - (420.0 - 14.0 - 12.0 - height)).abs() < 0.01 || top >= 80.0);
    assert!(top + height <= 470.0 + 14.0 || top >= 470.0 + 14.0);
    let _ = app.update(Message::ReaderScrolled(40.0));
    let (_, moved) = app.selection_menu_position(view_marks::SELECTION_MENU_WIDTH, height);
    assert!(moved <= top);
    let _ = app.update(Message::ReaderScrolled(0.0));
    assert!(app.selection_menu().is_some());
    let _ = app.update(Message::Annotate(true));
    assert!(app.annotating);
    let _ = app.view();
    let _ = app.update(Message::AnnotateStyle(
        MarkKind::Underline,
        MarkColor::Named("blue"),
    ));
    let _ = app.update(Message::AnnotateCustom);
    let _ = app.update(Message::AnnotateCustomInput("#2a9d8f".into()));
    let _ = app.update(Message::AnnotateCustomApply);
    let custom = MarkColor::parse("#2a9d8f").unwrap();
    assert_eq!(app.annotate_choice(), (MarkKind::Underline, custom.clone()));
    let _ = app.update(Message::AnnotateApply);
    assert!(app.mark_applied(MarkKind::Underline, &custom, true));
    assert_eq!(
        app.word_selection, ranges,
        "the selection's UTF-16 ranges stay"
    );
    let marked: Vec<_> = app
        .annotations
        .iter()
        .filter(|a| !a.marks.text_marks.is_empty())
        .map(|a| a.verse)
        .collect();
    assert_eq!(marked, vec![2, 3]);
    let _ = app.update(Message::Annotate(false));
    assert!(!app.annotating);
    let _ = app.update(Message::CopySelectedWords);
    assert!(app.copied_words);
    app.selected = BTreeSet::from([9]);
    let _ = app.update(Message::Tools(crate::reader_tools::ToolsMsg::Resources));
    assert_eq!(app.tools.panel, Some(Panel::Resources(vec![2, 3])));
    let _ = app.update(Message::Tools(crate::reader_tools::ToolsMsg::ClosePanel));
    let _ = app.update(Message::Tools(crate::reader_tools::ToolsMsg::Resources));
    let _ = app.update(Message::FocusSelection);
    assert_eq!(app.tools.panel, None);
    assert!(app.word_selection.is_empty() && app.word_anchor.is_none());
    assert_eq!(app.selected, BTreeSet::from([2, 3]));
    assert!(
        app.share_link().ends_with("/alma/32/2-3"),
        "{}",
        app.share_link()
    );
    let _ = app.update(Message::ClearSelection);
    drag(&mut app, Area::Reader, (4, 3), (5, 10));
    let _ = app.update(Message::Annotate(true));
    let _ = app.update(Message::NoteOnSelection);
    assert_eq!(app.selected, BTreeSet::from([5]));
    assert!(app.word_selection.is_empty());
    let _ = app.update(Message::ClearSelection);
    drag(&mut app, Area::Reader, (6, 3), (6, 20));
    let _ = app.update(Message::QuoteInJournal);
    assert_eq!(app.screen, Screen::Journal);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn the_selection_menu_fits_a_narrow_window() {
    let (mut app, dir) = app();
    let _ = app.navigate(alma_32(), None);
    app.window_width = 607.0;
    app.window_height = 733.0;
    app.pointer.set(iced::Point::new(560.0, 120.0));
    drag(&mut app, Area::Reader, (0, 3), (0, 30));
    let width = view_marks::SELECTION_MENU_WIDTH.min(app.window_width - 24.0);
    let height = app.selection_menu_height();
    let (left, top) = app.selection_menu_position(width, height);
    assert!(left >= 12.0 && left + width <= 607.0 - 12.0 + 0.01);
    assert!(top >= 88.0 && top + height <= 733.0 - 100.0 + 0.01 || top == 88.0);
    app.window_height = 640.0;
    app.preferences.mark_presets = Some(
        [MarkKind::Highlight, MarkKind::Underline]
            .into_iter()
            .flat_map(|kind| {
                marks::PALETTE.map(|name| {
                    let mut p = MarkPreset::new(kind, MarkColor::Named(name));
                    p.name = Some("A long quick mark name for study".into());
                    p
                })
            })
            .collect(),
    );
    let _ = app.update(Message::Annotate(true));
    let height = app.selection_menu_height();
    let (_, top) = app.selection_menu_position(width, height);
    assert!(top >= 88.0 && top + height <= 540.01);
    app.focus = true;
    assert!(
        app.selection_menu().is_some(),
        "simple mode keeps selection actions"
    );
    let _ = app.view();
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn copied_words_never_include_the_verse_number_indent() {
    let (mut app, dir) = app();
    let _ = app.navigate(alma_32(), None);
    for size in [store::MIN_FONT_SIZE, 16.0, store::MAX_FONT_SIZE] {
        let _ = app.update(Message::FontSize(size));
        for index in [0, app.verses.len() - 1] {
            let _ = app.update(Message::Pick(
                Area::Reader,
                index,
                2,
                Phase::Press { clicks: 3 },
            ));
            let _ = app.update(Message::EndDrag);
            assert_eq!(app.reader_selected_text(), app.verses[index].text);
            assert_eq!(
                app.selected_text().as_deref(),
                Some(app.verses[index].text.as_str())
            );
            assert!(!app.verse_prefix[index].is_empty());
            assert!(
                app.verse_prefix[index]
                    .chars()
                    .all(|c| ['\u{2002}', '\u{2009}', '\u{200A}', ' '].contains(&c))
            );
        }
    }
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn verse_indent_matches_the_websites_number_slot() {
    design::load_fonts();
    for (font, size) in [
        (design::serif(), 16.0),
        (design::serif(), 22.0),
        (SANS, 16.0),
    ] {
        let indent = view::verse_indent("1", font, size);
        let width =
            design::measure(&format!("{indent}x"), size, font) - design::measure("x", size, font);
        assert!((24.0..25.5).contains(&width), "{width} at {size}");
    }
}

#[test]
fn navigating_saves_note_and_restart_restores_location() {
    let (mut app, dir) = app();
    let _ = app.update(Message::SelectVerse(3));
    app.note = text_editor::Content::with_text("Remember this thought.");
    app.note_dirty = true;
    let _ = app.update(Message::Adjacent(1));
    assert_eq!(app.preferences.last.chapter, 2);
    assert!(!app.note_dirty);
    drop(app);
    let app = App::from_directory(&dir);
    assert_eq!(app.preferences.last.chapter, 2);
    let entries = app
        .store
        .as_ref()
        .unwrap()
        .verse_notes_between(0, i64::MAX)
        .unwrap();
    assert_eq!(entries[0].note, "Remember this thought.");
    assert_eq!(entries[0].verse, 3);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn profiles_from_earlier_builds_open_with_the_web_reader_defaults() {
    let dir = directory();
    drop(Store::open(&dir).unwrap());
    let study = rusqlite::Connection::open(dir.join("study.sqlite")).unwrap();
    study
        .execute(
            "INSERT INTO preferences VALUES(1, ?1)",
            [r#"{"dark":false,"font_size":22,"serif":true,"sidebar":true,"last":{"volume":"bookofmormon","book":"alma","chapter":32}}"#],
        )
        .unwrap();
    drop(study);
    let mut app = App::from_directory(&dir);
    assert_eq!(app.preferences.font_size, 16.0);
    assert_eq!(app.reference(), "Alma 32");
    assert_eq!(app.preferences.text_width, TextWidth::Comfortable);
    let _ = app.update(Message::SetTextWidth(TextWidth::Wide));
    drop(app);
    let app = App::from_directory(&dir);
    assert_eq!(app.preferences.text_width, TextWidth::Wide);
    assert_eq!(app.preferences.font_size, 16.0);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn switching_screens_animates_the_header_then_stops_requesting_frames() {
    let (mut app, dir) = app();
    app.motion.animate = true;
    let _ = app.update(Message::SelectVerse(2));
    assert!(!app.motion.is_animating(app.now));
    let _ = app.update(Message::SetScreen(Screen::Journal));
    let started = app.now;
    assert!(app.motion.is_animating(started));
    assert_eq!(app.motion.active, 1);
    let _ = app.update(Message::Frame(started + Duration::from_millis(140)));
    let (x, _) = app.motion.indicator(app.now);
    assert!(x > 0.0 && x < 42.0, "indicator mid-glide: {x}");
    let _ = app.update(Message::Frame(started + Duration::from_millis(300)));
    assert!(!app.motion.is_animating(app.now));
    assert_eq!(app.motion.indicator(app.now).0, 42.0);
    let _ = app.update(Message::SetScreen(Screen::Reader));
    assert_eq!(app.selected, BTreeSet::from([2]));
    assert_eq!(app.reference(), "1 Nephi 1");
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn navigation_collapse_toggles_and_closes_its_settings() {
    let (mut app, dir) = app();
    let _ = app.update(Message::TogglePopover(Popover::AppSettings));
    assert_eq!(app.popover, Some(Popover::AppSettings));
    let _ = app.update(Message::ToggleNav);
    assert!(app.motion.collapsed);
    assert_eq!(app.popover, None);
    let _ = app.update(Message::ToggleNav);
    assert!(!app.motion.collapsed);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn header_panels_are_exclusive() {
    let (mut app, dir) = app();
    let _ = app.update(Message::TogglePopover(Popover::Search));
    assert_eq!(app.popover, Some(Popover::Search));
    let _ = app.update(Message::TogglePopover(Popover::ReaderSettings));
    assert_eq!(app.popover, Some(Popover::ReaderSettings));
    let _ = app.update(Message::TogglePopover(Popover::ReaderSettings));
    assert_eq!(app.popover, None);
    let _ = app.update(Message::TogglePopover(Popover::Chapters));
    let _ = app.update(Message::ClosePopover);
    assert_eq!(app.popover, None);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn breadcrumbs_reach_every_book_and_chapter() {
    let (mut app, dir) = app();
    let _ = app.update(Message::TogglePopover(Popover::Chapters));
    assert_eq!(app.library_book.as_deref(), Some("1nephi"));
    let _ = app.update(Message::TogglePopover(Popover::Library));
    assert_eq!(app.popover, Some(Popover::Library));
    assert_eq!(app.library_book, None);
    let _ = app.update(Message::LibraryVolume("newtestament".into()));
    let _ = app.update(Message::LibraryBook(Some("john".into())));
    assert_eq!(app.library_book.as_deref(), Some("john"));
    let _ = app.update(Message::Navigate(
        Location {
            volume: "newtestament".into(),
            book: "john".into(),
            chapter: 3,
        },
        None,
    ));
    assert_eq!(app.reference(), "John 3");
    assert_eq!(app.popover, None);
    let _ = app.update(Message::LibraryVolume("bookofmormon".into()));
    let _ = app.update(Message::LibraryBook(Some("enos".into())));
    assert_eq!(app.reference(), "Enos 1");
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn log_opens_for_the_chapter_and_closing_it_saves_the_note() {
    let (mut app, dir) = app();
    let _ = app.update(Message::ToggleLog);
    assert!(app.log_open);
    let _ = app.update(Message::MarkRead);
    assert!(app.read);
    let _ = app.update(Message::SelectVerse(4));
    app.note = text_editor::Content::with_text("Logged.");
    app.note_dirty = true;
    let _ = app.update(Message::ToggleLog);
    assert!(!app.log_open);
    assert!(app.selected.is_empty());
    assert_eq!(app.annotations[0].note, "Logged.");
    drop(app);
    let app = App::from_directory(&dir);
    assert!(app.read);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn stale_search_results_do_not_replace_new_results() {
    let (mut app, dir) = app();
    app.search.generation = 2;
    let _ = app.update(Message::SearchDone(
        1,
        Ok(SearchResults {
            hits: vec![],
            more: true,
        }),
    ));
    assert!(!app.search.results.more);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn submitting_pending_search_waits_for_the_current_query() {
    let (mut app, dir) = app();
    app.popover = Some(Popover::Search);
    let path = app.store.as_ref().unwrap().scripture_path.clone();
    let old = Store::search(&path, "synagogues", None, false).unwrap();
    app.search.results = old.clone();
    let _ = app.update(Message::SearchInput("Alma 32:21".into()));
    let generation = app.search.generation;
    assert!(
        app.search.results.hits.is_empty(),
        "old results must not remain clickable"
    );
    let _ = app.update(Message::SubmitSearch);
    let _ = app.update(Message::SearchDone(generation - 1, Ok(old)));
    assert!(app.search.submit_when_ready);
    let current = Store::search(&path, "Alma 32:21", None, false).unwrap();
    let _ = app.update(Message::SearchDone(generation, Ok(current)));
    assert_eq!(app.reference(), "Alma 32");
    assert!(app.selected.contains(&21));
    assert_eq!(app.popover, None);
    assert!(!app.search.submit_when_ready);

    app.popover = Some(Popover::Search);
    let _ = app.update(Message::SearchInput("John 3:16".into()));
    let _ = app.update(Message::SubmitSearch);
    app.popover = None;
    let current = Store::search(&path, "John 3:16", None, false).unwrap();
    let _ = app.update(Message::SearchDone(app.search.generation, Ok(current)));
    assert_eq!(app.reference(), "Alma 32");
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_shared_passage_opens_with_its_verses_selected() {
    let (mut app, dir) = app();
    let _ = app.update(Message::OpenLink(
        "https://www.versetogether.org/share/bookofmormon/alma/32/21-23,27".into(),
    ));
    assert_eq!(app.reference(), "Alma 32");
    assert_eq!(
        app.selected.iter().copied().collect::<Vec<_>>(),
        [21, 22, 23, 27]
    );
    let _ = app.update(Message::OpenLink("/browse/newtestament/john/3#v-16".into()));
    assert_eq!(app.reference(), "John 3");
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn the_journal_editor_undoes_and_redoes_like_the_websites() {
    use journal_ui::JournalMsg;
    use md_editor::{Action, Edit};
    let (mut app, dir) = app();
    let today = store::today();
    app.start_note(&today, None, "", None);
    let typed = |app: &mut App, text: &str| {
        for c in text.chars() {
            let edit = if c == '\n' {
                Edit::Enter
            } else {
                Edit::Insert(c)
            };
            if let Some((_, at)) = &mut app.journal.open.as_mut().unwrap().last_edit {
                *at = Instant::now();
            }
            let _ = app.update(Message::Journal(JournalMsg::Body(Action::Edit(edit))));
        }
    };
    typed(&mut app, "Seeds");
    typed(&mut app, " ");
    typed(&mut app, "of faith");
    let body = |app: &App| app.journal.open.as_ref().unwrap().body.text();
    assert_eq!(body(&app), "Seeds of faith");
    let _ = app.update(Message::Journal(JournalMsg::Undo));
    assert_eq!(body(&app), "Seeds of ");
    let _ = app.update(Message::Journal(JournalMsg::Undo));
    assert_eq!(body(&app), "Seeds of");
    let _ = app.update(Message::Journal(JournalMsg::Redo));
    assert_eq!(body(&app), "Seeds of ");
    typed(&mut app, "x");
    let _ = app.update(Message::Journal(JournalMsg::Redo));
    assert_eq!(body(&app), "Seeds of x");
    for _ in 0..10 {
        let _ = app.update(Message::Journal(JournalMsg::Undo));
    }
    assert_eq!(body(&app), "");
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn all_guides_are_available_and_scripture_links_stay_native() {
    let (mut app, dir) = app();
    for guide in lessons::guides() {
        let _ = app.update(Message::Lesson(lessons_ui::LessonMsg::Open(
            guide.start_date.clone(),
        )));
        let open = app.lessons.open.as_ref().unwrap();
        assert!(open.sections.len() > 3, "{}", guide.slug);
        assert!(!open.companion.chapters.is_empty(), "{}", guide.slug);
        assert!(
            open.scripture.iter().all(|s| !s.verses.is_empty()),
            "{}",
            guide.slug
        );
        assert!(
            open.companion.chapters.iter().any(|c| c.heading.is_some()),
            "{}",
            guide.slug
        );
    }
    assert_eq!(app.screen, Screen::Guides);
    let (l, _) = app
        .scripture_link("https://www.churchofjesuschrist.org/study/scriptures/ot/isa/40?lang=eng")
        .unwrap();
    assert_eq!(l.book, "isaiah");
    assert_eq!(l.chapter, 40);
    assert!(app.scripture_link("file:///etc/passwd").is_none());
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn selected_words_are_marked_exactly_and_survive_restart() {
    let (mut app, dir) = app();
    let _ = app.navigate(alma_32(), None);
    let index = 20;
    let text = app.verses[index].text.clone();
    let words = "faith is not to have a perfect knowledge";
    let byte = text.find(words).unwrap();
    let prefix = app.verse_prefix[index].len();
    drag(
        &mut app,
        Area::Reader,
        (index, prefix + byte + words.len()),
        (index, prefix + byte),
    );
    assert_eq!(app.word_selection.len(), 1);
    let (_, range) = app.word_selection[0].clone();
    assert_eq!(
        range.end - range.start,
        words.encode_utf16().count(),
        "UTF-16 units of the selected words"
    );
    assert_eq!(app.reader_selected_text(), words);
    let _ = app.update(Message::QuickMark(1, true));
    let marks = &app.annotations[0].marks;
    assert_eq!(marks.highlight, None, "only the words, not the verse");
    assert_eq!(marks.text_marks.len(), 1);
    assert_eq!(marks.text_marks[0].text, words);
    assert!(app.mark_applied(MarkKind::Highlight, &MarkColor::Named("blue"), true));
    let _ = app.update(Message::ClearWords);
    assert!(app.word_selection.is_empty() && app.drag.is_none());
    drop(app);
    let app = App::from_directory(&dir);
    let saved = app.store.as_ref().unwrap().annotations(&alma_32()).unwrap();
    assert_eq!(saved[0].verse, 21);
    assert_eq!(saved[0].marks.text_marks[0].text, words);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_selection_runs_across_verses_and_marks_each_verses_own_words() {
    let (mut app, dir) = app();
    let _ = app.navigate(alma_32(), None);
    let (a, b) = (20, 22);
    let start = app.verse_prefix[a].len() + app.verses[a].text.find("faith is").unwrap();
    let end_words: String = app.verses[b]
        .text
        .split(' ')
        .take(4)
        .collect::<Vec<_>>()
        .join(" ");
    let end_words = end_words.as_str();
    let end =
        app.verse_prefix[b].len() + app.verses[b].text.find(end_words).unwrap() + end_words.len();
    drag(&mut app, Area::Reader, (a, start), (b, end));
    let verses: Vec<u32> = app
        .word_selection
        .iter()
        .map(|(i, _)| app.verses[*i].number)
        .collect();
    assert_eq!(verses, [21, 22, 23]);
    let text = app.reader_selected_text();
    assert!(text.starts_with("faith is not"));
    assert!(text.contains(&app.verses[21].text));
    assert!(text.ends_with(end_words));
    let _ = app.update(Message::QuickMark(1, true));
    let marked: Vec<(u32, String)> = app
        .annotations
        .iter()
        .flat_map(|x| {
            x.marks
                .text_marks
                .iter()
                .map(move |m| (x.verse, m.text.clone()))
        })
        .collect();
    assert_eq!(marked.len(), 3);
    assert!(marked[0].1.starts_with("faith is not") && marked[0].0 == 21);
    assert_eq!(marked[1], (22, app.verses[21].text.clone()));
    assert!(marked[2].1.ends_with(end_words) && marked[2].0 == 23);
    assert!(app.mark_applied(MarkKind::Highlight, &MarkColor::Named("blue"), true));
    assert_eq!(app.selected_text().as_deref(), Some(text.as_str()));
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn words_selected_in_a_comparison_mark_only_the_kjv_words() {
    let (mut app, dir) = app();
    let _ = app.navigate(alma_32(), None);
    let index = 20;
    let kjv = app.verses[index].text.clone();
    let other = kjv.replace("perfect knowledge", "complete understanding");
    app.tools.compare = vec![(
        "bsb".into(),
        crate::reader_tools::Load::Ready(vec![Verse {
            number: 21,
            text: other,
        }]),
    )];
    for side_by_side in [false, true] {
        app.preferences.side_by_side = side_by_side;
        let shown = app.verse_shown(index).unwrap();
        let display = shown.text();
        if !side_by_side {
            assert!(display.contains("perfect knowledge / complete understanding"));
        }
        let from = display.find("a perfect").unwrap();
        let to = display.find("of things").unwrap() + "of things".len();
        drag(&mut app, Area::Reader, (index, from), (index, to));
        assert_eq!(app.word_selection.len(), 1);
        assert_eq!(app.reader_selected_text(), "a perfect knowledge of things");
        let (_, range) = app.word_selection[0].clone();
        let units: Vec<u16> = kjv.encode_utf16().collect();
        assert_eq!(
            String::from_utf16(&units[range.start..range.end]).unwrap(),
            "a perfect knowledge of things"
        );
        if !side_by_side {
            let o = display.find("complete").unwrap();
            drag(&mut app, Area::Reader, (index, o), (index, o + 8));
            assert!(app.word_selection.is_empty());
        }
    }
    app.preferences.side_by_side = false;
    let shown = app.verse_shown(index).unwrap();
    let display = shown.text();
    let from = display.find("a perfect").unwrap();
    let to = display.find("of things").unwrap() + "of things".len();
    drag(&mut app, Area::Reader, (index, from), (index, to));
    let _ = app.update(Message::QuickMark(0, true));
    let saved = &app.annotations[0];
    assert_eq!(
        saved.marks.text_marks[0].text,
        "a perfect knowledge of things"
    );
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_lesson_selection_across_a_chapter_break_marks_and_quotes_each_chapter() {
    use crate::lessons_ui::LessonMsg;
    let (mut app, dir) = app();
    let _ = app.update(Message::Lesson(LessonMsg::Open("2026-10-26".into())));
    let _ = app.update(Message::SetScreen(Screen::Guides));
    let open = app.lessons.open.as_ref().unwrap();
    let last = open.scripture[0].verses.len() - 1;
    let first_label = open.companion.chapters[0].location.clone();
    let next_label = open.companion.chapters[1].location.clone();
    let end_text = open.scripture[0].verses[last].text.clone();
    let next_text = open.scripture[1].verses[0].text.clone();
    let indent = app
        .lesson_indent(open.scripture[0].verses[last].number)
        .len();
    let next_indent = app.lesson_indent(1).len();
    let from = indent + end_text.match_indices(' ').nth(3).unwrap().0 + 1;
    let to = next_indent + next_text.match_indices(' ').nth(2).unwrap().0;
    drag(
        &mut app,
        Area::Lesson,
        (text_selection::lesson_block(0, last), from),
        (text_selection::lesson_block(1, 0), to),
    );
    assert_eq!(app.lessons.words.len(), 2);
    assert_eq!(app.lessons.words[0].0, 0);
    assert_eq!(app.lessons.words[1], (1, 1, app.lessons.words[1].2.clone()));
    let reference = app.lesson_reference(&app.lesson_selected_verses());
    assert_eq!(
        reference,
        format!(
            "Jeremiah {}:{}; {}:1",
            first_label.chapter,
            last + 1,
            next_label.chapter
        )
    );
    let _ = app.update(Message::QuickMark(0, true));
    let store = app.store.as_ref().unwrap();
    let a = store.annotations(&first_label).unwrap();
    let b = store.annotations(&next_label).unwrap();
    assert!(end_text.ends_with(&a[0].marks.text_marks[0].text));
    assert!(next_text.starts_with(&b[0].marks.text_marks[0].text));
    assert_eq!(a[0].marks.highlight, None);
    let excerpt = app.lesson_excerpt();
    assert!(excerpt.starts_with(&format!(
        "**[Jeremiah {}:{}](</browse/oldtestament/jeremiah/{}#v-{}>)**\n> ",
        first_label.chapter,
        last + 1,
        first_label.chapter,
        last + 1
    )));
    assert!(excerpt.contains(&format!(
        "\n\n**[Jeremiah {}:1](</browse/oldtestament/jeremiah/{}#v-1>)**\n> ",
        next_label.chapter, next_label.chapter
    )));
    let _ = app.update(Message::Lesson(LessonMsg::VerseNote));
    if let Some((.., content)) = &mut app.lessons.note {
        content.perform(text_editor::Action::Edit(text_editor::Edit::Paste(
            std::sync::Arc::new("Hope after lament".into()),
        )));
    }
    let _ = app.update(Message::Lesson(LessonMsg::SaveVerseNote));
    let a = app
        .store
        .as_ref()
        .unwrap()
        .annotations(&first_label)
        .unwrap();
    assert_eq!(a[0].note, "Hope after lament");
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn guide_selections_run_across_paragraphs_and_are_anchored_like_the_website() {
    use crate::guide_marks::GuideMsg;
    use crate::lessons_ui::LessonMsg;
    let (mut app, dir) = app();
    let _ = app.update(Message::Lesson(LessonMsg::Open("2026-10-26".into())));
    let open = app.lessons.open.as_ref().unwrap();
    let part = &open.prose.parts[0];
    let i = (0..part.blocks.len() - 1)
        .find(|&i| {
            let (s0, b0, _) = part.blocks[i];
            let (s1, b1, _) = part.blocks[i + 1];
            matches!(
                open.prose.blocks[s0][b0].kind,
                crate::guide_text::Kind::Paragraph
            ) && matches!(
                open.prose.blocks[s1][b1].kind,
                crate::guide_text::Kind::Paragraph
            )
        })
        .unwrap();
    let (s0, b0, _) = part.blocks[i];
    let (s1, b1, _) = part.blocks[i + 1];
    let first = open.prose.blocks[s0][b0].text();
    let second = open.prose.blocks[s1][b1].text();
    let from = first.len() - first.split(' ').next_back().unwrap().len();
    let to = second.find(' ').unwrap();
    drag(
        &mut app,
        Area::Guide,
        (text_selection::guide_block(0, i), from),
        (text_selection::guide_block(0, i + 1), to),
    );
    let sel = app.lessons.guide.selection.clone().unwrap();
    assert!(sel.done);
    let _ = app.update(Message::Guide(GuideMsg::QuickMark(0)));
    let marks = app
        .store
        .as_ref()
        .unwrap()
        .guide_marks("2026-10-26")
        .unwrap();
    assert_eq!(marks.len(), 1);
    let anchor = &marks[0].anchor;
    assert_eq!(
        anchor.exact,
        format!(
            "{}\n{}",
            first.split(' ').next_back().unwrap(),
            second.split(' ').next().unwrap()
        )
    );
    let open = app.lessons.open.as_ref().unwrap();
    assert_eq!(
        open.prose.parts[0].resolve(anchor),
        Some((sel.start, sel.end))
    );
    assert_eq!(app.lessons.guide.placed.len(), 1);
    let _ = app.update(Message::Guide(GuideMsg::QuickMark(0)));
    assert!(
        app.store
            .as_ref()
            .unwrap()
            .guide_marks("2026-10-26")
            .unwrap()
            .is_empty()
    );
    let _ = app.update(Message::Pick(
        Area::Guide,
        text_selection::guide_block(0, i),
        from,
        Phase::Press { clicks: 1 },
    ));
    let _ = app.update(Message::Pick(
        Area::Guide,
        text_selection::guide_block(1, 0),
        3,
        Phase::Drag,
    ));
    let _ = app.update(Message::EndDrag);
    assert_eq!(app.lessons.guide.selection.as_ref().map(|s| s.part), None);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn browse_opens_the_library_and_returns_where_browsing_was_left() {
    use library_ui::{LibraryMsg, LibraryPage};
    let (mut app, dir) = app();
    let _ = app.navigate(alma_32(), None);
    let _ = app.update(Message::Library(LibraryMsg::Nav));
    assert_eq!(app.screen, Screen::Library);
    assert_eq!(app.library, LibraryPage::Home);
    let _ = app.update(Message::Library(LibraryMsg::Show(LibraryPage::Volume(
        "bookofmormon".into(),
    ))));
    let _ = app.update(Message::Library(LibraryMsg::Show(LibraryPage::Book(
        "bookofmormon".into(),
        "alma".into(),
    ))));
    assert_eq!(
        app.library,
        LibraryPage::Book("bookofmormon".into(), "alma".into())
    );
    let _ = app.update(Message::Library(LibraryMsg::Back));
    assert_eq!(app.library, LibraryPage::Volume("bookofmormon".into()));
    let _ = app.update(Message::Library(LibraryMsg::Show(LibraryPage::Volume(
        "doctrineandcovenants".into(),
    ))));
    assert_eq!(
        app.library,
        LibraryPage::Book("doctrineandcovenants".into(), "doctrineandcovenants".into())
    );
    let _ = app.update(Message::Library(LibraryMsg::Back));
    assert_eq!(app.library, LibraryPage::Home);
    let _ = app.update(Message::Library(LibraryMsg::Show(LibraryPage::Book(
        "bookofmormon".into(),
        "enos".into(),
    ))));
    assert_eq!(app.screen, Screen::Reader);
    assert_eq!(app.preferences.last.book, "enos");
    let _ = app.update(Message::Library(LibraryMsg::Nav));
    let _ = app.update(Message::Library(LibraryMsg::Continue));
    assert_eq!(
        (app.screen, app.preferences.last.chapter),
        (Screen::Reader, 1)
    );
    let _ = app.update(Message::SetScreen(Screen::Journal));
    let _ = app.update(Message::Library(LibraryMsg::Nav));
    assert_eq!(app.screen, Screen::Reader);
    let _ = app.update(Message::Library(LibraryMsg::Nav));
    let _ = app.update(Message::SetScreen(Screen::Journal));
    let _ = app.update(Message::Library(LibraryMsg::Nav));
    assert_eq!(app.screen, Screen::Reader);
    let _ = app.update(Message::Library(LibraryMsg::Nav));
    let _ = app.update(Message::Library(LibraryMsg::Show(LibraryPage::Volume(
        "pearl".into(),
    ))));
    let _ = app.update(Message::SetScreen(Screen::Guides));
    let _ = app.update(Message::Library(LibraryMsg::Nav));
    assert_eq!(
        (app.screen, app.library.clone()),
        (Screen::Library, LibraryPage::Volume("pearl".into()))
    );
    let l = alma_32();
    let source = NoteSource::scripture("Alma", &l, None);
    app.store
        .as_mut()
        .unwrap()
        .set_read(&l, &source, true)
        .unwrap();
    let _ = app.update(Message::Library(LibraryMsg::Show(LibraryPage::Book(
        "bookofmormon".into(),
        "alma".into(),
    ))));
    assert_eq!(app.library_read, vec![32]);
    let _ = app.view();
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn quick_marks_can_be_renamed_reordered_and_removed() {
    let (mut app, dir) = app();
    let _ = app.update(Message::PresetName(0, "Blessings".into()));
    let _ = app.update(Message::PresetUp(5));
    let presets = app.preferences.presets();
    assert_eq!(presets[0].name.as_deref(), Some("Blessings"));
    assert_eq!(presets[4].kind, MarkKind::Underline);
    let _ = app.update(Message::PresetRemove(0));
    assert_eq!(app.preferences.presets().len(), 5);
    drop(app);
    let app = App::from_directory(&dir);
    assert_eq!(app.preferences.presets().len(), 5);
    assert_eq!(app.preferences.presets()[3].kind, MarkKind::Underline);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn quick_marks_change_style_and_custom_color_and_keep_them_after_restart() {
    let (mut app, dir) = app();
    let _ = app.update(Message::PresetStyle(
        0,
        MarkKind::Underline,
        MarkColor::Named("yellow"),
    ));
    assert_eq!(app.preferences.presets()[0].kind, MarkKind::Underline);
    let _ = app.update(Message::PresetStyle(
        1,
        MarkKind::Underline,
        MarkColor::Named("red"),
    ));
    assert_eq!(
        app.presets.error.as_deref(),
        Some("Red underline is already quick mark 6.")
    );
    assert_eq!(app.preferences.presets()[1].kind, MarkKind::Highlight);
    let _ = app.update(Message::PresetCustom(Some(1)));
    let _ = app.update(Message::PresetCustomInput("3A7BD5".into()));
    let _ = app.update(Message::PresetCustomApply);
    assert_eq!(
        app.preferences.presets()[1].color,
        MarkColor::parse("#3a7bd5").unwrap()
    );
    assert!(app.presets.custom.is_none());
    let _ = app.update(Message::NewPresetStyle(
        MarkKind::Underline,
        MarkColor::Named("green"),
    ));
    let _ = app.update(Message::NewPresetName("Promises".into()));
    let _ = app.update(Message::AddNewPreset);
    let _ = app.update(Message::PresetDown(0));
    let _ = app.view();
    drop(app);
    let app = App::from_directory(&dir);
    let presets = app.preferences.presets();
    assert_eq!(presets.len(), 7);
    assert_eq!(presets[1].kind, MarkKind::Underline);
    assert_eq!(presets[1].color, MarkColor::Named("yellow"));
    assert_eq!(presets[0].color, MarkColor::parse("#3a7bd5").unwrap());
    assert_eq!(presets[6].name.as_deref(), Some("Promises"));
    assert_eq!(presets[6].kind, MarkKind::Underline);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn lesson_contents_group_chapters_with_passages_that_open_on_their_own() {
    use crate::lessons_ui::{ContentsGroup, LessonMsg, contents};
    let (mut app, dir) = app();
    let _ = app.update(Message::Lesson(LessonMsg::Open("2026-10-26".into())));
    let open = app.lessons.open.as_ref().expect("lesson");
    let items = contents(&open.sections, &open.companion);
    let titles = |g: ContentsGroup| {
        items
            .iter()
            .filter(|i| i.group == g)
            .map(|i| i.title.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(
        titles(ContentsGroup::Introduction),
        ["Historical and Literary Context", "Significant Insights"]
    );
    let chapters: Vec<_> = items
        .iter()
        .filter(|i| i.group == ContentsGroup::Chapters)
        .collect();
    assert_eq!(chapters.len(), 9);
    assert_eq!(
        chapters[0].chapter,
        Some((
            "Jeremiah 31".to_string(),
            Some("Mourning Turned to Joy for All Israel".to_string())
        ))
    );
    assert_eq!(chapters[8].chapter.as_ref().unwrap().0, "Lamentations 3");
    let (first_passage, short, title) = chapters[0].passages[0].clone();
    assert_eq!(short, "31:1–3");
    assert_eq!(title, "Everlasting Love for All the Families of Israel");
    assert_eq!(
        titles(ContentsGroup::Closing),
        ["Weekly Study and Discussion Plan", "Public Sources"]
    );
    let (j31, j32) = (chapters[0].section, chapters[1].section);
    let _ = app.update(Message::TogglePopover(Popover::Contents));
    assert!(!app.contents_entry_open(j31) && !app.contents_entry_open(j32));
    let _ = app.update(Message::Lesson(LessonMsg::ToggleContents(j32)));
    assert!(app.contents_entry_open(j32) && !app.contents_entry_open(j31));
    let _ = app.view();
    let _ = app.update(Message::Lesson(LessonMsg::Jump(first_passage)));
    assert_eq!(app.popover, None);
    assert_eq!(app.lessons.contents_current, Some(j31));
    assert!(app.contents_entry_open(j31));
    let _ = app.update(Message::TogglePopover(Popover::Contents));
    let _ = app.update(Message::ClosePopover);
    assert_eq!(app.popover, None);
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn share_links_match_the_websites_share_pages() {
    let (mut app, dir) = app();
    let _ = app.update(Message::Navigate(
        Location {
            volume: "doctrineandcovenants".into(),
            book: "doctrineandcovenants".into(),
            chapter: 4,
        },
        Some(2),
    ));
    app.selected.extend([3, 4, 6]);
    assert_eq!(
        app.share_link(),
        "https://www.versetogether.org/share/dnc/doctrineandcovenants/4/2-4,6"
    );
    drop(app);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn autosave_persists_open_verse_and_journal_drafts_without_leaving() {
    let (mut app, dir) = app();
    let location = app.preferences.last.clone();
    let _ = app.update(Message::SelectVerse(1));
    let _ = app.update(Message::EditNote(text_editor::Action::Edit(
        text_editor::Edit::Paste(std::sync::Arc::new(
            "Verse draft survives a forced quit".into(),
        )),
    )));
    assert!(app.has_unsaved_notes());
    let _ = app.update(Message::Autosave);
    assert!(!app.note_dirty);
    assert_eq!(
        app.store.as_ref().unwrap().annotations(&location).unwrap()[0].note,
        "Verse draft survives a forced quit"
    );
    app.start_note(&store::today(), None, "", None);
    let _ = app.update(Message::Journal(journal_ui::JournalMsg::Body(
        md_editor::Action::Edit(md_editor::Edit::Paste(std::sync::Arc::new(
            "# Autosaved reflection".into(),
        ))),
    )));
    let _ = app.update(Message::Autosave);
    assert!(app.journal.open.is_some());
    assert!(!app.has_unsaved_notes());
    let id = app.journal.open.as_ref().unwrap().note.id.clone();
    let saved = Store::open(&dir).unwrap().note(&id).unwrap().unwrap();
    assert_eq!(saved.markdown(), "# Autosaved reflection");
    assert_eq!(saved.display_title(), "Autosaved reflection");
    drop(app);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn failed_autosave_keeps_the_draft_and_retries_without_losing_text() {
    let (mut app, dir) = app();
    app.start_note(&store::today(), None, "", None);
    let _ = app.update(Message::Journal(journal_ui::JournalMsg::Body(
        md_editor::Action::Edit(md_editor::Edit::Paste(std::sync::Arc::new(
            "# Keep this draft".into(),
        ))),
    )));
    let db = rusqlite::Connection::open(dir.join("study.sqlite")).unwrap();
    db.execute_batch("CREATE TRIGGER reject_autosave BEFORE INSERT ON notes BEGIN SELECT RAISE(ABORT,'test write failure'); END;").unwrap();
    let _ = app.update(Message::Autosave);
    assert!(app.has_unsaved_notes());
    assert!(app.autosave_failed);
    assert!(app.error.as_ref().unwrap().contains("test write failure"));
    assert_eq!(
        app.journal.open.as_ref().unwrap().body.text(),
        "# Keep this draft"
    );
    db.execute_batch("DROP TRIGGER reject_autosave;").unwrap();
    let _ = app.update(Message::Autosave);
    assert!(!app.has_unsaved_notes());
    assert!(!app.autosave_failed);
    drop(app);
    drop(db);
    std::fs::remove_dir_all(dir).unwrap();
}
