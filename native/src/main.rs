#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]
mod account;
mod account_ui;
mod anim;
mod bible_catalog;
mod cloud;
mod date_picker;
mod design;
mod faith;
mod feedback;
mod guide_marks;
mod guide_text;
mod header;
#[allow(dead_code)]
mod icons;
#[cfg(test)]
mod interaction_tests;
mod journal;
#[cfg(test)]
mod journal_tests;
mod journal_ui;
mod jst;
mod jst_text;
mod jump;
mod lesson_page;
mod lessons;
mod lessons_ui;
mod library_ui;
mod margin;
mod mark_layer;
mod marks;
mod md_editor;
mod md_live;
mod note_links;
#[cfg(test)]
mod parity_tests;
mod plan_model;
mod plans;
mod pointer;
mod popup;
mod presets;
mod reader_selection;
mod reader_tools;
mod reader_tools_ui;
mod release_notes;
mod reveal;
mod search;
mod select_text;
mod settings_ui;
mod store;
mod sync;
mod text_selection;
mod ticker;
#[cfg(test)]
mod ui_tests;
mod view;
mod view_marks;

use design::{Colors, SANS};
use iced::widget::{operation, scrollable, text_editor};
use iced::{Event, Size, Subscription, Task, Theme, keyboard, window};
use marks::{MarkColor, MarkKind, MarkPreset, MarksPatch, TextRange};
use std::collections::{BTreeSet, HashMap};
use std::{path::PathBuf, time::Instant};
use store::{
    Annotation, Book, Location, NoteSource, Preferences, SearchResults, Store, TextWidth, Verse,
};

fn main() -> iced::Result {
    if std::env::args().any(|a| a == "--version") {
        println!("Verse Together Native {}", env!("CARGO_PKG_VERSION"));
        return Ok(());
    }
    if std::env::args().any(|a| a == "--help") {
        println!(
            "Verse Together Native\n\n--data-dir PATH  Use a separate local study directory\n--no-account     Turn account sign-in and sync off for this run (QA and testing)\n--benchmark      Measure local data reads and searches without opening a window\n--version        Print version"
        );
        return Ok(());
    }
    if std::env::args().any(|a| a == "--benchmark") {
        benchmark();
        return Ok(());
    }
    iced::application(App::new, App::update, App::view)
        .title(|a: &App| {
            if a.content_hidden() {
                "Content hidden — Verse Together".to_string()
            } else {
                format!("{} — Verse Together", a.reference())
            }
        })
        .theme(App::theme)
        .subscription(App::subscription)
        .font(design::DM_SANS)
        .font(design::PAGELLA)
        .font(design::PAGELLA_ITALIC)
        .default_font(SANS)
        .window(window::Settings {
            platform_specific: platform_settings(),
            size: Size::new(1440., 960.),
            // As small as the website's phone layout is tested (607px), so the app can share a small screen.
            min_size: Some(Size::new(600., 640.)),
            exit_on_close_request: false,
            icon: app_icon(),
            ..Default::default()
        })
        .run()
}
fn app_icon() -> Option<window::Icon> {
    let image = image::load_from_memory(include_bytes!(
        "../../public/brand/icons/light/icon-192.png"
    ))
    .ok()?
    .to_rgba8();
    let (width, height) = image.dimensions();
    window::icon::from_rgba(image.into_raw(), width, height).ok()
}
fn platform_settings() -> window::settings::PlatformSpecific {
    let mut settings = window::settings::PlatformSpecific::default();
    #[cfg(target_os = "linux")]
    {
        settings.application_id = "app.versetogether.native".into();
    }
    settings
}
fn data_dir() -> PathBuf {
    let args = std::env::args().collect::<Vec<_>>();
    args.windows(2)
        .find(|pair| pair[0] == "--data-dir")
        .map(|pair| PathBuf::from(&pair[1]))
        .or_else(|| {
            directories::ProjectDirs::from("app", "VerseTogether", "VerseTogetherNative")
                .map(|p| p.data_dir().to_path_buf())
        })
        .unwrap_or_else(|| PathBuf::from("verse-together-data"))
}
#[derive(Debug, Clone, Copy, PartialEq)]
enum Screen {
    Reader,
    /// The website's `/browse` Library: its card grid, a volume's books, a book's chapters.
    Library,
    Journal,
    Guides,
    /// The website's `/account` Settings.
    Settings,
    /// The website's `/sign-in`.
    SignIn,
    /// The website's `/plans`.
    Plans,
}
/// A verse a mark is put on: where it is, the words (or the whole verse), its text and what it has now.
pub(crate) struct MarkTarget {
    pub location: Location,
    pub verse: u32,
    pub range: Option<TextRange>,
    pub text: String,
    pub annotation: Option<Annotation>,
}
impl MarkTarget {
    fn marks(&self) -> marks::VerseMarks {
        self.annotation
            .as_ref()
            .map(|a| a.marks.clone())
            .unwrap_or_default()
    }
}
/// Panels opened from the header. Only one is open at a time, as on the website.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Popover {
    Search,
    /// Books of a volume (the volume crumb), or a chosen book's chapters.
    Library,
    /// The current book's chapters (the chapter crumb).
    Chapters,
    ReaderSettings,
    /// The account menu under the avatar in the navigation (signed in).
    AppSettings,
    /// A lesson's contents.
    Contents,
    /// A lesson's log.
    LessonLog,
}
#[derive(Debug, Clone)]
enum Message {
    Event(Event),
    Frame(Instant),
    Navigate(Location, Option<u32>),
    Adjacent(i32),
    ToggleNav,
    TogglePopover(Popover),
    ClosePopover,
    LibraryVolume(String),
    LibraryBook(Option<String>),
    SelectVerse(u32),
    /// A press, drag or release in selectable text: its area, paragraph and byte offset.
    Pick(text_selection::Area, usize, usize, select_text::Phase),
    /// The pointer came up anywhere: a drag selection ends.
    EndDrag,
    /// Where the pointer is (its y in the window) while a selection is dragged.
    DragAt(f32),
    ClearSelection,
    ToggleLog,
    Copy,
    /// Toggle a quick mark on the selected verses (`false`) or the selected words (`true`).
    QuickMark(usize, bool),
    /// Set or remove one kind of mark on the selected verses or words.
    Mark(MarkKind, Option<MarkColor>, bool),
    ToggleStyles,
    StyleKind(MarkKind),
    CustomColor(String),
    /// Keep the chosen style as a quick mark.
    AddPreset(MarkPreset),
    PresetRemove(usize),
    PresetUp(usize),
    PresetName(usize, String),
    PresetDown(usize),
    /// A new style for a quick mark (`QuickMarkSettings.edit`); its name stays.
    PresetStyle(usize, MarkKind, MarkColor),
    /// The add row's style and name, and adding it.
    NewPresetStyle(MarkKind, MarkColor),
    NewPresetName(String),
    AddNewPreset,
    /// Open (or close) the custom color under a quick mark, or under the add row (`None`).
    PresetCustom(Option<usize>),
    PresetCustomInput(String),
    PresetCustomApply,
    ResetPresets,
    ClearWords,
    /// The reader scrolled to this offset (the selection menu follows its words).
    ReaderScrolled(f32),
    /// Open or close the selection menu's Annotate panel.
    Annotate(bool),
    /// The Annotate panel's "Any style and color": the style chosen, its Custom color entry, and applying it.
    AnnotateStyle(MarkKind, MarkColor),
    AnnotateCustom,
    AnnotateCustomInput(String),
    AnnotateCustomApply,
    AnnotateApply,
    /// The Annotate panel's note: the note editor on the first selected verse.
    NoteOnSelection,
    /// Focus scripture: the selected words' verses, read and shared as a passage.
    FocusSelection,
    /// Start a journal note quoting the selected words, linked to their verse.
    QuoteInJournal,
    CopySelectedWords,
    Bookmark,
    EditNote(text_editor::Action),
    SaveNote,
    Autosave,
    OpenSearch,
    SearchInput(String),
    SubmitSearch,
    SearchDone(u64, Result<SearchResults, String>),
    SearchScope(Option<String>),
    SetScreen(Screen),
    SetDark(bool),
    ToggleFocus,
    FontSize(f32),
    SetSerif(bool),
    SetTextWidth(TextWidth),
    SetSideBySide(bool),
    MarkRead,
    Lesson(lessons_ui::LessonMsg),
    JumpTo(Option<u32>),
    OpenLink(String),
    /// A link Ctrl- or ⌘-clicked in a journal note (one `safe_note_url` allows): a page of the website, or an
    /// http(s)/mailto address.
    NoteLink(String),
    DismissError,
    Retry,
    Journal(journal_ui::JournalMsg),
    Account(account::AccountMsg),
    Tools(reader_tools::ToolsMsg),
    Guide(guide_marks::GuideMsg),
    Plans(plans::PlansMsg),
    Library(library_ui::LibraryMsg),
    /// Start a journal note quoting the selected verses.
    VersesInJournal,
    /// Copy the website's share link for the selected verses (`/share/...`, its "Focus scripture" page).
    CopyShareLink,
    /// Open a Settings section (`/account#reading`).
    SettingsTab(settings_ui::SettingsTab),
    /// Settings → Reading's faith tradition.
    SetFaith(&'static str),
    /// Scripture appearance's Reset (`getDefaultAppearance`).
    ResetAppearance,
    Feedback(feedback::FeedbackMsg),
    Release(release_notes::ReleaseMsg),
    /// The reader's links to journal notes beside verses.
    NoteLinks(note_links::NoteLinkMsg),
    /// A programmatic scroll or focus finished. Iced applies widget operations without redrawing, so this
    /// (otherwise empty) message makes the window present the new position at once instead of at the next input.
    Presented,
}
/// Runs a scroll or focus operation, then redraws (see `Message::Presented`).
pub(crate) fn presented(task: Task<Message>) -> Task<Message> {
    task.chain(Task::done(Message::Presented))
}
struct App {
    store: Option<Store>,
    error: Option<String>,
    preferences: Preferences,
    books: Vec<Book>,
    verses: Vec<Verse>,
    /// Each verse's indent, which the inline verse number sits in, before its text.
    verse_prefix: Vec<String>,
    annotations: Vec<Annotation>,
    /// Words selected in the reader, verse by verse: each verse's index and the UTF-16 range of its text.
    word_selection: Vec<(usize, TextRange)>,
    /// A text selection being made or made, in the reader, a lesson's chapters or a guide.
    drag: Option<text_selection::Drag>,
    /// While a selection is dragged past the window's top or bottom edge: how far the page scrolls each frame.
    edge_scroll: f32,
    styles_open: bool,
    style_kind: MarkKind,
    custom_color: String,
    presets: presets::PresetEditorState,
    /// The pointer's window position (noted without messages), where the reader's selection was pressed, and
    /// where it was let go with the reader's scroll then, so the menu stays beside the words.
    pointer: pointer::Pointer,
    press_point: Option<iced::Point>,
    word_anchor: Option<(iced::Point, iced::Point, f32)>,
    reader_scroll: f32,
    /// The selection menu: its Annotate panel, the style chosen there (and a custom color being typed), and
    /// whether Copy text just copied.
    annotating: bool,
    annotate_style: Option<(MarkKind, MarkColor)>,
    annotate_custom: Option<String>,
    copied_words: bool,
    screen: Screen,
    selected: BTreeSet<u32>,
    anchor: Option<u32>,
    note: text_editor::Content,
    note_dirty: bool,
    autosave_failed: bool,
    copied: bool,
    copied_link: bool,
    log_open: bool,
    modifiers: keyboard::Modifiers,
    popover: Option<Popover>,
    library_volume: String,
    library_book: Option<String>,
    search: search::SearchState,
    journal: journal_ui::JournalState,
    focus: bool,
    window_width: f32,
    window_height: f32,
    read: bool,
    lessons: lessons_ui::LessonsState,
    account: account::AccountState,
    tools: reader_tools::ToolsState,
    plans: plans::PlansState,
    /// The Library page shown, the card under the pointer, and whether browsing was last left in the reader.
    library: library_ui::LibraryPage,
    library_hover: Option<String>,
    library_read: Vec<u32>,
    browse_in_reader: bool,
    /// The verse a navigation jumped to, and when: extras that load just after (other Bibles, JST) re-anchor it.
    jumped: Option<(u32, Instant)>,
    /// The clock the header's transitions are drawn at; advanced by window frames only while one runs.
    now: Instant,
    motion: header::Motion,
    label_widths: [f32; 3],
    /// The open Settings section, the feedback form, the release notes' images, and the chapter's note links.
    settings_tab: settings_ui::SettingsTab,
    settings_motion: settings_ui::TabMotion,
    feedback: feedback::FeedbackUi,
    release: release_notes::ReleaseState,
    note_links: note_links::NoteLinks,
}
impl App {
    fn new() -> (Self, Task<Message>) {
        let mut app = Self::from_directory(&data_dir());
        let restore = app.restore_account();
        let tools = app.load_chapter_tools();
        (app, Task::batch([restore, tools]))
    }
    fn from_directory(directory: &std::path::Path) -> Self {
        design::load_fonts();
        let result = Store::open(directory);
        let (store, error) = match result {
            Ok(s) => (Some(s), None),
            Err(e) => (None, Some(format!("Could not open local study data: {e}"))),
        };
        let mut preferences = Preferences::default();
        let mut books = Vec::new();
        let mut issue = error;
        if let Some(s) = &store {
            match s.preferences() {
                Ok(p) => preferences = p.migrate(),
                Err(e) => issue = Some(e),
            }
            match s.books() {
                Ok(b) => books = b,
                Err(e) => issue = Some(e),
            }
        }
        if !books.iter().any(|b| {
            b.volume == preferences.last.volume
                && b.id == preferences.last.book
                && preferences.last.chapter >= 1
                && preferences.last.chapter <= b.chapters
        }) {
            preferences.last = Location::default();
        }
        let library_volume = preferences.last.volume.clone();
        let lessons = lessons_ui::LessonsState {
            weeks: lessons::weeks(&books),
            ..Default::default()
        };
        let now = Instant::now();
        let label_widths = header::measure_labels();
        let mut app = Self {
            store,
            error: issue,
            preferences,
            books,
            verses: vec![],
            verse_prefix: vec![],
            annotations: vec![],
            word_selection: vec![],
            drag: None,
            edge_scroll: 0.0,
            styles_open: false,
            style_kind: MarkKind::Highlight,
            custom_color: String::new(),
            presets: presets::PresetEditorState::default(),
            pointer: pointer::Pointer::default(),
            press_point: None,
            word_anchor: None,
            reader_scroll: 0.0,
            annotating: false,
            annotate_style: None,
            annotate_custom: None,
            copied_words: false,
            screen: Screen::Reader,
            selected: BTreeSet::new(),
            anchor: None,
            note: text_editor::Content::new(),
            note_dirty: false,
            autosave_failed: false,
            copied: false,
            copied_link: false,
            log_open: false,
            modifiers: keyboard::Modifiers::default(),
            popover: None,
            library_volume,
            library_book: None,
            search: search::SearchState::default(),
            journal: journal_ui::JournalState::new(now),
            focus: false,
            window_width: 1440.,
            window_height: 960.,
            read: false,
            lessons,
            account: account::AccountState::new(directory),
            tools: reader_tools::ToolsState::new(),
            plans: plans::PlansState::default(),
            library: library_ui::LibraryPage::Home,
            library_hover: None,
            library_read: vec![],
            browse_in_reader: true,
            jumped: None,
            now,
            motion: header::Motion::new(0, label_widths, !anim::reduced_motion(), now),
            label_widths,
            settings_tab: settings_ui::SettingsTab::default(),
            settings_motion: settings_ui::TabMotion::new(settings_ui::SettingsTab::default(), now),
            feedback: Default::default(),
            release: Default::default(),
            note_links: Default::default(),
        };
        app.load_chapter();
        // This computer's own unsaved new entry, if the app last stopped before it was saved. An account's is shown
        // once its session is restored (`switch_owner`).
        app.restore_entry_draft();
        app
    }
    fn p(&self) -> Colors {
        Colors::new(self.preferences.dark)
    }
    /// `useFaithTradition().showLdsContent`: Latter-day Saint content shows for that tradition only.
    pub(crate) fn show_lds(&self) -> bool {
        self.preferences.faith_tradition == faith::LATTER_DAY_SAINT
    }
    fn reference(&self) -> String {
        let label = self
            .book()
            .map(|b| b.label.as_str())
            .unwrap_or("Scriptures");
        format!("{label} {}", self.preferences.last.chapter)
    }
    fn book(&self) -> Option<&Book> {
        self.books.iter().find(|b| {
            b.volume == self.preferences.last.volume && b.id == self.preferences.last.book
        })
    }
    fn theme(&self) -> Theme {
        let p = self.p();
        Theme::custom(
            "Verse Together",
            iced::theme::Palette {
                background: p.paper,
                text: p.ink,
                primary: p.accent,
                success: p.read,
                warning: p.gold,
                danger: p.accent,
            },
        )
    }
    fn subscription(&self) -> Subscription<Message> {
        let events = iced::event::listen_with(|event, status, _| {
            let relevant = match &event {
                Event::Window(
                    window::Event::CloseRequested
                    | window::Event::Resized(_)
                    | window::Event::Opened { .. },
                ) => true,
                Event::Keyboard(keyboard::Event::ModifiersChanged(_)) => true,
                Event::Keyboard(keyboard::Event::KeyPressed { key, modifiers, .. }) => {
                    match key.as_ref() {
                        keyboard::Key::Character("k" | "s" | "j") => modifiers.command(),
                        keyboard::Key::Character("c") => {
                            modifiers.command() && status == iced::event::Status::Ignored
                        }
                        keyboard::Key::Named(keyboard::key::Named::Escape) => true,
                        keyboard::Key::Named(
                            keyboard::key::Named::ArrowLeft | keyboard::key::Named::ArrowRight,
                        ) => modifiers.alt() || status == iced::event::Status::Ignored,
                        // Settings' tabs and the note picker; never while a field has the keyboard.
                        keyboard::Key::Named(
                            keyboard::key::Named::Home
                            | keyboard::key::Named::End
                            | keyboard::key::Named::ArrowUp
                            | keyboard::key::Named::ArrowDown,
                        ) => status == iced::event::Status::Ignored,
                        keyboard::Key::Named(keyboard::key::Named::Enter) => {
                            status == iced::event::Status::Ignored
                        }
                        _ => false,
                    }
                }
                _ => false,
            };
            relevant.then_some(Message::Event(event))
        });
        // Frames are requested only while a header transition runs; an idle window does no animation work.
        let account = self.account_subscription();
        let autosave = if self.has_unsaved_notes() {
            let delay = if self.autosave_failed { 10_000 } else { 750 };
            iced::time::every(std::time::Duration::from_millis(delay)).map(|_| Message::Autosave)
        } else {
            Subscription::none()
        };
        // While a selection is dragged, the button coming up anywhere (even outside the text) ends it.
        let dragging = self.drag.as_ref().is_some_and(|d| d.dragging);
        let drag = if dragging {
            iced::event::listen_with(|event, _, _| match event {
                Event::Mouse(iced::mouse::Event::ButtonReleased(iced::mouse::Button::Left)) => {
                    Some(Message::EndDrag)
                }
                Event::Mouse(iced::mouse::Event::CursorMoved { position }) => {
                    Some(Message::DragAt(position.y))
                }
                _ => None,
            })
        } else {
            Subscription::none()
        };
        // Past the window's edge, the page scrolls on each frame until the pointer comes back or the button is up.
        let edge = if dragging && self.edge_scroll != 0.0 {
            window::frames().map(Message::Frame)
        } else {
            Subscription::none()
        };
        let drag = Subscription::batch([drag, edge]);
        let events = Subscription::batch([events, drag]);
        if self.motion.is_animating(self.now)
            || self.journal.motion.is_animating(self.now)
            || self.settings_motion.is_animating(self.now)
        {
            Subscription::batch([
                events,
                account,
                autosave,
                window::frames().map(Message::Frame),
            ])
        } else {
            Subscription::batch([events, account, autosave])
        }
    }
    fn has_unsaved_notes(&self) -> bool {
        self.note_dirty
            || self.journal.open.as_ref().is_some_and(|note| note.dirty)
            || self.journal.entry_unkept
    }
    fn report<T>(&mut self, result: Result<T, String>) -> Option<T> {
        match result {
            Ok(x) => Some(x),
            Err(e) => {
                self.error = Some(e);
                None
            }
        }
    }
    fn persist(&mut self) {
        if let Some(s) = &self.store {
            let r = s.save_preferences(&self.preferences);
            self.report(r);
        }
    }
    fn reading_font(&self) -> iced::Font {
        if self.preferences.serif {
            design::serif()
        } else {
            SANS
        }
    }
    /// Builds each verse's selectable content. The leading indent is made of spaces as wide as the website's verse
    /// number slot (`min-width: 1.1rem` + `margin-right: 0.4rem`), so wrapped lines return to the left edge.
    fn build_verse_content(&mut self) {
        let mut prefixes: HashMap<usize, String> = HashMap::new();
        let font = self.reading_font();
        let size = self.preferences.font_size;
        self.verse_prefix = self
            .verses
            .iter()
            .map(|v| {
                let digits = v.number.to_string().len();
                prefixes
                    .entry(digits)
                    .or_insert_with(|| view::verse_indent(&v.number.to_string(), font, size))
                    .clone()
            })
            .collect();
        // Displayed offsets follow the indent, so a selection made before doesn't carry over.
        self.clear_text_selection(text_selection::Area::Reader);
    }
    fn load_chapter(&mut self) {
        if let Some(s) = &self.store {
            let verses = s.chapter(&self.preferences.last);
            let annotations = s.annotations(&self.preferences.last);
            let read = s.is_read(&self.preferences.last);
            if let Some(v) = self.report(verses) {
                self.verses = v;
                self.build_verse_content();
                self.apply_primary();
            }
            if let Some(a) = self.report(annotations) {
                self.annotations = a;
            }
            if let Some(r) = self.report(read) {
                self.read = r;
            }
        }
        self.refresh_note_links();
    }
    fn save_note(&mut self) -> bool {
        if !self.note_dirty {
            return true;
        }
        let Some(verse) = self.selected.first().copied() else {
            return true;
        };
        let mut a = self
            .annotations
            .iter()
            .find(|a| a.verse == verse)
            .cloned()
            .unwrap_or(Annotation {
                verse,
                ..Default::default()
            });
        a.note = self.note.text();
        if let Some(store) = &mut self.store {
            let result = store.save_annotation(&self.preferences.last, &a);
            if self.report(result).is_none() {
                return false;
            }
            self.note_dirty = false;
            self.load_annotations();
            self.sync_soon();
        }
        true
    }
    fn load_annotations(&mut self) {
        if let Some(s) = &self.store {
            let r = s.annotations(&self.preferences.last);
            if let Some(a) = self.report(r) {
                self.annotations = a;
            }
        }
    }
    fn load_note(&mut self) {
        let value = self
            .selected
            .first()
            .and_then(|v| self.annotations.iter().find(|a| a.verse == *v))
            .map(|a| a.note.as_str())
            .unwrap_or("");
        self.note = text_editor::Content::with_text(value);
        self.note_dirty = false;
        self.copied = false;
        self.copied_link = false;
    }
    fn navigate(&mut self, l: Location, verse: Option<u32>) -> Task<Message> {
        if !self.save_note() {
            return Task::none();
        }
        if !self.books.iter().any(|b| {
            b.volume == l.volume && b.id == l.book && l.chapter > 0 && l.chapter <= b.chapters
        }) {
            return Task::none();
        }
        self.preferences.last = l;
        self.jumped = verse.map(|v| (v, Instant::now()));
        self.library_volume = self.preferences.last.volume.clone();
        self.library_book = None;
        self.selected.clear();
        self.anchor = None;
        if let Some(v) = verse {
            self.selected.insert(v);
            self.anchor = Some(v);
        }
        self.popover = None;
        self.set_screen(Screen::Reader);
        self.load_chapter();
        self.load_note();
        self.persist();
        // Signed in, the chapter's marks are refreshed from the account.
        self.sync_soon();
        // The scroll operation uses rendered widget bounds, so verse jumps remain exact at every font size. It runs
        // on the next message, once the chapter (and the reader, when coming from another screen) is laid out.
        Task::batch([
            Task::done(Message::JumpTo(verse)),
            self.load_chapter_tools(),
        ])
    }
    /// The navigation link a screen belongs to, among those this faith tradition shows.
    pub(crate) fn nav_index(&self, screen: Screen) -> Option<usize> {
        header::screen_index(screen).filter(|i| *i < self.nav_count())
    }
    /// How many of the navigation's links show (`primaryNavItems` without Latter-day Saint pages when hidden).
    pub(crate) fn nav_count(&self) -> usize {
        if self.show_lds() { 3 } else { 2 }
    }
    /// Whether the page shown is Latter-day Saint content this faith tradition hides (`AppMain`'s notice).
    pub(crate) fn content_hidden(&self) -> bool {
        if self.show_lds() {
            return false;
        }
        match self.screen {
            Screen::Guides => true,
            Screen::Reader => faith::is_lds_volume(&self.preferences.last.volume),
            Screen::Library => match &self.library {
                library_ui::LibraryPage::Volume(v) | library_ui::LibraryPage::Book(v, _) => {
                    faith::is_lds_volume(v)
                }
                library_ui::LibraryPage::Home => false,
            },
            _ => false,
        }
    }
    fn set_screen(&mut self, screen: Screen) {
        if self.screen != screen {
            self.now = Instant::now();
            self.motion
                .set_active(self.nav_index(screen), self.label_widths, self.now);
        }
        self.screen = screen;
        match screen {
            Screen::Reader => {
                self.browse_in_reader = true;
                // Notes written in the journal meanwhile may link this chapter's verses now.
                self.refresh_note_links();
            }
            // As the website's `browse:last-location`: the Library's own landing page isn't remembered.
            Screen::Library if self.library != library_ui::LibraryPage::Home => {
                self.browse_in_reader = false
            }
            _ => {}
        }
    }
    fn update(&mut self, message: Message) -> Task<Message> {
        match message {
            Message::Retry => {
                let (app, task) = Self::new();
                *self = app;
                return task;
            }
            Message::Account(message) => return self.update_account(message),
            Message::Tools(message) => return self.update_tools(message),
            Message::Guide(message) => return self.update_guide(message),
            Message::Plans(message) => return self.update_plans(message),
            Message::Library(message) => return self.update_library(message),
            Message::DismissError => self.error = None,
            Message::Presented => {}
            Message::Frame(now) => {
                self.now = now;
                // A note opened or closed: the day's list starts at its top in its new place (the website resets the
                // moved chooser's scroll before it paints).
                if std::mem::take(&mut self.journal.snap_list) {
                    return operation::snap_to(
                        journal_ui::CHOOSER,
                        scrollable::RelativeOffset::START,
                    );
                }
                if self.edge_scroll != 0.0
                    && let Some(d) = self.drag.as_ref().filter(|d| d.dragging)
                {
                    let id = match d.area {
                        text_selection::Area::Reader => "reader",
                        text_selection::Area::Lesson | text_selection::Area::Guide => "guide",
                    };
                    return operation::scroll_by(
                        id,
                        scrollable::AbsoluteOffset {
                            x: 0.0,
                            y: self.edge_scroll,
                        },
                    );
                }
            }
            Message::DragAt(y) => {
                // Further past the edge scrolls faster, up to 40px a frame (as the guide's editor scrolls).
                let past = if y < 0.0 {
                    y
                } else if y > self.window_height {
                    y - self.window_height
                } else {
                    0.0
                };
                self.edge_scroll = if self.drag.as_ref().is_some_and(|d| d.dragging) {
                    past.clamp(-40.0, 40.0)
                } else {
                    0.0
                };
            }
            Message::Navigate(l, v) => return self.navigate(l, v),
            Message::Adjacent(d) => {
                if let Some(l) = store::adjacent(&self.books, &self.preferences.last, d) {
                    return self.navigate(l, None);
                }
            }
            Message::ToggleNav => {
                self.now = Instant::now();
                let collapsed = !self.motion.collapsed;
                self.motion.set_collapsed(collapsed, self.now);
                if collapsed && self.popover == Some(Popover::AppSettings) {
                    self.popover = None;
                }
            }
            Message::TogglePopover(popover) => {
                if self.popover == Some(popover) {
                    self.popover = None;
                } else {
                    self.popover = Some(popover);
                    match popover {
                        Popover::Library => {
                            self.library_volume = self.preferences.last.volume.clone();
                            self.library_book = None;
                        }
                        Popover::Chapters => {
                            self.library_volume = self.preferences.last.volume.clone();
                            self.library_book = Some(self.preferences.last.book.clone());
                        }
                        Popover::Search => return presented(operation::focus("search")),
                        _ => {}
                    }
                }
            }
            Message::ClosePopover => self.popover = None,
            Message::LibraryVolume(v) => {
                self.library_volume = v;
                self.library_book = None;
                self.popover = Some(Popover::Library);
            }
            Message::LibraryBook(book) => {
                if let Some(id) = &book
                    && let Some(b) = self
                        .books
                        .iter()
                        .find(|b| b.volume == self.library_volume && &b.id == id)
                    && b.chapters == 1
                {
                    let l = Location {
                        volume: b.volume.clone(),
                        book: b.id.clone(),
                        chapter: 1,
                    };
                    return self.navigate(l, None);
                }
                self.popover = Some(Popover::Library);
                self.library_book = book;
            }
            Message::SelectVerse(v) => return self.select_verse(v),
            Message::Pick(area, block, at, phase) => {
                if matches!(phase, select_text::Phase::Press { .. }) {
                    self.edge_scroll = 0.0;
                }
                return self.pick(area, block, at, phase);
            }
            Message::EndDrag => {
                self.edge_scroll = 0.0;
                return self.end_drag();
            }
            Message::ClearWords => self.clear_words(),
            Message::QuoteInJournal => return self.quote_in_journal(),
            Message::VersesInJournal => return self.verses_in_journal(),
            Message::Journal(message) => return self.update_journal(message),
            Message::CopySelectedWords => {
                if !self.word_selection.is_empty() {
                    self.copied_words = true;
                    return iced::clipboard::write(self.reader_selected_text());
                }
            }
            Message::ReaderScrolled(y) => self.reader_scroll = y,
            Message::Annotate(open) => self.toggle_annotate(open),
            Message::AnnotateStyle(kind, color) => self.set_annotate_style(kind, color),
            Message::AnnotateCustom => self.toggle_annotate_custom(),
            Message::AnnotateCustomInput(value) => self.update_annotate_custom_input(value),
            Message::AnnotateCustomApply => self.apply_annotate_custom(),
            Message::AnnotateApply => self.apply_annotate(),
            Message::NoteOnSelection => return self.note_on_selection(),
            Message::FocusSelection => return self.focus_selection(),
            Message::QuickMark(i, words) => self.apply_quick_mark(i, words),
            Message::Mark(kind, color, words) => {
                self.apply_marks(MarksPatch::set(kind, color), words);
            }
            Message::ToggleStyles => self.styles_open = !self.styles_open,
            Message::StyleKind(kind) => self.style_kind = kind,
            Message::CustomColor(value) => {
                self.custom_color = value.chars().filter(|c| *c != ' ').take(7).collect();
            }
            Message::AddPreset(preset) => self.add_preset(preset),
            Message::PresetRemove(i) => self.remove_preset(i),
            Message::PresetUp(i) => self.move_preset_up(i),
            Message::PresetName(i, name) => self.set_preset_name(i, name),
            Message::PresetDown(i) => self.move_preset_down(i),
            Message::PresetStyle(i, kind, color) => self.set_preset_style(i, kind, color),
            Message::NewPresetStyle(kind, color) => self.set_new_preset_style(kind, color),
            Message::NewPresetName(name) => self.set_new_preset_name(name),
            Message::AddNewPreset => self.add_new_preset(),
            Message::PresetCustom(slot) => self.toggle_preset_custom(slot),
            Message::PresetCustomInput(value) => self.update_preset_custom_input(value),
            Message::PresetCustomApply => return self.apply_preset_custom(),
            Message::ResetPresets => self.reset_presets(),
            Message::ClearSelection => {
                self.clear_selection();
            }
            Message::ToggleLog => {
                if self.log_open || !self.selected.is_empty() {
                    if self.clear_selection() {
                        self.log_open = false;
                    }
                } else {
                    self.log_open = true;
                }
            }
            Message::Copy => {
                if !self.selected.is_empty() {
                    self.copied = true;
                    return iced::clipboard::write(self.selected_passage());
                }
            }
            Message::Bookmark => self.toggle_bookmark(),
            Message::CopyShareLink => {
                if !self.selected.is_empty() {
                    self.copied_link = true;
                    return iced::clipboard::write(self.share_link());
                }
            }
            Message::Autosave => {
                // Persist drafts while the editor remains open. Failures keep the draft and its visible error;
                // retry slowly until saving works again. Idle windows have no autosave timer.
                let verse_saved = self.save_note();
                let journal_saved = self.save_journal_note();
                // The new entry isn't saved as a note; the profile keeps a copy of it until Save entry.
                let entry_kept = self.keep_entry_copy();
                self.autosave_failed = !verse_saved || !journal_saved || !entry_kept;
            }
            Message::EditNote(action) => {
                self.note_dirty |= action.is_edit();
                self.note.perform(action);
            }
            Message::SaveNote => {
                self.save_note();
            }
            Message::OpenSearch => {
                self.popover = Some(Popover::Search);
                return presented(operation::focus("search"));
            }
            Message::SearchInput(query) => return self.search_input(query),
            Message::SubmitSearch => return self.submit_search(),
            Message::SearchDone(generation, result) => return self.search_done(generation, result),
            Message::SearchScope(scope) => return self.search_scope(scope),
            Message::SetScreen(screen) => {
                if !self.save_note() || !self.save_journal_note() {
                    return Task::none();
                }
                let entering = self.screen != screen;
                self.set_screen(screen);
                self.focus = false;
                if self.popover != Some(Popover::AppSettings) {
                    self.popover = None;
                }
                if screen == Screen::Journal {
                    self.reload_journal();
                }
                if screen == Screen::Settings {
                    self.popover = None;
                    // `/account` without a section opens Account.
                    if entering {
                        // A page that opens shows its tab without a transition, as the website's does.
                        self.settings_tab = settings_ui::SettingsTab::Account;
                        self.settings_motion
                            .set(self.settings_tab, Instant::now(), false);
                    }
                    return self.update_account(account::AccountMsg::LoadDetails);
                }
                if screen == Screen::SignIn {
                    self.popover = None;
                }
                if screen == Screen::Plans {
                    self.popover = None;
                    return self.update_plans(plans::PlansMsg::Home);
                }
            }
            Message::SettingsTab(tab) => {
                let mut tasks = vec![];
                let entering = self.screen != Screen::Settings;
                if entering {
                    tasks.push(self.update(Message::SetScreen(Screen::Settings)));
                    if self.screen != Screen::Settings {
                        return Task::batch(tasks);
                    }
                }
                self.settings_tab = tab;
                // Switching sections animates the tabs (unless motion is reduced); arriving shows the tab at once.
                self.now = Instant::now();
                self.settings_motion
                    .set(tab, self.now, self.motion.animate && !entering);
                // A new section starts at its heading even when the previous one was long.
                tasks.push(presented(operation::scroll_to(
                    "account",
                    scrollable::AbsoluteOffset { x: 0.0, y: 0.0 },
                )));
                if tab == settings_ui::SettingsTab::ReleaseNotes {
                    tasks.push(self.load_release_thumbs());
                }
                return Task::batch(tasks);
            }
            Message::SetFaith(id) => {
                let id = faith::normalize_faith_tradition(id);
                if self.preferences.faith_tradition == id || !self.save_note() {
                    return Task::none();
                }
                self.preferences.faith_tradition = id.into();
                self.persist();
                // Only what shows changes; nothing hidden is removed from the study data.
                if !self.show_lds() {
                    self.selected.clear();
                    self.anchor = None;
                    self.clear_words();
                    self.clear_lds_search_scope();
                    if faith::is_lds_volume(&self.library_volume) {
                        self.library_volume = "oldtestament".into();
                        self.library_book = None;
                    }
                }
                self.now = Instant::now();
                self.motion
                    .set_active(self.nav_index(self.screen), self.label_widths, self.now);
                let search = if self.search.query.trim().is_empty() {
                    Task::none()
                } else {
                    self.begin_search()
                };
                return Task::batch([self.reload_reader_text(), search]);
            }
            Message::ResetAppearance => {
                self.preferences.font_size = store::DEFAULT_FONT_SIZE;
                self.preferences.serif = true;
                self.preferences.text_width = TextWidth::Comfortable;
                self.preferences.side_by_side = false;
                self.build_verse_content();
                self.persist();
            }
            Message::Feedback(m) => return self.update_feedback(m),
            Message::Release(m) => return self.update_release(m),
            Message::NoteLinks(m) => return self.update_note_links(m),
            Message::SetDark(dark) => {
                self.preferences.dark = dark;
                self.persist();
            }
            Message::ToggleFocus => {
                self.focus = !self.focus;
                self.popover = None;
            }
            Message::FontSize(size) => {
                let size = size.clamp(store::MIN_FONT_SIZE, store::MAX_FONT_SIZE);
                if size != self.preferences.font_size {
                    self.preferences.font_size = size;
                    self.build_verse_content();
                    self.persist();
                }
            }
            Message::SetSerif(serif) => {
                if serif != self.preferences.serif {
                    self.preferences.serif = serif;
                    self.build_verse_content();
                    self.persist();
                }
            }
            Message::SetTextWidth(width) => {
                self.preferences.text_width = width;
                self.persist();
            }
            Message::SetSideBySide(side_by_side) => {
                self.preferences.side_by_side = side_by_side;
                self.persist();
            }
            Message::MarkRead => {
                let source = self.chapter_source(None);
                if let Some(s) = &mut self.store {
                    let r = s.set_read(&self.preferences.last, &source, !self.read);
                    if self.report(r).is_some() {
                        self.read = !self.read;
                        // The chapter's mark is a reading in the log: the verses show it at once.
                        self.refresh_note_links();
                        self.sync_soon();
                    }
                }
            }
            Message::Lesson(message) => return self.update_lessons(message),
            Message::JumpTo(Some(v)) => return presented(jump::to_verse(v)),
            Message::JumpTo(None) => {
                return presented(operation::snap_to(
                    "reader",
                    scrollable::RelativeOffset::START,
                ));
            }
            Message::NoteLink(href) => {
                let Some(href) = md_live::safe_note_url(&href) else {
                    return Task::none();
                };
                if href.starts_with('/') {
                    // A page of the website: scripture and shared passages open here, other pages in the browser.
                    return self.update(Message::OpenLink(format!("{}{href}", self.tools.site)));
                }
                if href.to_ascii_lowercase().starts_with("mailto:")
                    && let Err(e) = webbrowser::open(&href)
                {
                    self.error = Some(e.to_string());
                    return Task::none();
                }
                return self.update(Message::OpenLink(href));
            }
            Message::OpenLink(url) => {
                if let Some((l, v)) = self.scripture_link(&url) {
                    return self.navigate(l, v);
                }
                // The website's own links open here: a shared passage with its verses selected, or a chapter.
                if let Some(path) = reader_tools::site_path(&url, &self.tools.site) {
                    if let Some((l, verses)) = reader_tools::share_href(path) {
                        let task = self.navigate(l.clone(), verses.first().copied());
                        if self.preferences.last == l {
                            // The chapter's own length (the default Bible's text may still be on its way).
                            let count = self
                                .store
                                .as_ref()
                                .and_then(|s| s.chapter(&l).ok())
                                .map_or(self.verses.len(), |v| v.len().max(self.verses.len()))
                                as u32;
                            self.selected = verses.into_iter().filter(|v| *v <= count).collect();
                            self.anchor = self.selected.first().copied();
                            self.load_note();
                        }
                        return task;
                    }
                    if let Some((l, v)) = reader_tools::app_scripture_href(path) {
                        return self.navigate(l, v);
                    }
                }
                if (url.starts_with("https://") || url.starts_with("http://"))
                    && let Err(e) = webbrowser::open(&url)
                {
                    self.error = Some(e.to_string());
                }
            }
            Message::Event(event) => match event {
                Event::Keyboard(keyboard::Event::ModifiersChanged(m)) => self.modifiers = m,
                Event::Keyboard(keyboard::Event::KeyPressed { key, modifiers, .. }) => {
                    self.modifiers = modifiers;
                    // The Your Bibles dialog is modal: the page behind takes no keys. Escape in the language chooser
                    // steps back to the catalog; otherwise it closes the dialog (reader settings stay open behind).
                    if self.tools.bibles_dialog.is_some() {
                        if matches!(key, keyboard::Key::Named(keyboard::key::Named::Escape)) {
                            return self.update_tools(if self.tools.choosing_language {
                                reader_tools::ToolsMsg::ChooseLanguage(false)
                            } else {
                                reader_tools::ToolsMsg::CloseBibles
                            });
                        }
                        return Task::none();
                    }
                    match key.as_ref() {
                        keyboard::Key::Character("k") if modifiers.command() => {
                            return self.update(Message::OpenSearch);
                        }
                        keyboard::Key::Character("s") if modifiers.command() => {
                            if self.screen == Screen::Journal {
                                self.save_journal_note();
                                return Task::none();
                            }
                            return self.update(Message::SaveNote);
                        }
                        keyboard::Key::Character("c") if modifiers.command() => {
                            // Selected words first (as the website copies a text selection), then whole verses.
                            if let Some(words) = self.selected_text() {
                                return iced::clipboard::write(words);
                            }
                            if !self.selected.is_empty() {
                                return self.update(Message::Copy);
                            }
                        }
                        keyboard::Key::Character("j") if modifiers.command() => {
                            return self.update(Message::SetScreen(Screen::Journal));
                        }
                        keyboard::Key::Named(keyboard::key::Named::Escape) => {
                            // The journal's goal editor and reading editor close first (`onCancel`, the chip's
                            // Escape), leaving the note open; an open calendar closes before the field's dialog,
                            // as the browser's date picker does.
                            if self.screen == Screen::Journal && self.journal.date.is_some() {
                                self.journal.date = None;
                            } else if self.screen == Screen::Journal
                                && self.journal.goal_draft.is_some()
                            {
                                self.journal.goal_draft = None;
                            } else if self.screen == Screen::Journal
                                && self.journal.reading.is_some()
                            {
                                self.journal.reading = None;
                            } else if self.screen == Screen::Journal
                                && self.journal.open.as_ref().is_some_and(|o| o.confirm_delete)
                            {
                                // As the website's delete confirmation: Escape cancels it, the note stays open.
                                return self
                                    .update_journal(journal_ui::JournalMsg::ConfirmDelete(false));
                            } else if self.release.viewing.is_some() {
                                self.release.viewing = None;
                            } else if self.note_links.picker.is_some()
                                || self.note_links.read_picker.is_some()
                            {
                                // As the website's marker dialog: Escape closes it (the marker keeps its place).
                                self.note_links.picker = None;
                                self.note_links.read_picker = None;
                            } else if self.popover.is_some() {
                                self.popover = None;
                            } else if self.screen == Screen::Journal && self.journal.open.is_some()
                            {
                                // As the browser's Back does on the website's journal: the note closes to its day.
                                return self.update_journal(journal_ui::JournalMsg::Close);
                            } else if self.screen == Screen::Guides
                                && self.lessons.guide.selection.is_some()
                            {
                                return self.update_guide(guide_marks::GuideMsg::Dismiss);
                            } else if self.focus {
                                self.focus = false;
                            } else if self.screen == Screen::Guides
                                && !self.lessons.words.is_empty()
                            {
                                self.clear_text_selection(text_selection::Area::Lesson);
                            } else if self.annotating && !self.word_selection.is_empty() {
                                // As the website's Annotate panel: Escape steps back to the actions first.
                                self.annotating = false;
                            } else if !self.word_selection.is_empty() {
                                self.clear_words();
                            } else if !self.selected.is_empty() {
                                return self.update(Message::ClearSelection);
                            } else {
                                self.log_open = false;
                            }
                        }
                        keyboard::Key::Named(keyboard::key::Named::ArrowRight)
                            if modifiers.alt() =>
                        {
                            return self.update(Message::Adjacent(1));
                        }
                        keyboard::Key::Named(keyboard::key::Named::ArrowLeft)
                            if modifiers.alt()
                                && self.screen == Screen::Journal
                                && self.journal.open.is_some() =>
                        {
                            return self.update_journal(journal_ui::JournalMsg::Close);
                        }
                        keyboard::Key::Named(keyboard::key::Named::ArrowLeft)
                            if modifiers.alt() =>
                        {
                            return self.update(Message::Adjacent(-1));
                        }
                        keyboard::Key::Named(
                            named @ (keyboard::key::Named::ArrowDown
                            | keyboard::key::Named::ArrowUp
                            | keyboard::key::Named::Enter),
                        ) if (self.note_links.picker.is_some()
                            || self.note_links.read_picker.is_some())
                            && modifiers.is_empty() =>
                        {
                            return self.update_note_links(match named {
                                keyboard::key::Named::ArrowDown => note_links::NoteLinkMsg::Step(1),
                                keyboard::key::Named::ArrowUp => note_links::NoteLinkMsg::Step(-1),
                                _ => note_links::NoteLinkMsg::Choose,
                            });
                        }
                        keyboard::Key::Named(
                            named @ (keyboard::key::Named::ArrowLeft
                            | keyboard::key::Named::ArrowRight
                            | keyboard::key::Named::Home
                            | keyboard::key::Named::End),
                        ) if self.screen == Screen::Settings
                            && self.release.viewing.is_none()
                            && modifiers.is_empty() =>
                        {
                            let key = match named {
                                keyboard::key::Named::ArrowLeft => "ArrowLeft",
                                keyboard::key::Named::ArrowRight => "ArrowRight",
                                keyboard::key::Named::Home => "Home",
                                _ => "End",
                            };
                            if let Some(tab) = settings_ui::tab_for_key(key, self.settings_tab) {
                                return self.update(Message::SettingsTab(tab));
                            }
                        }
                        _ => {}
                    }
                }
                Event::Window(window::Event::Resized(size))
                | Event::Window(window::Event::Opened { size, position: _ }) => {
                    self.window_width = size.width;
                    self.window_height = size.height;
                }
                Event::Window(window::Event::CloseRequested)
                    if self.save_note() && self.save_journal_note() && self.keep_entry_draft() =>
                {
                    self.persist();
                    return window::oldest().and_then(window::close);
                }
                _ => {}
            },
        }
        Task::none()
    }
    fn scripture_link(&self, url: &str) -> Option<(Location, Option<u32>)> {
        let path = url.split('?').next()?.split('#').next()?;
        let components = path.split('/').collect::<Vec<_>>();
        let i = components.iter().position(|s| *s == "scriptures")?;
        let volume = match *components.get(i + 1)? {
            "ot" => "oldtestament",
            "nt" => "newtestament",
            "bofm" => "bookofmormon",
            "dc-testament" => "doctrineandcovenants",
            "pgp" => "pearl",
            _ => return None,
        };
        let norm = |s: &str| {
            s.chars()
                .filter(|c| c.is_alphanumeric())
                .flat_map(char::to_lowercase)
                .collect::<String>()
        };
        let slug = norm(components.get(i + 2)?);
        let b = self.books.iter().find(|b| {
            b.volume == volume
                && ([b.id.as_str(), b.short_title.as_str(), b.label.as_str()]
                    .iter()
                    .any(|s| norm(s) == slug)
                    || b.volume == "doctrineandcovenants")
        })?;
        let chapter = components.get(i + 3)?.parse().ok()?;
        Some((
            Location {
                volume: volume.into(),
                book: b.id.clone(),
                chapter,
            },
            None,
        ))
    }
}

fn benchmark() {
    let started = Instant::now();
    let store = Store::open(&data_dir()).expect("open study data");
    let books = store.books().unwrap();
    println!(
        "Startup data initialization: {:.2} ms",
        started.elapsed().as_secs_f64() * 1000.
    );
    let started = Instant::now();
    for _ in 0..1000 {
        std::hint::black_box(store.chapter(&Location::default()).unwrap());
    }
    println!(
        "1,000 chapter reads: {:.2} ms",
        started.elapsed().as_secs_f64() * 1000.
    );
    let started = Instant::now();
    for _ in 0..100 {
        std::hint::black_box(
            Store::search(&store.scripture_path, "faith hope", None, false).unwrap(),
        );
    }
    println!(
        "100 full-text searches: {:.2} ms",
        started.elapsed().as_secs_f64() * 1000.
    );
    println!(
        "Bundled books: {}; chapters: {}",
        books.len(),
        books.iter().map(|b| b.chapters).sum::<u32>()
    );
}
