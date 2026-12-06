use crate::marks::{MarkColor, MarkPreset, TextMark, VerseMarks};
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Location {
    pub volume: String,
    pub book: String,
    pub chapter: u32,
}
impl Default for Location {
    fn default() -> Self {
        Self {
            volume: "bookofmormon".into(),
            book: "1nephi".into(),
            chapter: 1,
        }
    }
}

#[derive(Debug, Clone)]
pub struct Book {
    pub volume: String,
    pub volume_title: String,
    pub id: String,
    pub label: String,
    pub short_title: String,
    pub chapters: u32,
}

#[derive(Debug, Clone)]
pub struct Verse {
    pub number: u32,
    pub text: String,
}

#[derive(Debug, Clone)]
pub struct SearchHit {
    pub location: Location,
    pub verse: u32,
    pub text: String,
    pub reference: String,
}

#[derive(Debug, Clone, Default)]
pub struct SearchResults {
    pub hits: Vec<SearchHit>,
    pub more: bool,
}

#[derive(Debug, Clone)]
pub struct StudyEntry {
    pub location: Location,
    pub verse: u32,
    pub reference: String,
    pub note: String,
    pub updated: i64,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Annotation {
    pub verse: u32,
    pub marks: VerseMarks,
    pub bookmarked: bool,
    pub note: String,
}
impl Annotation {
    pub fn is_empty(&self) -> bool {
        self.note.trim().is_empty() && !self.bookmarked && self.marks.is_empty()
    }
    pub fn is_marked(&self) -> bool {
        !self.marks.is_empty()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSource {
    pub kind: SourceKind,
    pub label: String,
    pub href: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub book: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chapter: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verse_start: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verse_end: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceKind {
    Scripture,
    Guide,
    Page,
}

pub fn volume_url_slug(volume: &str) -> &str {
    match volume {
        "doctrineandcovenants" => "dnc",
        other => other,
    }
}

pub fn volume_from_url_slug(slug: &str) -> &str {
    match slug {
        "dnc" => "doctrineandcovenants",
        "old-testament" => "oldtestament",
        "new-testament" => "newtestament",
        other => other,
    }
}

impl NoteSource {
    pub fn scripture(label: &str, l: &Location, verses: Option<(u32, u32)>) -> Self {
        let mut href = format!(
            "/browse/{}/{}/{}",
            volume_url_slug(&l.volume),
            l.book,
            l.chapter
        );
        let mut label = format!("{label} {}", l.chapter);
        if let Some((a, b)) = verses {
            href.push_str(&format!("#v-{a}"));
            label.push_str(&if a == b {
                format!(":{a}")
            } else {
                format!(":{a}-{b}")
            });
        }
        Self {
            kind: SourceKind::Scripture,
            label,
            href,
            volume: Some(l.volume.clone()),
            book: Some(l.book.clone()),
            chapter: Some(l.chapter),
            verse_start: verses.map(|v| v.0),
            verse_end: verses.map(|v| v.1),
        }
    }

    pub fn lesson(week_start: &str, label: &str) -> Self {
        Self {
            kind: SourceKind::Guide,
            label: label.chars().take(200).collect(),
            href: format!("/come-follow-me/{week_start}"),
            volume: None,
            book: None,
            chapter: None,
            verse_start: None,
            verse_end: None,
        }
    }

    pub fn location(&self) -> Option<(Location, Option<u32>)> {
        if self.kind != SourceKind::Scripture {
            return None;
        }
        let (volume, book, chapter) = match (&self.volume, &self.book, self.chapter) {
            (Some(v), Some(b), Some(c)) => (volume_from_url_slug(v).to_string(), b.clone(), c),
            _ => {
                let path = self.href.split('#').next()?;
                let mut parts = path.trim_start_matches('/').split('/');
                if parts.next()? != "browse" {
                    return None;
                }
                (
                    volume_from_url_slug(parts.next()?).to_string(),
                    parts.next()?.to_string(),
                    parts.next()?.parse().ok()?,
                )
            }
        };
        Some((
            Location {
                volume,
                book,
                chapter,
            },
            self.verse_start,
        ))
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub body: String,
    pub journal_date: String,
    pub source: Option<NoteSource>,
    pub reading_at: Option<i64>,
    pub created: i64,
    pub updated: i64,
    pub rev: i64,
}

pub const DEFAULT_NOTE_TITLE: &str = "Untitled note";
pub const NOTE_TITLE_MAX: usize = 120;
pub const NOTE_MARKDOWN_MAX: usize = 200_000;

impl Note {
    pub fn new(journal_date: &str, source: Option<NoteSource>) -> Self {
        let now = now();
        Self {
            id: new_id(),
            title: String::new(),
            body: String::new(),
            journal_date: journal_date.into(),
            source,
            reading_at: None,
            created: now,
            updated: now,
            rev: 0,
        }
    }

    pub fn markdown(&self) -> String {
        let title = self.title.trim();
        if title.is_empty() {
            self.body.clone()
        } else {
            format!("# {title}\n\n{}", self.body.trim_start_matches('\n'))
        }
    }

    pub fn set_markdown(&mut self, markdown: &str) {
        let (title, body) = split_markdown(markdown);
        let split = Note {
            title,
            body,
            ..self.clone()
        };
        if split.markdown() == markdown && split.title.chars().count() <= NOTE_TITLE_MAX {
            self.title = split.title;
            self.body = split.body;
        } else {
            self.title = String::new();
            self.body = markdown.to_string();
        }
    }

    pub fn display_title(&self) -> String {
        static BREAK: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
        let rule = BREAK.get_or_init(|| regex::Regex::new(r"^\s*([-*_=]\s*){3,}$").unwrap());
        for raw in self.markdown().lines() {
            if rule.is_match(raw) {
                continue;
            }
            let line = plain_line(raw);
            if line.is_empty() {
                continue;
            }
            return if line.chars().count() > NOTE_TITLE_MAX {
                format!(
                    "{}…",
                    line.chars()
                        .take(NOTE_TITLE_MAX)
                        .collect::<String>()
                        .trim_end()
                )
            } else {
                line
            };
        }
        DEFAULT_NOTE_TITLE.to_string()
    }

    pub fn has_reflection(&self) -> bool {
        !self.body.trim().is_empty()
            || (!self.title.trim().is_empty() && self.title.trim() != DEFAULT_NOTE_TITLE)
    }

    pub fn excerpt(&self, limit: usize) -> String {
        let markdown = self.markdown();
        let lines: Vec<&str> = markdown.lines().collect();
        let title = lines.iter().position(|l| !plain_line(l).is_empty());
        let skip = match title {
            Some(i) if heading_line(lines[i]) => i + 1,
            _ => 0,
        };
        let plain = lines[skip.min(lines.len())..]
            .iter()
            .map(|l| plain_line(l))
            .filter(|l| !l.is_empty())
            .collect::<Vec<_>>()
            .join(" ")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if plain.chars().count() > limit {
            format!(
                "{}…",
                plain.chars().take(limit).collect::<String>().trim_end()
            )
        } else {
            plain
        }
    }
}

pub fn split_markdown(markdown: &str) -> (String, String) {
    let trimmed = markdown.trim_start_matches(['\n', '\r']);
    if let Some(rest) = trimmed.strip_prefix("# ") {
        let (title, body) = rest.split_once('\n').unwrap_or((rest, ""));
        let title = title.trim().to_string();
        let body = body.trim_start_matches(['\n', '\r']).to_string();
        if title.chars().count() <= NOTE_TITLE_MAX
            && format!("# {title}\n\n{}", body.trim_start_matches('\n')) == markdown
        {
            (title, body)
        } else {
            (String::new(), markdown.to_string())
        }
    } else {
        (String::new(), markdown.to_string())
    }
}

fn heading_line(line: &str) -> bool {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    RE.get_or_init(|| regex::Regex::new(r"^\s*#{1,6}\s").unwrap())
        .is_match(line)
}

pub fn plain_line(line: &str) -> String {
    static RES: std::sync::OnceLock<[(regex::Regex, &'static str); 7]> = std::sync::OnceLock::new();
    let res = RES.get_or_init(|| {
        [
            (regex::Regex::new(r"^#{1,6}\s+").unwrap(), ""),
            (regex::Regex::new(r"\s+#+\s*$").unwrap(), ""),
            (regex::Regex::new(r"^(>\s?)+").unwrap(), ""),
            (regex::Regex::new(r"^([-*+]|\d+[.)])\s+").unwrap(), ""),
            (regex::Regex::new(r"!?\[([^\]]*)\]\([^)]*\)").unwrap(), "$1"),
            (regex::Regex::new(r"[*_`~]+").unwrap(), ""),
            (regex::Regex::new(r"^$").unwrap(), ""),
        ]
    });
    let mut out = line.trim().to_string();
    for (re, with) in res.iter() {
        out = re.replace_all(&out, *with).into_owned();
    }
    out.trim().to_string()
}

#[derive(Debug, Clone, PartialEq)]
pub struct Reading {
    pub id: String,
    pub journal_date: String,
    pub source: NoteSource,
    pub read_at: i64,
    pub origin: String,
}

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn new_id() -> String {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).expect("system randomness");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn today() -> String {
    chrono::Local::now()
        .date_naive()
        .format("%Y-%m-%d")
        .to_string()
}

pub fn local_date(secs: i64) -> String {
    use chrono::TimeZone;
    chrono::Local
        .timestamp_opt(secs, 0)
        .single()
        .map(|t| t.date_naive().format("%Y-%m-%d").to_string())
        .unwrap_or_default()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalGoals {
    pub study_days: u32,
    pub reflections: u32,
}

pub const MAX_WEEKLY_REFLECTIONS: u32 = 21;

impl Default for JournalGoals {
    fn default() -> Self {
        Self {
            study_days: 5,
            reflections: 3,
        }
    }
}

impl JournalGoals {
    pub fn problem(&self) -> Option<String> {
        if !(1..=7).contains(&self.study_days) {
            return Some("Choose between 1 and 7 study days per week.".into());
        }
        if !(1..=MAX_WEEKLY_REFLECTIONS).contains(&self.reflections) {
            return Some(format!(
                "Choose between 1 and {MAX_WEEKLY_REFLECTIONS} reflections per week."
            ));
        }
        None
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextWidth {
    #[default]
    Comfortable,
    Wide,
    Full,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Preferences {
    pub dark: bool,
    pub font_size: f32,
    pub serif: bool,
    pub last: Location,
    pub text_width: TextWidth,
    #[serde(default)]
    pub version: u32,
    pub mark_presets: Option<Vec<MarkPreset>>,
    pub goals: JournalGoals,
    pub bibles: Vec<crate::reader_tools::FavoriteBible>,
    pub compare_bibles: Vec<String>,
    pub jst: bool,
    pub side_by_side: bool,
    pub faith_tradition: String,
    pub default_bible: String,
}

pub const PREFERENCES_VERSION: u32 = 2;
pub const DEFAULT_FONT_SIZE: f32 = 16.0;
pub const MIN_FONT_SIZE: f32 = DEFAULT_FONT_SIZE * 0.85;
pub const MAX_FONT_SIZE: f32 = DEFAULT_FONT_SIZE * 1.30;

impl Default for Preferences {
    fn default() -> Self {
        Self {
            dark: false,
            font_size: DEFAULT_FONT_SIZE,
            serif: true,
            last: Location::default(),
            text_width: TextWidth::Comfortable,
            version: PREFERENCES_VERSION,
            mark_presets: None,
            goals: JournalGoals::default(),
            bibles: Vec::new(),
            compare_bibles: Vec::new(),
            jst: false,
            side_by_side: false,
            faith_tradition: crate::faith::LATTER_DAY_SAINT.into(),
            default_bible: crate::faith::LDS_BIBLE_ID.into(),
        }
    }
}

impl Preferences {
    pub fn migrate(mut self) -> Self {
        if self.version < PREFERENCES_VERSION && self.font_size == 22.0 {
            self.font_size = DEFAULT_FONT_SIZE;
        }
        self.font_size = self.font_size.clamp(MIN_FONT_SIZE, MAX_FONT_SIZE);
        self.version = PREFERENCES_VERSION;
        self.faith_tradition =
            crate::faith::normalize_faith_tradition(&self.faith_tradition).into();
        self.default_bible = crate::faith::normalize_default_bible(&self.default_bible);
        self
    }

    pub fn presets(&self) -> Vec<MarkPreset> {
        self.mark_presets
            .clone()
            .map(crate::marks::normalize_presets)
            .unwrap_or_else(crate::marks::default_presets)
    }
}

#[derive(Debug, Clone)]
pub struct DirtyAnnotation {
    pub location: Location,
    pub annotation: Annotation,
    pub rev: i64,
    pub marks: bool,
    pub note: bool,
}

#[derive(Debug, Clone)]
pub struct DirtyNote {
    pub note: Note,
    pub deleted: bool,
    pub remote_id: Option<String>,
    pub remote_revision: Option<i64>,
    pub request_id: String,
    pub attempted: bool,
    pub body: bool,
    pub meta: bool,
}

#[derive(Debug, Clone)]
pub struct DirtyReading {
    pub reading: Reading,
    pub deleted: bool,
    pub remote_id: Option<String>,
    pub attempted: bool,
    pub rev: i64,
}

#[derive(Debug, Clone)]
pub struct DirtyChapter {
    pub location: Location,
    pub read: bool,
    pub rev: i64,
}

#[derive(Debug, Clone)]
pub struct RemoteNote {
    pub remote_id: String,
    pub revision: i64,
    pub updated_at: String,
    pub journal_date: String,
    pub source: Option<NoteSource>,
    pub reading_at: Option<i64>,
    pub created: i64,
    pub updated: i64,
    pub text: Option<(String, String)>,
}

#[derive(Debug, Clone)]
pub struct RemoteReading {
    pub remote_id: String,
    pub request_id: Option<String>,
    pub journal_date: String,
    pub source: NoteSource,
    pub read_at: i64,
    pub origin: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct LoggedReading {
    pub id: String,
    pub note: bool,
    pub journal_date: String,
    pub read_at: i64,
    pub source: NoteSource,
}

pub type KnownNote = (String, String, i64, Option<String>, bool);

#[derive(Debug, Clone, PartialEq)]
pub struct NoteSaved {
    pub id: String,
    pub rev: i64,
    pub forked: bool,
    pub read_only: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EntryDraft {
    pub id: String,
    pub text: String,
    pub day: String,
    pub journal_date: String,
    pub source: Option<NoteSource>,
    pub reading_at: Option<i64>,
    pub prompt: Option<String>,
    pub edited: bool,
}

pub fn status_is_read_only(status: &str) -> bool {
    status != "draft"
}

#[derive(Debug, Clone, PartialEq)]
pub struct GuideMark {
    pub guide: String,
    pub part: String,
    pub anchor: crate::guide_text::Anchor,
    pub highlight: Option<MarkColor>,
    pub underline: Option<MarkColor>,
    pub body: String,
}

impl GuideMark {
    pub fn is_empty(&self) -> bool {
        self.highlight.is_none() && self.underline.is_none() && self.body.trim().is_empty()
    }
}

pub const VERSE_NOTE_MAX: usize = 1200;

pub fn normalize_verse_note(note: &str) -> String {
    note.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub(super) fn parse_text_marks(raw: &str) -> Vec<TextMark> {
    serde_json::from_str::<Vec<TextMark>>(raw).unwrap_or_default()
}
