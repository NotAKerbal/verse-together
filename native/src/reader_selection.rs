use crate::journal;
use crate::jump;
use crate::marks::{self, MarkColor, MarkKind, MarksPatch, TextRange};
use crate::store::{self, Annotation, Location, NoteSource};
use crate::text_selection;
use crate::{App, MarkTarget, Message, Screen, presented};
use iced::Task;
use std::collections::BTreeSet;

impl App {
    pub(crate) fn selected_reference(&self) -> String {
        let mut parts = Vec::new();
        let mut numbers = self.selected.iter().copied().peekable();
        while let Some(start) = numbers.next() {
            let mut end = start;
            while numbers.peek() == Some(&(end + 1)) {
                end = numbers.next().unwrap();
            }
            parts.push(if start == end {
                start.to_string()
            } else {
                format!("{start}–{end}")
            });
        }
        format!("{}:{}", self.reference(), parts.join(", "))
    }

    pub(crate) fn selection_bookmarked(&self) -> bool {
        !self.selected.is_empty()
            && self.selected.iter().all(|v| {
                self.annotations
                    .iter()
                    .find(|a| a.verse == *v)
                    .is_some_and(|a| a.bookmarked)
            })
    }

    pub(crate) fn verse_text(&self, verse: u32) -> Option<&str> {
        self.verses
            .iter()
            .find(|v| v.number == verse)
            .map(|v| v.text.as_str())
    }

    pub(crate) fn mark_targets(&self, words: bool) -> Vec<MarkTarget> {
        let target =
            |location: &Location, verse: u32, range, text: &str, list: &[Annotation]| MarkTarget {
                location: location.clone(),
                verse,
                range,
                text: text.to_string(),
                annotation: list.iter().find(|a| a.verse == verse).cloned(),
            };
        if self.screen == Screen::Guides {
            let Some(open) = &self.lessons.open else {
                return vec![];
            };
            let lesson = |c: usize, v: u32, range: Option<TextRange>| {
                let chapter = open.companion.chapters.get(c)?;
                let scripture = open.scripture.get(c)?;
                let verse = scripture.verses.iter().find(|x| x.number == v)?;
                Some(target(
                    &chapter.location,
                    v,
                    range,
                    &verse.text,
                    &scripture.annotations,
                ))
            };
            return if words {
                self.lessons
                    .words
                    .iter()
                    .filter_map(|(c, v, r)| lesson(*c, *v, Some(r.clone())))
                    .collect()
            } else {
                self.lessons
                    .selected
                    .iter()
                    .filter_map(|(c, v)| lesson(*c, *v, None))
                    .collect()
            };
        }
        let here = &self.preferences.last;
        if words {
            self.word_selection
                .iter()
                .filter_map(|(index, range)| {
                    let v = self.verses.get(*index)?;
                    Some(target(
                        here,
                        v.number,
                        Some(range.clone()),
                        &v.text,
                        &self.annotations,
                    ))
                })
                .collect()
        } else {
            self.selected
                .iter()
                .filter_map(|n| {
                    let text = self.verse_text(*n)?;
                    Some(target(here, *n, None, text, &self.annotations))
                })
                .collect()
        }
    }

    pub(crate) fn mark_applied(&self, kind: MarkKind, color: &MarkColor, words: bool) -> bool {
        let targets = self.mark_targets(words);
        !targets.is_empty()
            && targets.iter().all(|t| {
                marks::colors_over(&t.marks(), &t.text, kind, t.range.as_ref())
                    .iter()
                    .all(|c| c.as_ref() == Some(color))
            })
    }

    pub(crate) fn kind_applied(&self, kind: MarkKind, words: bool) -> bool {
        self.mark_targets(words).iter().any(|t| {
            marks::colors_over(&t.marks(), &t.text, kind, t.range.as_ref())
                .iter()
                .any(Option::is_some)
        })
    }

    pub(crate) fn apply_marks(&mut self, patch: MarksPatch, words: bool) {
        if !self.save_note() {
            return;
        }
        let mut by_chapter: Vec<(Location, Vec<Annotation>)> = vec![];
        for t in self.mark_targets(words) {
            if let Some(range) = &t.range
                && let Some(problem) = marks::range_problem(&t.text, range)
            {
                self.error = Some(problem.into());
                return;
            }
            let mut a = t.annotation.clone().unwrap_or(Annotation {
                verse: t.verse,
                ..Default::default()
            });
            a.marks = marks::apply(&a.marks, &patch, &t.text, t.range.as_ref());
            match by_chapter.iter_mut().find(|(l, _)| *l == t.location) {
                Some((_, list)) => list.push(a),
                None => by_chapter.push((t.location.clone(), vec![a])),
            }
        }
        if let Some(store) = &mut self.store {
            for (location, updates) in &by_chapter {
                let result = store.save_annotations(location, updates);
                if let Err(e) = result {
                    self.error = Some(e);
                    break;
                }
            }
        }
        self.load_annotations();
        if self.screen == Screen::Guides {
            self.reload_lesson_scripture();
        }
        self.sync_soon();
    }

    pub(crate) fn word_verses(&self) -> Vec<u32> {
        let mut verses: Vec<u32> = self
            .word_selection
            .iter()
            .filter_map(|(i, _)| Some(self.verses.get(*i)?.number))
            .collect();
        verses.dedup();
        verses
    }

    pub(crate) fn word_selection_colors(&self) -> Vec<MarkColor> {
        self.mark_targets(true)
            .iter()
            .flat_map(|t| {
                [MarkKind::Highlight, MarkKind::Underline]
                    .into_iter()
                    .flat_map(|k| marks::colors_over(&t.marks(), &t.text, k, t.range.as_ref()))
                    .flatten()
                    .collect::<Vec<_>>()
            })
            .collect()
    }

    pub(crate) fn annotate_choice(&self) -> (MarkKind, MarkColor) {
        self.annotate_style.clone().unwrap_or_else(|| {
            self.preferences
                .presets()
                .first()
                .map(|p| (p.kind, p.color.clone()))
                .unwrap_or((MarkKind::Highlight, MarkColor::Named("yellow")))
        })
    }

    pub(crate) fn clear_words(&mut self) {
        self.clear_text_selection(text_selection::Area::Reader);
    }

    pub(crate) fn write_in_journal(&mut self, source: NoteSource, quote: String) -> Task<Message> {
        self.set_screen(Screen::Journal);
        self.popover = None;
        let today = store::today();
        self.journal.month = journal::month_of(&today);
        self.journal.day = today.clone();
        self.reload_journal();
        self.start_note(&today, Some(source), &quote, None);
        presented(iced::widget::operation::focus("journal-body"))
    }

    pub(crate) fn reader_excerpt(&self, pieces: Vec<(u32, String)>) -> String {
        let label = self
            .book()
            .map(|b| b.label.clone())
            .unwrap_or_else(|| self.preferences.last.book.clone());
        journal::verse_passages(pieces)
            .into_iter()
            .map(|(a, b, text)| {
                let verses: Vec<u32> = (a..=b).collect();
                journal::scripture_block(&label, &self.preferences.last, &verses, &text)
            })
            .collect::<Vec<_>>()
            .join("\n\n")
    }

    pub(crate) fn chapter_source(&self, verses: Option<(u32, u32)>) -> NoteSource {
        let label = self
            .book()
            .map(|b| b.label.clone())
            .unwrap_or_else(|| self.preferences.last.book.clone());
        NoteSource::scripture(&label, &self.preferences.last, verses)
    }

    pub(crate) fn share_link(&self) -> String {
        let verses: Vec<u32> = self.selected.iter().copied().collect();
        let l = &self.preferences.last;
        format!(
            "{}/share/{}/{}/{}/{}",
            self.tools.site,
            store::volume_url_slug(&l.volume),
            l.book,
            l.chapter,
            journal::verse_spec(&verses)
                .replace('–', "-")
                .replace(' ', "")
        )
    }

    pub(crate) fn selected_passage(&self) -> String {
        let verses = self
            .verses
            .iter()
            .filter(|v| self.selected.contains(&v.number))
            .map(|v| format!("{} {}", v.number, v.text))
            .collect::<Vec<_>>()
            .join("\n\n");
        format!("{}\n\n{}", self.selected_reference(), verses)
    }

    pub(crate) fn selected_text(&self) -> Option<String> {
        let area = self.drag.as_ref().map(|d| d.area)?;
        let text = match area {
            text_selection::Area::Reader => self.reader_selected_text(),
            text_selection::Area::Lesson => self.lesson_selected_text(),
            text_selection::Area::Guide => self.guide_selected_text()?,
        };
        (!text.trim().is_empty()).then_some(text)
    }

    pub(crate) fn toggle_bookmark(&mut self) {
        if !self.save_note() {
            return;
        }
        let all = self.selection_bookmarked();
        let mut updates = Vec::new();
        for verse in self.selected.clone() {
            let mut a = self
                .annotations
                .iter()
                .find(|a| a.verse == verse)
                .cloned()
                .unwrap_or(Annotation {
                    verse,
                    ..Default::default()
                });
            a.bookmarked = !all;
            updates.push(a);
        }
        if let Some(store) = &mut self.store {
            let result = store.save_annotations(&self.preferences.last, &updates);
            if self.report(result).is_none() {
                return;
            }
        }
        self.load_annotations();
    }

    pub(crate) fn clear_selection(&mut self) -> bool {
        if !self.save_note() {
            return false;
        }
        self.selected.clear();
        self.anchor = None;
        self.load_note();
        true
    }

    pub(crate) fn select_verse(&mut self, v: u32) -> Task<Message> {
        if !self.save_note() {
            return Task::none();
        }
        let was_empty = self.selected.is_empty();
        if self.modifiers.shift() {
            let anchor = self.anchor.unwrap_or(v);
            self.selected = (anchor.min(v)..=anchor.max(v)).collect();
        } else if self.modifiers.command() {
            if !self.selected.remove(&v) {
                self.selected.insert(v);
            }
            self.anchor = Some(v);
        } else if self.selected.len() == 1 && self.selected.contains(&v) {
            self.selected.clear();
            self.anchor = None;
        } else {
            self.selected = BTreeSet::from([v]);
            self.anchor = Some(v);
        }
        self.load_note();
        if was_empty != self.selected.is_empty() && !self.log_open && self.panel_reflows() {
            return presented(jump::to_verse(v));
        }
        Task::none()
    }

    pub(crate) fn quote_in_journal(&mut self) -> Task<Message> {
        let verses: Vec<u32> = self
            .word_selection
            .iter()
            .filter_map(|(i, _)| Some(self.verses.get(*i)?.number))
            .collect();
        let excerpt = self.reader_excerpt(self.reader_selected_pieces());
        if let (Some(first), Some(last)) = (verses.first(), verses.last())
            && !excerpt.is_empty()
            && self.save_note()
        {
            let source = self.chapter_source(Some((*first, *last)));
            self.clear_words();
            return self.write_in_journal(source, format!("{excerpt}\n\n"));
        }
        Task::none()
    }

    pub(crate) fn verses_in_journal(&mut self) -> Task<Message> {
        if let (Some(first), Some(last)) = (
            self.selected.first().copied(),
            self.selected.last().copied(),
        ) && self.save_note()
        {
            let source = self.chapter_source(Some((first, last)));
            let pieces = self
                .verses
                .iter()
                .filter(|v| self.selected.contains(&v.number))
                .map(|v| (v.number, v.text.clone()))
                .collect::<Vec<_>>();
            let excerpt = self.reader_excerpt(pieces);
            return self.write_in_journal(source, format!("{excerpt}\n\n"));
        }
        Task::none()
    }

    pub(crate) fn note_on_selection(&mut self) -> Task<Message> {
        let first = self
            .word_selection
            .first()
            .and_then(|(i, _)| self.verses.get(*i))
            .map(|v| v.number);
        if let Some(first) = first
            && self.save_note()
        {
            let reflows = self.selected.is_empty() && !self.log_open && self.panel_reflows();
            self.clear_words();
            self.tools.panel = None;
            self.selected = BTreeSet::from([first]);
            self.anchor = Some(first);
            self.load_note();
            let focus = presented(iced::widget::operation::focus("verse-note"));
            return if reflows {
                Task::batch([presented(jump::to_verse(first)), focus])
            } else {
                focus
            };
        }
        Task::none()
    }

    pub(crate) fn focus_selection(&mut self) -> Task<Message> {
        let verses = self.word_verses();
        if let Some(first) = verses.first().copied()
            && self.save_note()
        {
            let reflows = self.selected.is_empty() && !self.log_open && self.panel_reflows();
            self.clear_words();
            self.tools.panel = None;
            self.selected = verses.into_iter().collect();
            self.anchor = Some(first);
            self.load_note();
            if reflows {
                return presented(jump::to_verse(first));
            }
        }
        Task::none()
    }

    pub(crate) fn apply_quick_mark(&mut self, i: usize, words: bool) {
        if let Some(preset) = self.preferences.presets().get(i).cloned() {
            let on = self.mark_applied(preset.kind, &preset.color, words);
            self.apply_marks(
                MarksPatch::set(preset.kind, (!on).then_some(preset.color)),
                words,
            );
        }
    }

    pub(crate) fn toggle_annotate(&mut self, open: bool) {
        self.annotating = open && !self.word_selection.is_empty();
        self.annotate_custom = None;
    }

    pub(crate) fn set_annotate_style(&mut self, kind: MarkKind, color: MarkColor) {
        self.annotate_style = Some((kind, color));
    }

    pub(crate) fn toggle_annotate_custom(&mut self) {
        self.annotate_custom = match self.annotate_custom {
            Some(_) => None,
            None => Some(match self.annotate_choice().1 {
                MarkColor::Custom(hex) => hex,
                MarkColor::Named(_) => String::new(),
            }),
        };
    }

    pub(crate) fn update_annotate_custom_input(&mut self, value: String) {
        if let Some(typed) = &mut self.annotate_custom {
            *typed = value.chars().filter(|c| *c != ' ').take(7).collect();
        }
    }

    pub(crate) fn apply_annotate_custom(&mut self) {
        if let Some(color) = self
            .annotate_custom
            .as_deref()
            .and_then(MarkColor::parse_input)
        {
            self.annotate_style = Some((self.annotate_choice().0, color));
            self.annotate_custom = None;
        }
    }

    pub(crate) fn apply_annotate(&mut self) {
        let (kind, color) = self.annotate_choice();
        let on = self.mark_applied(kind, &color, true);
        self.apply_marks(MarksPatch::set(kind, (!on).then_some(color)), true);
    }
}
