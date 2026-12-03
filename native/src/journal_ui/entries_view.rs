use super::{
    ART_BUTTON, CHOOSER, JournalMsg, ON_ART, calendar_view::dawn, clock, short_day_heading,
};
use crate::design::{self, Colors, icon, sans, serif};
use crate::icons;
use crate::journal::{self, Entry, REFLECTION_PROMPTS};
use crate::store::{self, Note, NoteSource};
use crate::{App, Message};
use iced::widget::{button, column, container, image, row, space, stack, text};
use iced::{Alignment::Center, Border, Color, Element, Fill, Length, Padding, font};

struct EntryParts<'a> {
    glyph: &'static icons::Icon,
    title: String,
    excerpt: String,
    logged: bool,
    source: Option<&'a NoteSource>,
    verb: &'static str,
    on_press: Message,
    time: i64,
    status: Option<String>,
}

pub(super) fn rule<'a>(p: Colors) -> Element<'a, Message> {
    container(space().height(1).width(Fill))
        .style(move |_| container::Style {
            background: Some(p.rule.into()),
            ..Default::default()
        })
        .into()
}

fn note_icon<'a>(p: Colors, glyph: &'static icons::Icon, size: f32) -> Element<'a, Message> {
    container(icon(glyph, p.goal, size))
        .center_x(48)
        .center_y(48)
        .style(move |_| container::Style {
            background: Some(p.soft.into()),
            border: Border {
                color: p.rule,
                width: 1.0,
                radius: 24.0.into(),
            },
            ..Default::default()
        })
        .into()
}

fn empty_day<'a>(p: Colors) -> Element<'a, Message> {
    container(
        text("Nothing recorded for this day yet. A sentence is enough to begin.")
            .size(14.4)
            .line_height(1.6)
            .color(p.muted),
    )
    .padding([24, 0])
    .into()
}

fn status_tag<'a>(p: Colors, status: &str) -> Element<'a, Message> {
    container(
        text(if status == "published" {
            "PUBLISHED"
        } else {
            "ARCHIVED"
        })
        .size(9.9)
        .font(sans(font::Weight::Semibold))
        .color(p.accent),
    )
    .padding([2, 8])
    .style(move |_| iced::widget::container::Style {
        background: Some(p.mint.into()),
        border: Border {
            color: p.rubric_line,
            width: 1.0,
            radius: 999.0.into(),
        },
        ..Default::default()
    })
    .into()
}

impl App {
    pub(super) fn chooser_card(&self, compact: bool, width: f32) -> Element<'_, Message> {
        let list = self
            .scroll(container(self.chooser_content(compact, width)).padding(21))
            .id(iced::widget::Id::new(CHOOSER))
            .height(Fill);
        container(list)
            .width(Fill)
            .height(Fill)
            .style(design::card(self.p(), 12.0))
            .into()
    }

    pub(super) fn chooser_content(
        &self,
        compact: bool,
        width: f32,
    ) -> iced::widget::Column<'_, Message> {
        let p = self.p();
        let today = store::today();
        let day = &self.journal.day;
        let is_today = *day == today;
        let inner = (width - 2.0 * 21.0).max(120.0);
        let today_tag = || {
            text("Today")
                .font(iced::Font {
                    weight: font::Weight::Bold,
                    ..serif()
                })
                .size(14)
                .color(p.accent)
        };
        let mut entries: Vec<&Entry> = journal::day_entries(&self.journal.entries, day);
        entries.sort_by_key(|e| e.time());
        let composer = self
            .journal
            .composer
            .as_ref()
            .filter(|c| c.shown)
            .map(|c| self.composer_card(c, inner));
        let mut content = column![].spacing(12);
        if compact {
            let mut heading = row![
                button(
                    container(icon(&icons::CHEVRON_LEFT, p.ink, 13.))
                        .center_x(36)
                        .center_y(36)
                )
                .padding(0)
                .on_press(Message::Journal(JournalMsg::Close))
                .style(design::outlined(p, 18.0)),
                text(short_day_heading(day)).font(serif()).size(18),
            ]
            .spacing(8)
            .align_y(Center);
            if is_today {
                heading = heading.push(today_tag());
            }
            let new_note = button(
                container(
                    row![
                        icon(&icons::PLUS, p.ink, 12.),
                        text("New note").size(14).font(sans(font::Weight::Semibold))
                    ]
                    .spacing(6)
                    .align_y(Center),
                )
                .center_y(36),
            )
            .padding([0, 14])
            .height(36)
            .on_press(Message::Journal(JournalMsg::New(None)))
            .style(design::outlined(p, 18.0));
            let mut top = column![heading, new_note].spacing(8);
            if let Some(composer) = composer {
                top = top.push(composer);
            }
            content = content.push(top);
            let mut list = column![].spacing(10);
            for entry in &entries {
                list = list.push(self.entry_card(entry, inner));
            }
            if entries.is_empty() {
                list = list.push(empty_day(p));
            }
            content = content.push(list);
        } else {
            let mut heading = row![text(journal::day_heading(day)).font(serif()).size(20)]
                .spacing(8)
                .align_y(iced::Alignment::End);
            if is_today {
                heading = heading.push(today_tag());
            }
            content = content.push(heading).push(self.invitation());
            let composing = composer.is_some();
            if let Some(composer) = composer {
                content = content.push(composer);
            }
            let journal_heading = row![
                text(if is_today {
                    "Today’s journal"
                } else {
                    "This day’s journal"
                })
                .font(serif())
                .size(24)
                .line_height(iced::widget::text::LineHeight::Absolute(36.0.into()))
                .width(Fill),
                text(journal::plural(entries.len(), "entry", "entries"))
                    .size(12)
                    .color(p.faint)
            ]
            .align_y(Center)
            .padding(Padding::ZERO.top(if composing { 9.6 } else { 21.6 }));
            let mut list = column![rule(p)];
            if entries.is_empty() {
                list = list.push(empty_day(p));
            }
            for entry in &entries {
                list = list.push(self.entry_row(entry, inner)).push(rule(p));
            }
            content = content.push(column![journal_heading, space().height(12), list]);
            let before = if *day < today {
                day.clone()
            } else {
                today.clone()
            };
            if let Some(note) = journal::revisit(&self.journal.notes, &before) {
                content = content.push(self.revisit(note, inner));
            }
        }
        content
    }

    pub(super) fn invitation(&self) -> Element<'_, Message> {
        let prompt = REFLECTION_PROMPTS[self.journal.prompt];
        let composing = self.journal.composer.as_ref().is_some_and(|c| c.shown);
        let write = button(
            container(
                row![
                    icon(&icons::PEN, Color::from_rgb8(0x18, 0x17, 0x15), 16.),
                    text("Write a reflection")
                        .size(14.08)
                        .font(sans(font::Weight::Semibold))
                ]
                .spacing(10.4)
                .align_y(Center),
            )
            .center_y(Fill),
        )
        .padding([0, 19])
        .height(44)
        .on_press_maybe(
            (!composing).then(|| Message::Journal(JournalMsg::New(Some(prompt.to_string())))),
        )
        .style(move |_, status| {
            let base = if matches!(status, button::Status::Hovered) {
                design::mix(ART_BUTTON, Color::BLACK, 0.05)
            } else {
                ART_BUTTON
            };
            let alpha = if composing { 0.5 } else { 1.0 };
            button::Style {
                background: Some(design::fade(base, alpha).into()),
                text_color: design::fade(Color::from_rgb8(0x18, 0x17, 0x15), alpha),
                border: Border {
                    color: design::fade(ART_BUTTON, alpha),
                    width: 1.0,
                    radius: 9.6.into(),
                },
                ..Default::default()
            }
        });
        let another = button(
            column![
                text("Choose another prompt")
                    .font(serif())
                    .size(15.7)
                    .color(ON_ART),
                container(space().height(1).width(Fill)).style(|_| container::Style {
                    background: Some(ON_ART.into()),
                    ..Default::default()
                })
            ]
            .spacing(3)
            .width(Length::Shrink),
        )
        .padding([6, 0])
        .on_press(Message::Journal(JournalMsg::NextPrompt))
        .style(|_, _| button::Style::default());
        let copy = column![
            text("Make room for a little light.")
                .font(serif())
                .size(32.2)
                .line_height(1.12)
                .color(ON_ART),
            space().height(14.4),
            container(
                text(prompt)
                    .font(serif())
                    .size(18.4)
                    .line_height(1.5)
                    .color(ON_ART)
            )
            .max_width(448)
            .height(56),
            space().height(22.4),
            row![write, another].spacing(24).align_y(Center),
        ]
        .max_width(560);
        let art = image(dawn())
            .content_fit(iced::ContentFit::Cover)
            .width(Fill)
            .height(Fill)
            .border_radius(11.2);
        stack![
            art,
            container(space())
                .width(Fill)
                .height(Fill)
                .style(|_| container::Style {
                    background: Some(Color::from_rgba8(14, 19, 16, 0.2).into()),
                    border: Border {
                        radius: 11.2.into(),
                        ..Default::default()
                    },
                    ..Default::default()
                }),
            container(copy).padding([0, 37]).center_y(Fill),
        ]
        .width(Fill)
        .height(280)
        .into()
    }

    pub(super) fn revisit<'a>(&'a self, note: &'a Note, width: f32) -> Element<'a, Message> {
        let p = self.p();
        let copy_width = width - 2.0 * 17.0 - 48.0 - 2.0 * 16.0 - 96.0;
        let mut copy = column![
            text(note.display_title())
                .font(serif())
                .size(18.4)
                .wrapping(iced::widget::text::Wrapping::WordOrGlyph)
        ]
        .spacing(5.6)
        .width(Fill);
        let excerpt = note.excerpt(220);
        if !excerpt.is_empty() {
            copy = copy.push(
                text(design::clamp_lines(
                    &excerpt,
                    13.6,
                    20.4,
                    sans(font::Weight::Normal),
                    copy_width,
                    2,
                ))
                .size(13.6)
                .line_height(1.5)
                .color(p.muted),
            );
        }
        column![
            space().height(12),
            rule(p),
            space().height(20.8),
            row![
                text("A thought worth revisiting")
                    .font(serif())
                    .size(20)
                    .width(Fill),
                text(journal::short_date(&note.journal_date))
                    .size(11.8)
                    .color(p.faint)
            ]
            .align_y(Center),
            space().height(16),
            button(
                row![
                    note_icon(p, &icons::PEN, 19.2),
                    copy,
                    container(text("Open note").size(12.8))
                        .padding([7, 16])
                        .style(move |_| container::Style {
                            border: Border {
                                color: p.rule,
                                width: 1.0,
                                radius: 32.0.into(),
                            },
                            ..Default::default()
                        }),
                ]
                .spacing(16)
                .align_y(Center),
            )
            .padding(16)
            .width(Fill)
            .on_press(Message::Journal(JournalMsg::Open(note.id.clone())))
            .style(move |_, status| button::Style {
                background: Some(
                    if matches!(status, button::Status::Hovered) {
                        p.hover
                    } else {
                        p.soft
                    }
                    .into(),
                ),
                text_color: p.ink,
                border: Border {
                    color: p.rule,
                    width: 1.0,
                    radius: 9.6.into(),
                },
                ..Default::default()
            }),
        ]
        .into()
    }

    fn author_label(&self) -> String {
        self.account
            .session
            .as_ref()
            .map(|s| s.user.name.trim().to_string())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| "You".into())
    }

    fn source_line<'a>(
        &self,
        source: Option<&NoteSource>,
        verb: &str,
        time: i64,
        link: Option<Message>,
    ) -> Element<'a, Message> {
        let p = self.p();
        let small = |s: String| text(s).size(12).color(p.muted);
        let mut line = row![
            row![
                icon(&icons::USER, p.ink, 10.),
                text(self.author_label())
                    .size(12)
                    .font(sans(font::Weight::Semibold))
            ]
            .spacing(4)
            .align_y(Center),
            small(verb.to_lowercase()),
        ]
        .spacing(6)
        .align_y(Center);
        match (source, link) {
            (Some(source), Some(link)) => {
                let glyph = if source.kind == store::SourceKind::Guide {
                    &icons::FEATHER
                } else {
                    &icons::BOOK_OPEN
                };
                line = line.push(small("from".into())).push(
                    button(
                        column![
                            row![
                                icon(glyph, p.ink, 10.),
                                text(source.label.clone())
                                    .size(12)
                                    .font(sans(font::Weight::Semibold))
                                    .color(p.ink)
                            ]
                            .spacing(4)
                            .align_y(Center),
                            container(space().height(1).width(Fill)).style(move |_| {
                                container::Style {
                                    background: Some(design::rule_strong(p).into()),
                                    ..Default::default()
                                }
                            }),
                        ]
                        .spacing(1)
                        .width(Length::Shrink),
                    )
                    .padding(0)
                    .on_press(link)
                    .style(|_, _| button::Style::default()),
                );
            }
            _ => {
                line = line.push(
                    text("a personal note (no reading source)")
                        .size(12)
                        .font(iced::Font {
                            style: font::Style::Italic,
                            ..sans(font::Weight::Normal)
                        })
                        .color(p.muted),
                );
            }
        }
        line.push(text("·").size(12).color(p.muted))
            .push(small(clock(time)))
            .wrap()
            .vertical_spacing(4)
            .into()
    }

    fn entry_parts<'a>(&'a self, entry: &'a Entry) -> EntryParts<'a> {
        match entry {
            Entry::Note(n) => {
                let reading = n.reading_at.is_some();
                let excerpt = n.excerpt(220);
                let by_reading = reading && !n.has_reflection();
                EntryParts {
                    glyph: if reading {
                        &icons::BOOK_OPEN
                    } else {
                        &icons::LIGHTBULB
                    },
                    title: if by_reading {
                        format!(
                            "Read {}",
                            n.source
                                .as_ref()
                                .map(|s| s.label.as_str())
                                .unwrap_or("a passage")
                        )
                    } else {
                        n.display_title()
                    },
                    excerpt,
                    logged: reading && !by_reading,
                    source: n.source.as_ref(),
                    verb: if reading { "Logged" } else { "Wrote" },
                    on_press: Message::Journal(JournalMsg::Open(n.id.clone())),
                    time: n.created,
                    status: self.journal.statuses.get(&n.id).cloned(),
                }
            }
            Entry::Reading(r) => EntryParts {
                glyph: &icons::BOOK_OPEN,
                title: format!("Read {}", r.source.label),
                excerpt: String::new(),
                logged: false,
                source: Some(&r.source),
                verb: "Logged",
                on_press: Message::Journal(JournalMsg::OpenSource(r.source.clone())),
                time: r.read_at,
                status: None,
            },
            Entry::Verse(v) => EntryParts {
                glyph: &icons::NOTE_STICKY,
                title: v.reference.clone(),
                excerpt: v.note.clone(),
                logged: false,
                source: None,
                verb: "Noted",
                on_press: Message::Navigate(v.location.clone(), Some(v.verse)),
                time: v.updated,
                status: None,
            },
        }
    }

    fn source_link(&self, entry: &Entry) -> Option<Message> {
        match entry {
            Entry::Note(Note {
                source: Some(source),
                ..
            }) => Some(Message::Journal(JournalMsg::OpenSource(source.clone()))),
            Entry::Reading(r) => Some(Message::Journal(JournalMsg::OpenSource(r.source.clone()))),
            _ => None,
        }
    }

    fn entry_row<'a>(&'a self, entry: &'a Entry, width: f32) -> Element<'a, Message> {
        let p = self.p();
        if let Entry::Reading(r) = entry {
            return self.reading_row(r, true);
        }
        if let Entry::Verse(v) = entry {
            return self.journal_verse_row(v, true);
        }
        let parts = self.entry_parts(entry);
        let copy_width = width - 2.0 * 16.0 - 48.0 - 16.0;
        let mut copy = column![
            text(design::clamp_lines(
                &parts.title,
                19.2,
                26.4,
                serif(),
                copy_width - if parts.status.is_some() { 90.0 } else { 0.0 },
                2,
            ))
            .font(serif())
            .size(19.2)
            .line_height(iced::widget::text::LineHeight::Absolute(26.4.into()))
        ]
        .width(Fill);
        if parts.logged {
            copy = copy.push(space().height(2)).push(
                text("Reading logged")
                    .size(12)
                    .font(sans(font::Weight::Semibold))
                    .color(p.accent),
            );
        }
        if !parts.excerpt.is_empty() {
            copy = copy.push(space().height(5.6)).push(
                text(design::clamp_lines(
                    &parts.excerpt,
                    14.08,
                    21.12,
                    sans(font::Weight::Normal),
                    copy_width,
                    2,
                ))
                .size(14.08)
                .line_height(iced::widget::text::LineHeight::Absolute(21.12.into()))
                .color(p.muted),
            );
        }
        let mut head = row![note_icon(p, parts.glyph, 16.), copy]
            .spacing(16)
            .align_y(Center);
        if let Some(status) = &parts.status {
            head = head.push(status_tag(p, status));
        }
        let source = self.source_line(
            parts.source,
            parts.verb,
            parts.time,
            self.source_link(entry),
        );
        let selected =
            matches!((entry, &self.journal.open), (Entry::Note(n), Some(o)) if o.note.id == n.id);
        let body = column![
            head,
            container(source).padding(Padding::ZERO.top(6).left(64))
        ];
        button(body)
            .padding([19.2, 16.0])
            .width(Fill)
            .on_press(parts.on_press)
            .style(move |_, status| button::Style {
                background: if selected {
                    Some(p.note.into())
                } else if matches!(status, button::Status::Hovered) {
                    Some(p.soft.into())
                } else {
                    None
                },
                text_color: p.ink,
                ..Default::default()
            })
            .into()
    }

    fn entry_card<'a>(&'a self, entry: &'a Entry, width: f32) -> Element<'a, Message> {
        let p = self.p();
        if let Entry::Reading(r) = entry {
            return self.reading_row(r, false);
        }
        if let Entry::Verse(v) = entry {
            return self.journal_verse_row(v, false);
        }
        let parts = self.entry_parts(entry);
        let selected =
            matches!((entry, &self.journal.open), (Entry::Note(n), Some(o)) if o.note.id == n.id);
        let copy_width = width - 2.0 * 17.0 - 14.0 - 8.0;
        let mut copy = column![
            text(design::clamp_lines(
                &parts.title,
                17.92,
                24.64,
                serif(),
                copy_width - if parts.status.is_some() { 80.0 } else { 0.0 },
                2,
            ))
            .font(serif())
            .size(17.92)
            .line_height(iced::widget::text::LineHeight::Absolute(24.64.into()))
        ]
        .width(Fill);
        if parts.logged {
            copy = copy.push(space().height(2)).push(
                text("Reading logged")
                    .size(12)
                    .font(sans(font::Weight::Semibold))
                    .color(p.accent),
            );
        }
        if !parts.excerpt.is_empty() {
            copy = copy.push(space().height(2)).push(
                text(design::clamp_lines(
                    &parts.excerpt,
                    12.0,
                    20.0,
                    sans(font::Weight::Normal),
                    copy_width,
                    2,
                ))
                .size(12)
                .line_height(iced::widget::text::LineHeight::Absolute(20.0.into()))
                .color(p.muted),
            );
        }
        let mut head = row![
            container(icon(parts.glyph, p.ink, 14.))
                .center_x(14)
                .padding(Padding::ZERO.top(5)),
            copy
        ]
        .spacing(8);
        if let Some(status) = &parts.status {
            head = head.push(status_tag(p, status));
        }
        let source = self.source_line(
            parts.source,
            parts.verb,
            parts.time,
            self.source_link(entry),
        );
        button(column![
            head,
            container(source).padding(Padding::ZERO.top(6).left(20))
        ])
        .padding([12, 16])
        .width(Fill)
        .on_press(parts.on_press)
        .style(move |_, status| button::Style {
            background: Some(
                if selected {
                    p.note
                } else if matches!(status, button::Status::Hovered) {
                    p.hover
                } else {
                    p.card
                }
                .into(),
            ),
            text_color: p.ink,
            border: Border {
                color: p.rule,
                width: 1.0,
                radius: 16.0.into(),
            },
            shadow: if selected || matches!(status, button::Status::Hovered) {
                design::soft_shadow(p)
            } else {
                iced::Shadow::default()
            },
            ..Default::default()
        })
        .into()
    }

    fn reading_row<'a>(&'a self, r: &'a store::Reading, row_style: bool) -> Element<'a, Message> {
        let p = self.p();
        let marked = r.origin == "chapter_mark" || r.origin == "legacy";
        let copy = column![
            row![
                icon(&icons::BOOK, p.accent, 14.),
                text("Reading").size(14).font(sans(font::Weight::Bold)),
                column![
                    text(r.source.label.clone())
                        .size(14)
                        .font(sans(font::Weight::Bold)),
                    container(space().height(1).width(Fill)).style(move |_| container::Style {
                        background: Some(p.ink.into()),
                        ..Default::default()
                    }),
                ]
                .spacing(1)
                .width(Length::Shrink),
            ]
            .spacing(8)
            .align_y(Center),
            text(format!(
                "{} at {}",
                if marked {
                    "Chapter marked read"
                } else {
                    "Logged"
                },
                clock(r.read_at)
            ))
            .size(12)
            .color(p.muted),
        ]
        .spacing(2)
        .width(Fill);
        let line = row![
            copy,
            button(icon(&icons::TRASH, p.faint, 11.))
                .padding(6)
                .on_press(Message::Journal(JournalMsg::DeleteReading(r.id.clone())))
                .style(design::circle(p)),
        ]
        .align_y(Center);
        let link = button(line)
            .width(Fill)
            .on_press(Message::Journal(JournalMsg::OpenSource(r.source.clone())));
        if row_style {
            link.padding([19.2, 16.0])
                .style(move |_, status| button::Style {
                    background: matches!(status, button::Status::Hovered).then(|| p.soft.into()),
                    text_color: p.ink,
                    ..Default::default()
                })
                .into()
        } else {
            link.padding([12, 16])
                .style(move |_, status| button::Style {
                    background: Some(
                        if matches!(status, button::Status::Hovered) {
                            p.hover
                        } else {
                            p.card
                        }
                        .into(),
                    ),
                    text_color: p.ink,
                    border: Border {
                        color: p.rule,
                        width: 1.0,
                        radius: 16.0.into(),
                    },
                    ..Default::default()
                })
                .into()
        }
    }

    fn journal_verse_row<'a>(
        &'a self,
        v: &'a store::StudyEntry,
        row_style: bool,
    ) -> Element<'a, Message> {
        let p = self.p();
        let source = NoteSource::scripture(&v.reference, &v.location, Some((v.verse, v.verse)));
        let body: String = v.note.chars().take(600).collect();
        let content = column![
            text("VERSE NOTE · READ-ONLY HERE")
                .size(12)
                .font(sans(font::Weight::Bold))
                .color(p.faint),
            text(body).font(serif()).size(15.7).line_height(1.625),
            self.source_line(
                Some(&source),
                "Noted",
                v.updated,
                Some(Message::Navigate(v.location.clone(), Some(v.verse))),
            ),
        ]
        .spacing(6);
        container(content)
            .padding(if row_style {
                [19.2, 16.0]
            } else {
                [12.0, 16.0]
            })
            .width(Fill)
            .style(move |_| container::Style {
                background: (!row_style).then(|| p.card.into()),
                border: if row_style {
                    Border::default()
                } else {
                    Border {
                        color: p.rule,
                        width: 1.0,
                        radius: 16.0.into(),
                    }
                },
                ..Default::default()
            })
            .into()
    }
}
