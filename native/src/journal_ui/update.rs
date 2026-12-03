use super::{
    CHOOSER, Composer, DateField, DatePicker, JournalMsg, MAX_LOG_CHOICES, OpenNote,
    READ_ONLY_COPY_NOTICE, ReadingEdit, ReadingTarget, blank_entry, chapter_key, chapter_source,
    edit_entry, field_date, parse_field_date, step_history,
};
use crate::date_picker::{self, Calendar};
use crate::header::CONTENT_TOP;
use crate::journal::{self, Entry, REFLECTION_PROMPTS};
use crate::md_editor;
use crate::store::{self, JournalGoals, Note, NoteSource};
use crate::{App, Message};
use iced::Task;
use std::time::Instant;

impl App {
    pub(crate) fn journal_goals(&self) -> JournalGoals {
        self.account_goals().unwrap_or(self.preferences.goals)
    }

    pub(crate) fn reload_journal(&mut self) {
        let Some(s) = &self.store else { return };
        let today = store::today();
        let grid = journal::month_grid(&self.journal.month);
        let (week_start, week_end) = journal::goal_week(&today);
        let first = grid
            .iter()
            .flatten()
            .next()
            .cloned()
            .unwrap_or(today.clone());
        let last = grid
            .iter()
            .flatten()
            .last()
            .cloned()
            .unwrap_or(today.clone());
        let from = first.clone().min(week_start).min(self.journal.day.clone());
        let to = last.max(week_end).max(today).max(self.journal.day.clone());
        let epoch = |day: &str, extra: i64| {
            journal::date(day)
                .and_then(|d| d.and_hms_opt(0, 0, 0))
                .map(|t| t.and_utc().timestamp() + extra)
                .unwrap_or(0)
        };
        let notes = s.all_notes();
        let statuses = s.read_only_notes();
        let readings = s.readings_between(&from, &to);
        let verses = s.verse_notes_between(epoch(&from, -86_400), epoch(&to, 2 * 86_400));
        if let (Some(notes), Some(readings), Some(verses)) = (
            self.report(notes),
            self.report(readings),
            self.report(verses),
        ) {
            let in_window: Vec<Note> = notes
                .iter()
                .filter(|n| n.journal_date >= from && n.journal_date <= to)
                .cloned()
                .collect();
            self.journal.entries = journal::entries(in_window, readings, verses);
            self.journal.notes = notes;
        }
        if let Some(statuses) = self.report(statuses) {
            self.journal.statuses = statuses;
        }
        let mut recent: Vec<NoteSource> = vec![];
        for source in self.journal.entries.iter().filter_map(|e| match e {
            Entry::Note(n) => n.source.clone(),
            Entry::Reading(r) => Some(r.source.clone()),
            Entry::Verse(_) => None,
        }) {
            if recent.len() < MAX_LOG_CHOICES && !recent.contains(&source) {
                recent.push(source);
            }
        }
        self.journal.recent_sources = recent;
    }

    pub(crate) fn save_journal_note(&mut self) -> bool {
        let Some(open) = &mut self.journal.open else {
            return true;
        };
        if !open.dirty {
            return true;
        }
        let markdown = open.body.text();
        open.note.set_markdown(&markdown);
        let empty = markdown.trim().is_empty() && open.note.reading_at.is_none();
        let note = open.note.clone();
        let Some(store) = &mut self.store else {
            return true;
        };
        let result = if empty {
            store.delete_note(&note.id).map(|()| None)
        } else {
            store.save_note(&note).map(Some)
        };
        let Some(saved) = self.report(result) else {
            return false;
        };
        if let Some(open) = &mut self.journal.open {
            open.dirty = false;
            open.saved_at = Some(store::now());
            if let Some(saved) = saved {
                open.note.id = saved.id;
                open.note.rev = saved.rev;
                if saved.read_only {
                    open.note.reading_at = None;
                    open.status = "draft".into();
                    self.journal.notice = Some(READ_ONLY_COPY_NOTICE.into());
                } else if saved.forked {
                    self.journal.notice = Some(
                        "This note changed on another device while you wrote. Your version was saved as a separate note, so both are kept.".into(),
                    );
                }
            }
        }
        self.reload_journal();
        self.sync_soon();
        true
    }

    fn set_note_open(&mut self, open: Option<OpenNote>) {
        self.now = Instant::now();
        if open.is_some() != self.journal.open.is_some() {
            self.journal.snap_list = true;
        }
        let target = if open.is_some() { 1.0 } else { 0.0 };
        self.journal.open = open;
        self.journal
            .motion
            .set(target, self.now, self.motion.animate);
    }

    pub(crate) fn open_note(&mut self, note: Note, prompt: Option<String>) {
        let body = md_editor::Content::with_text(&note.markdown());
        let status = self
            .store
            .as_ref()
            .and_then(|s| s.note_status(&note.id).ok())
            .unwrap_or_else(|| "draft".into());
        self.journal.month = journal::month_of(&note.journal_date);
        self.journal.day = note.journal_date.clone();
        self.journal.phone_day = true;
        self.set_note_open(Some(OpenNote {
            note,
            body,
            dirty: false,
            confirm_delete: false,
            prompt,
            undo: vec![],
            redo: vec![],
            last_edit: None,
            status,
            saved_at: None,
        }));
        self.journal.reading = None;
    }

    pub(crate) fn follow_read_only_copies(&mut self, copies: &[(String, String, i64)]) {
        let Some(open) = &mut self.journal.open else {
            return;
        };
        if let Some((_, copy, rev)) = copies.iter().find(|(id, ..)| *id == open.note.id) {
            open.note.id = copy.clone();
            open.note.rev = *rev;
            open.note.reading_at = None;
            open.status = "draft".into();
            self.journal.notice = Some(READ_ONLY_COPY_NOTICE.into());
        }
    }

    pub(crate) fn refresh_open_note(&mut self) {
        let Some(open) = &self.journal.open else {
            return;
        };
        let id = open.note.id.clone();
        let status = self.store.as_ref().map(|s| s.note_status(&id));
        let Some(status) = status.and_then(|r| self.report(r)) else {
            return;
        };
        let open = self.journal.open.as_mut().expect("checked above");
        if !store::status_is_read_only(&status) {
            if open.read_only() {
                open.status = status;
            }
            self.reload_open_note();
            return;
        }
        if open.dirty {
            self.save_journal_note();
            return;
        }
        open.status = status;
        open.confirm_delete &= open.can_delete();
        self.reload_open_note();
    }

    fn reload_open_note(&mut self) {
        let Some(open) = &self.journal.open else {
            return;
        };
        if open.dirty {
            return;
        }
        let stored = self.store.as_ref().map(|s| s.note(&open.note.id));
        if let Some(Some(note)) = stored.and_then(|r| self.report(r))
            && let Some(open) = &mut self.journal.open
        {
            if note.markdown() != open.body.text() {
                open.body = md_editor::Content::with_text(&note.markdown());
                open.undo.clear();
                open.redo.clear();
            }
            open.note = note;
        }
    }

    pub(crate) fn start_note(
        &mut self,
        day: &str,
        source: Option<NoteSource>,
        body: &str,
        prompt: Option<String>,
    ) {
        let mut note = Note::new(day, source);
        note.body = body.to_string();
        let quoted = !body.is_empty();
        self.open_note(note, prompt);
        if let Some(open) = &mut self.journal.open {
            open.dirty = quoted;
        }
    }

    fn show_composer(&mut self, prompt: Option<String>) {
        let day = self.journal.day.clone();
        match &mut self.journal.composer {
            Some(c) if !c.pristine() => {
                c.shown = true;
                if c.draft.prompt != prompt {
                    c.draft.prompt = prompt;
                    self.journal.entry_unkept = true;
                }
            }
            _ => {
                self.journal.composer = Some(Composer {
                    draft: blank_entry(&day, prompt),
                    shown: true,
                    day: field_date(&day),
                    edited: false,
                    problem: None,
                    focused: false,
                });
            }
        }
        if self
            .journal
            .reading
            .as_ref()
            .is_some_and(|r| r.target == ReadingTarget::Composer)
        {
            self.journal.reading = None;
        }
    }

    fn follow_day_with_composer(&mut self) {
        let day = self.journal.day.clone();
        if let Some(c) = &mut self.journal.composer
            && c.pristine()
        {
            c.draft.note.journal_date = day.clone();
            c.day = field_date(&day);
        }
    }

    fn save_entry(&mut self) -> Task<Message> {
        let Some(c) = &mut self.journal.composer else {
            return Task::none();
        };
        let text = c.draft.body.text();
        if c.draft.note.reading_at.is_none() && text.trim().is_empty() {
            c.problem = Some("Write a note or log your reading first.".into());
            return Task::none();
        }
        let Some(day) = parse_field_date(&c.day) else {
            c.problem = Some("Choose a day for this entry.".into());
            return Task::none();
        };
        let mut note = c.draft.note.clone();
        note.journal_date = day;
        note.set_markdown(&text);
        let now = store::now();
        note.created = now;
        note.updated = now;
        if note.reading_at.is_some() {
            note.reading_at = Some(now);
        }
        if !self.save_journal_note() {
            return Task::none();
        }
        let Some(store) = &mut self.store else {
            return Task::none();
        };
        let result = store.save_entry(&note);
        let Some(saved) = self.report(result) else {
            if let Some(c) = &mut self.journal.composer {
                c.problem =
                    Some("Your entry wasn't saved. Your text is still here; try again.".into());
            }
            return Task::none();
        };
        self.journal.composer = None;
        self.journal.entry_unkept = false;
        self.journal.reading = None;
        self.reload_journal();
        self.sync_soon();
        let stored = self.store.as_ref().map(|s| s.note(&saved.id));
        if let Some(Some(stored)) = stored.and_then(|r| self.report(r)) {
            self.open_note(stored, None);
        }
        Task::none()
    }

    pub(crate) fn keep_entry_draft(&mut self) -> bool {
        if self.journal.composer.is_none() && !self.restore_entry_draft() {
            return false;
        }
        let Some(c) = &self.journal.composer else {
            return true;
        };
        let content = c.has_content();
        let mut note = c.draft.note.clone();
        note.set_markdown(&c.draft.body.text());
        if let Some(day) = parse_field_date(&c.day) {
            note.journal_date = day;
        }
        let Some(store) = &mut self.store else {
            return true;
        };
        let result = if content {
            store.save_entry(&note).map(|_| ())
        } else {
            store.save_entry_draft(None)
        };
        if self.report(result).is_none() {
            return false;
        }
        if content {
            self.journal.composer = None;
            self.journal.date = None;
            self.sync_soon();
        }
        self.journal.entry_unkept = false;
        true
    }

    pub(crate) fn keep_entry_copy(&mut self) -> bool {
        if !self.journal.entry_unkept {
            return true;
        }
        let kept = self
            .journal
            .composer
            .as_ref()
            .filter(|c| c.has_content())
            .map(Composer::recovery);
        let Some(store) = &mut self.store else {
            return true;
        };
        let result = store.save_entry_draft(kept.as_ref());
        if self.report(result).is_none() {
            return false;
        }
        self.journal.entry_unkept = false;
        true
    }

    pub(crate) fn restore_entry_draft(&mut self) -> bool {
        let Some(store) = &mut self.store else {
            return true;
        };
        let result = store.entry_draft();
        let Some(kept) = self.report(result) else {
            return false;
        };
        if let Some(kept) = kept
            && self
                .journal
                .composer
                .as_ref()
                .is_none_or(Composer::pristine)
        {
            self.journal.composer = Some(Composer::recovered(kept));
            self.journal.entry_unkept = false;
        }
        true
    }

    pub(super) fn reading_choices(&self, own: Option<&NoteSource>) -> Vec<NoteSource> {
        let mut out: Vec<NoteSource> = vec![];
        let day = journal::day_entries(&self.journal.entries, &self.journal.day);
        let candidates = own
            .into_iter()
            .cloned()
            .chain(
                self.journal
                    .open
                    .as_ref()
                    .and_then(|o| o.note.source.clone()),
            )
            .chain(day.iter().filter_map(|e| match e {
                Entry::Note(n) => n.source.clone(),
                Entry::Reading(r) => Some(r.source.clone()),
                Entry::Verse(_) => None,
            }))
            .chain(self.journal.recent_sources.iter().cloned());
        for source in candidates {
            if !out.iter().any(|o| chapter_key(o) == chapter_key(&source)) {
                out.push(source);
            }
            if out.len() > MAX_LOG_CHOICES {
                break;
            }
        }
        out
    }

    fn open_reading_editor(&mut self, target: ReadingTarget) {
        if self
            .journal
            .reading
            .as_ref()
            .is_some_and(|r| r.target == target)
        {
            self.journal.reading = None;
            return;
        }
        let (note, day) = match target {
            ReadingTarget::Note => match &self.journal.open {
                Some(o) if !o.read_only() => (o.note.clone(), o.note.journal_date.clone()),
                _ => return,
            },
            ReadingTarget::Composer => match &self.journal.composer {
                Some(c) => (
                    c.draft.note.clone(),
                    parse_field_date(&c.day).unwrap_or_else(|| c.draft.note.journal_date.clone()),
                ),
                None => return,
            },
        };
        let logged = note.reading_at.is_some();
        let own = if logged { note.source.as_ref() } else { None };
        let choices = self.reading_choices(own.or(note.source.as_ref()));
        let Some(first) = choices.first() else {
            return;
        };
        let start = first.verse_start.unwrap_or(1);
        self.journal.reading = Some(ReadingEdit {
            target,
            part: first.verse_start.is_some(),
            start: start.to_string(),
            end: first.verse_end.unwrap_or(start).to_string(),
            choices,
            chosen: 0,
            date: field_date(&day),
            error: None,
            editing: logged,
        });
    }

    fn save_reading(&mut self, remove: bool) -> Task<Message> {
        let Some(edit) = &self.journal.reading else {
            return Task::none();
        };
        let whole = chapter_source(&edit.choices[edit.chosen]);
        let (part, start, end, date) = (
            edit.part,
            edit.start.clone(),
            edit.end.clone(),
            edit.date.clone(),
        );
        let count = whole
            .location()
            .and_then(|(l, _)| self.store.as_ref().and_then(|s| s.chapter(&l).ok()))
            .map(|v| v.len() as u32)
            .filter(|n| *n > 0);
        let Some(edit) = &mut self.journal.reading else {
            return Task::none();
        };
        let mut next = whole.clone();
        if !remove && part && whole.kind == store::SourceKind::Scripture {
            let first = start.trim().parse::<u32>().ok();
            let last = end.trim().parse::<u32>().ok();
            match (first, last) {
                (Some(first), Some(last))
                    if first >= 1 && last >= first && count.is_none_or(|n| last <= n) =>
                {
                    let label = format!(
                        "{}:{first}{}",
                        whole.label,
                        if last == first {
                            String::new()
                        } else {
                            format!("-{last}")
                        }
                    );
                    next.label = label.chars().take(200).collect();
                    next.href = format!("{}#v-{first}", whole.href);
                    next.verse_start = Some(first);
                    next.verse_end = Some(last);
                }
                _ => {
                    edit.error = Some(match count {
                        Some(n) => format!("Choose verses between 1 and {n}, in order."),
                        None => "Choose a valid verse range, in order.".into(),
                    });
                    return Task::none();
                }
            }
        }
        let day = parse_field_date(&date);
        if !remove && day.is_none() {
            edit.error = Some("Choose the day you read it.".into());
            return Task::none();
        }
        let target = edit.target;
        if remove
            && target == ReadingTarget::Note
            && self
                .journal
                .open
                .as_ref()
                .is_some_and(|o| o.body.text().trim().is_empty())
        {
            return Task::none();
        }
        self.journal.reading = None;
        match target {
            ReadingTarget::Composer => {
                if let Some(c) = &mut self.journal.composer {
                    self.journal.entry_unkept = true;
                    c.edited = true;
                    c.problem = None;
                    if remove {
                        c.draft.note.reading_at = None;
                    } else {
                        c.draft.note.source = Some(next);
                        c.draft.note.reading_at = Some(store::now());
                        if let Some(day) = day {
                            c.day = field_date(&day);
                        }
                    }
                }
            }
            ReadingTarget::Note => {
                let Some(open) = &mut self.journal.open else {
                    return Task::none();
                };
                if open.read_only() {
                    return Task::none();
                }
                if remove {
                    open.note.reading_at = None;
                } else {
                    open.note.source = Some(next);
                    open.note.reading_at = Some(open.note.reading_at.unwrap_or_else(store::now));
                    if let Some(day) = day {
                        open.note.journal_date = day;
                    }
                }
                open.dirty = true;
                if self.save_journal_note()
                    && let Some(open) = &self.journal.open
                {
                    let day = open.note.journal_date.clone();
                    self.journal.month = journal::month_of(&day);
                    self.journal.day = day;
                    self.reload_journal();
                }
            }
        }
        Task::none()
    }

    pub(crate) fn update_journal(&mut self, message: JournalMsg) -> Task<Message> {
        let task = self.journal_message(message);
        let field_shown = match self.journal.date.map(|d| d.field) {
            Some(DateField::Day) => self.journal.composer.as_ref().is_some_and(|c| c.shown),
            Some(DateField::ReadOn) => self.journal.reading.is_some(),
            None => true,
        };
        if !field_shown {
            self.journal.date = None;
        }
        task
    }

    pub(super) fn date_field_value(&self, field: DateField) -> Option<String> {
        match field {
            DateField::Day => self.journal.composer.as_ref().map(|c| c.day.clone()),
            DateField::ReadOn => self.journal.reading.as_ref().map(|r| r.date.clone()),
        }
    }

    fn set_date_field(&mut self, field: DateField, value: String) {
        match field {
            DateField::Day => {
                if let Some(c) = &mut self.journal.composer {
                    c.day = value;
                    c.edited = true;
                    c.problem = None;
                    self.journal.entry_unkept = true;
                }
            }
            DateField::ReadOn => {
                if let Some(edit) = &mut self.journal.reading {
                    edit.date = value;
                    edit.error = None;
                }
            }
        }
        let typed = self
            .date_field_value(field)
            .and_then(|v| date_picker::parse_typed_date(&v))
            .and_then(|k| chrono::NaiveDate::parse_from_str(&k, "%Y-%m-%d").ok());
        if let Some(d) = &mut self.journal.date
            && d.field == field
            && let Some(day) = typed
        {
            d.calendar = Calendar::on(day);
        }
    }

    fn journal_message(&mut self, message: JournalMsg) -> Task<Message> {
        match message {
            JournalMsg::Month(by) => {
                self.journal.month = journal::shift_month(&self.journal.month, by);
                self.reload_journal();
            }
            JournalMsg::Today => {
                if !self.save_journal_note() {
                    return Task::none();
                }
                let today = store::today();
                self.journal.month = journal::month_of(&today);
                self.journal.day = today;
                self.journal.phone_day = true;
                self.follow_day_with_composer();
                self.reload_journal();
            }
            JournalMsg::ShowCalendar => self.journal.phone_day = false,
            JournalMsg::Day(day) => {
                if !self.save_journal_note() {
                    return Task::none();
                }
                self.journal.phone_day = true;
                self.journal.day = day;
                self.follow_day_with_composer();
                self.set_note_open(None);
            }
            JournalMsg::New(prompt) => {
                let prompted = prompt.is_some();
                self.show_composer(prompt);
                self.journal.phone_day = true;
                let focus = crate::presented(iced::widget::operation::focus("journal-composer"));
                if self.journal.open.is_some() {
                    return focus;
                }
                let height = (self.window_height - CONTENT_TOP - 32.0).max(320.0);
                let bottom =
                    21.0 + 28.0 + 12.0 + 280.0 + 12.0 + if prompted { 458.0 } else { 425.0 };
                let offset = (bottom + 21.0 - height).max(0.0);
                return Task::batch([
                    focus,
                    iced::widget::operation::scroll_to(
                        iced::widget::Id::new(CHOOSER),
                        iced::widget::scrollable::AbsoluteOffset { x: 0.0, y: offset },
                    ),
                ]);
            }
            JournalMsg::NextPrompt => {
                self.journal.prompt = (self.journal.prompt + 1) % REFLECTION_PROMPTS.len();
            }
            JournalMsg::Open(id) => {
                if !self.save_journal_note() {
                    return Task::none();
                }
                let note = self.store.as_ref().map(|s| s.note(&id));
                if let Some(Some(note)) = note.and_then(|r| self.report(r)) {
                    self.open_note(note, None);
                }
            }
            JournalMsg::Close => {
                if self.save_journal_note() {
                    self.journal.reading = None;
                    self.set_note_open(None);
                }
            }
            JournalMsg::Body(action) => {
                if let Some(open) = &mut self.journal.open {
                    if open.read_only() && action.is_edit() {
                        return Task::none();
                    }
                    edit_entry(open, action);
                }
            }
            JournalMsg::Undo | JournalMsg::Redo => {
                if let Some(open) = &mut self.journal.open
                    && !open.read_only()
                {
                    step_history(open, matches!(message, JournalMsg::Undo));
                }
            }
            JournalMsg::ComposerBody(action) => {
                if let Some(c) = &mut self.journal.composer {
                    if action.is_edit() {
                        c.problem = None;
                        self.journal.entry_unkept = true;
                    }
                    edit_entry(&mut c.draft, action);
                }
            }
            JournalMsg::ComposerUndo | JournalMsg::ComposerRedo => {
                if let Some(c) = &mut self.journal.composer {
                    step_history(&mut c.draft, matches!(message, JournalMsg::ComposerUndo));
                    self.journal.entry_unkept = true;
                }
            }
            JournalMsg::ComposerDay(day) => {
                self.set_date_field(DateField::Day, day.chars().take(10).collect());
            }
            JournalMsg::ComposerFocus(focused) => {
                if let Some(c) = &mut self.journal.composer {
                    c.focused = focused;
                }
            }
            JournalMsg::SaveEntry => return self.save_entry(),
            JournalMsg::CloseComposer => {
                if let Some(c) = &mut self.journal.composer {
                    c.shown = false;
                }
                if self
                    .journal
                    .reading
                    .as_ref()
                    .is_some_and(|r| r.target == ReadingTarget::Composer)
                {
                    self.journal.reading = None;
                }
            }
            JournalMsg::Reading(target) => self.open_reading_editor(target),
            JournalMsg::ReadingChoose(index) => {
                if let Some(edit) = &mut self.journal.reading
                    && index < edit.choices.len()
                {
                    edit.chosen = index;
                    edit.part = false;
                    edit.error = None;
                }
            }
            JournalMsg::ReadingPart(part) => {
                if let Some(edit) = &mut self.journal.reading {
                    edit.part = part;
                    edit.error = None;
                }
            }
            JournalMsg::ReadingStart(ref value) | JournalMsg::ReadingEnd(ref value) => {
                let start = matches!(message, JournalMsg::ReadingStart(_));
                if let Some(edit) = &mut self.journal.reading {
                    let value: String =
                        value.chars().filter(char::is_ascii_digit).take(3).collect();
                    if start {
                        edit.start = value;
                    } else {
                        edit.end = value;
                    }
                    edit.error = None;
                }
            }
            JournalMsg::ReadingDate(value) => {
                self.set_date_field(DateField::ReadOn, value.chars().take(10).collect());
            }
            JournalMsg::DateOpen(field) => {
                if self.journal.date.is_some_and(|d| d.field == field) {
                    self.journal.date = None;
                } else if let Some(value) = self.date_field_value(field) {
                    let day = date_picker::parse_typed_date(&value)
                        .and_then(|k| chrono::NaiveDate::parse_from_str(&k, "%Y-%m-%d").ok())
                        .unwrap_or_else(crate::plan_model::today);
                    self.journal.date = Some(DatePicker {
                        field,
                        calendar: Calendar::on(day),
                    });
                }
            }
            JournalMsg::DateClose => self.journal.date = None,
            JournalMsg::DateMonth(by) => {
                if let Some(d) = &mut self.journal.date {
                    d.calendar.shift_month(by);
                }
            }
            JournalMsg::DateStep(by) => {
                if let Some(d) = &mut self.journal.date {
                    d.calendar.step(by);
                }
            }
            JournalMsg::DateEnter => {
                if let Some(d) = self.journal.date {
                    let key = d.calendar.focus.format("%Y-%m-%d").to_string();
                    return self.journal_message(JournalMsg::DatePick(d.field, Some(key)));
                }
            }
            JournalMsg::DatePick(field, key) => {
                if key.is_some() || field == DateField::ReadOn {
                    let value = key
                        .map(|k| date_picker::date_display(&k))
                        .unwrap_or_default();
                    self.set_date_field(field, value);
                }
                self.journal.date = None;
            }
            JournalMsg::ReadingSave => return self.save_reading(false),
            JournalMsg::ReadingRemove => return self.save_reading(true),
            JournalMsg::ReadingCancel => self.journal.reading = None,
            JournalMsg::Delete => {
                if let Some(open) = &mut self.journal.open {
                    open.confirm_delete = open.can_delete();
                }
            }
            JournalMsg::ConfirmDelete(confirm) => {
                if let Some(open) = &mut self.journal.open {
                    open.confirm_delete = false;
                    if confirm && open.can_delete() {
                        let id = open.note.id.clone();
                        if let Some(s) = &mut self.store {
                            let r = s.delete_note(&id);
                            if self.report(r).is_some() {
                                self.journal.reading = None;
                                self.set_note_open(None);
                                self.reload_journal();
                                self.sync_soon();
                            }
                        }
                    }
                }
            }
            JournalMsg::EditGoals => {
                self.journal.goal_draft = Some(self.journal_goals());
                self.journal.goal_error = None;
                self.journal.goals_saved = false;
            }
            JournalMsg::GoalStep(study, by) => {
                if let Some(goals) = &mut self.journal.goal_draft {
                    if study {
                        goals.study_days = (goals.study_days as i32 + by).clamp(1, 7) as u32;
                    } else {
                        goals.reflections = (goals.reflections as i32 + by)
                            .clamp(1, store::MAX_WEEKLY_REFLECTIONS as i32)
                            as u32;
                    }
                }
            }
            JournalMsg::SaveGoals => {
                if let Some(goals) = self.journal.goal_draft {
                    if let Some(problem) = goals.problem() {
                        self.journal.goal_error = Some(problem);
                        return Task::none();
                    }
                    if self.account_signed_in() {
                        return self.save_account_goals(goals);
                    }
                    self.preferences.goals = goals;
                    self.persist();
                    self.journal.goal_draft = None;
                    self.journal.goals_saved = true;
                }
            }
            JournalMsg::CancelGoals => self.journal.goal_draft = None,
            JournalMsg::OpenSource(source) => {
                if !self.save_journal_note() {
                    return Task::none();
                }
                if let Some((location, verse)) = source.location() {
                    return self.navigate(location, verse);
                }
                if let Some(week) = source.href.strip_prefix("/come-follow-me/") {
                    return self.open_lesson(week);
                }
            }
            JournalMsg::DeleteReading(id) => {
                if let Some(s) = &mut self.store {
                    let r = s.delete_reading(&id);
                    if self.report(r).is_some() {
                        self.reload_journal();
                        self.sync_soon();
                    }
                }
            }
        }
        Task::none()
    }
}
