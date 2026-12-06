mod calendar_view;
mod editor_view;
mod entries_view;
mod update;

use crate::anim::{CubicBezier, NAV, Transition};
use crate::date_picker::{self, Calendar};
use crate::journal;
use crate::md_editor;
use crate::store::{self, JournalGoals, Note, NoteSource};
use iced::Color;
use std::sync::OnceLock;
use std::time::Instant;

const NOTES_EASE: CubicBezier = CubicBezier::new(0.2, 0.0, 0.0, 1.0);
const GAP: f32 = 20.0;
const PHONE_BELOW: f32 = 1024.0;
pub(crate) const CHOOSER: &str = "journal-chooser";
const ON_ART: Color = Color::from_rgb(0xfb as f32 / 255., 0xf7 as f32 / 255., 0xec as f32 / 255.);
const ART_BUTTON: Color =
    Color::from_rgb(0xe3 as f32 / 255., 0x90 as f32 / 255., 0x7a as f32 / 255.);
const UNDO_LIMIT: usize = 200;
const MAX_LOG_CHOICES: usize = 8;

pub struct OpenNote {
    pub note: Note,
    pub body: md_editor::Content,
    pub dirty: bool,
    pub confirm_delete: bool,
    pub prompt: Option<String>,
    pub undo: Vec<String>,
    pub redo: Vec<String>,
    pub last_edit: Option<(EditKind, std::time::Instant)>,
    pub status: String,
    pub saved_at: Option<i64>,
}

impl OpenNote {
    pub fn read_only(&self) -> bool {
        store::status_is_read_only(&self.status)
    }

    pub fn can_delete(&self) -> bool {
        self.status != "published"
    }
}

pub const READ_ONLY_COPY_NOTICE: &str = "This note was published, so it can't be changed. What you wrote was kept as a separate draft, which you're editing now.";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EditKind {
    Typing,
    Break,
    Delete,
    Paste,
}

pub struct Composer {
    pub draft: OpenNote,
    pub shown: bool,
    pub day: String,
    pub edited: bool,
    pub problem: Option<String>,
    pub focused: bool,
}

impl Composer {
    pub(super) fn pristine(&self) -> bool {
        !self.edited && self.draft.body.is_empty() && self.draft.note.reading_at.is_none()
    }

    pub(super) fn has_content(&self) -> bool {
        !self.draft.body.text().trim().is_empty() || self.draft.note.reading_at.is_some()
    }

    pub(super) fn recovery(&self) -> store::EntryDraft {
        let note = &self.draft.note;
        store::EntryDraft {
            id: note.id.clone(),
            text: self.draft.body.text(),
            day: self.day.clone(),
            journal_date: note.journal_date.clone(),
            source: note.source.clone(),
            reading_at: note.reading_at,
            prompt: self.draft.prompt.clone(),
            edited: self.edited,
        }
    }

    pub(super) fn recovered(kept: store::EntryDraft) -> Self {
        let mut draft = blank_entry(&kept.journal_date, kept.prompt);
        draft.note.id = kept.id;
        draft.note.source = kept.source;
        draft.note.reading_at = kept.reading_at;
        draft.body = md_editor::Content::with_text(&kept.text);
        Self {
            draft,
            shown: true,
            day: kept.day,
            edited: kept.edited,
            problem: None,
            focused: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DateField {
    Day,
    ReadOn,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DatePicker {
    pub field: DateField,
    pub calendar: Calendar,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReadingTarget {
    Note,
    Composer,
}

pub struct ReadingEdit {
    pub target: ReadingTarget,
    pub choices: Vec<NoteSource>,
    pub chosen: usize,
    pub part: bool,
    pub start: String,
    pub end: String,
    pub date: String,
    pub error: Option<String>,
    pub editing: bool,
}

pub struct JournalState {
    pub month: String,
    pub day: String,
    pub entries: Vec<journal::Entry>,
    pub notes: Vec<Note>,
    pub prompt: usize,
    pub open: Option<OpenNote>,
    pub composer: Option<Composer>,
    pub reading: Option<ReadingEdit>,
    pub motion: Transition,
    pub goal_draft: Option<JournalGoals>,
    pub goal_error: Option<String>,
    pub goals_saved: bool,
    pub notice: Option<String>,
    pub statuses: std::collections::HashMap<String, String>,
    pub recent_sources: Vec<NoteSource>,
    pub phone_day: bool,
    pub snap_list: bool,
    pub date: Option<DatePicker>,
    pub entry_unkept: bool,
}

impl JournalState {
    pub fn new(now: Instant) -> Self {
        let today = store::today();
        Self {
            month: journal::month_of(&today),
            day: today,
            entries: vec![],
            notes: vec![],
            prompt: 0,
            open: None,
            composer: None,
            reading: None,
            motion: Transition::new(0.0, NAV, NOTES_EASE, now),
            goal_draft: None,
            goal_error: None,
            goals_saved: false,
            notice: None,
            statuses: Default::default(),
            recent_sources: vec![],
            phone_day: false,
            snap_list: false,
            date: None,
            entry_unkept: false,
        }
    }
}

#[derive(Debug, Clone)]
pub enum JournalMsg {
    Month(i32),
    Today,
    Day(String),
    New(Option<String>),
    NextPrompt,
    Open(String),
    Close,
    ShowCalendar,
    Body(md_editor::Action),
    Undo,
    Redo,
    Delete,
    ConfirmDelete(bool),
    ComposerBody(md_editor::Action),
    ComposerUndo,
    ComposerRedo,
    ComposerDay(String),
    ComposerFocus(bool),
    SaveEntry,
    CloseComposer,
    Reading(ReadingTarget),
    ReadingChoose(usize),
    ReadingPart(bool),
    ReadingStart(String),
    ReadingEnd(String),
    ReadingDate(String),
    ReadingSave,
    ReadingRemove,
    ReadingCancel,
    EditGoals,
    GoalStep(bool, i32),
    SaveGoals,
    CancelGoals,
    OpenSource(NoteSource),
    DeleteReading(String),
    DateOpen(DateField),
    DateClose,
    DateMonth(i32),
    DateStep(i64),
    DateEnter,
    DatePick(DateField, Option<String>),
}

pub(crate) fn short_day_heading(day: &str) -> String {
    journal::date(day)
        .map(|d| d.format("%a, %b %-d, %Y").to_string())
        .unwrap_or_default()
}

pub(super) fn clock(secs: i64) -> String {
    chrono::DateTime::from_timestamp(secs, 0)
        .map(|t| {
            t.with_timezone(&chrono::Local)
                .format("%-I:%M %p")
                .to_string()
        })
        .unwrap_or_default()
}

pub(super) fn blank_entry(day: &str, prompt: Option<String>) -> OpenNote {
    OpenNote {
        note: Note::new(day, None),
        body: md_editor::Content::with_text(""),
        dirty: false,
        confirm_delete: false,
        prompt,
        undo: vec![],
        redo: vec![],
        last_edit: None,
        status: "draft".into(),
        saved_at: None,
    }
}

pub(super) fn edit_entry(open: &mut OpenNote, action: md_editor::Action) {
    if let md_editor::Action::Edit(edit) = &action {
        let kind = match edit {
            md_editor::Edit::Insert(c) if !c.is_whitespace() => EditKind::Typing,
            md_editor::Edit::Insert(_) | md_editor::Edit::Enter => EditKind::Break,
            md_editor::Edit::Paste(_) => EditKind::Paste,
            _ => EditKind::Delete,
        };
        let now = std::time::Instant::now();
        let grouped = open.last_edit.is_some_and(|(last, at)| {
            last == kind
                && kind != EditKind::Paste
                && now.duration_since(at) < std::time::Duration::from_secs(1)
        });
        if !grouped {
            open.undo.push(open.body.text());
            if open.undo.len() > UNDO_LIMIT {
                open.undo.remove(0);
            }
        }
        open.redo.clear();
        open.last_edit = Some((kind, now));
    }
    open.dirty |= action.is_edit();
    open.body.perform(action);
}

pub(super) fn step_history(open: &mut OpenNote, undo: bool) {
    let (from, to) = if undo {
        (&mut open.undo, &mut open.redo)
    } else {
        (&mut open.redo, &mut open.undo)
    };
    if let Some(text) = from.pop() {
        let current = open.body.text();
        open.body = md_editor::Content::with_text(&text);
        open.body.place_after_change(&current);
        to.push(current);
        open.dirty = true;
        open.last_edit = None;
    }
}

pub(crate) fn chapter_source(source: &NoteSource) -> NoteSource {
    if source.kind != store::SourceKind::Scripture || source.verse_start.is_none() {
        return source.clone();
    }
    static VERSES: OnceLock<regex::Regex> = OnceLock::new();
    let verses = VERSES.get_or_init(|| regex::Regex::new(r":\d+(?:[-–]\d+)?$").unwrap());
    NoteSource {
        label: verses.replace(&source.label, "").into_owned(),
        href: source.href.split('#').next().unwrap_or("").to_string(),
        verse_start: None,
        verse_end: None,
        ..source.clone()
    }
}

pub(super) fn chapter_key(source: &NoteSource) -> String {
    let chapter = chapter_source(source);
    format!("{:?}|{}", chapter.kind, chapter.href)
}

pub(crate) fn field_date(day: &str) -> String {
    journal::date(day)
        .map(|d| d.format("%m/%d/%Y").to_string())
        .unwrap_or_default()
}

pub(crate) fn parse_field_date(value: &str) -> Option<String> {
    date_picker::parse_typed_date(value)
}
