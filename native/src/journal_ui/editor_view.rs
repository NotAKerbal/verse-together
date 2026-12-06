use super::{
    Composer, DateField, JournalMsg, OpenNote, PHONE_BELOW, ReadingEdit, ReadingTarget,
    chapter_source, clock, short_day_heading,
};
use crate::date_picker;
use crate::design::{self, Colors, icon, sans, serif};
use crate::icons;
use crate::md_editor;
use crate::store::{self, Note};
use crate::{App, Message};
use iced::widget::{button, column, container, pin, row, space, stack, text, text_input};
use iced::{Alignment::Center, Border, Color, Element, Fill, Length, Padding, font};

impl App {
    fn reading_chip<'a>(
        &'a self,
        target: ReadingTarget,
        note: &'a Note,
        enabled: bool,
    ) -> Option<Element<'a, Message>> {
        let p = self.p();
        let logged = note.reading_at.is_some() && note.source.is_some();
        if !logged && self.reading_choices(note.source.as_ref()).is_empty() {
            return None;
        }
        let label = match (&note.source, logged) {
            (Some(source), true) => format!("Read {}", source.label),
            _ => "Log reading".to_string(),
        };
        let mut inside = row![
            icon(
                if logged {
                    &icons::BOOK_OPEN
                } else {
                    &icons::PLUS
                },
                if logged { p.ink } else { p.muted },
                12.
            ),
            text(label)
                .size(12)
                .font(sans(font::Weight::Semibold))
                .color(if logged { p.ink } else { p.muted })
                .wrapping(iced::widget::text::Wrapping::None),
        ]
        .spacing(8)
        .align_y(Center);
        if logged {
            inside = inside.push(icon(&icons::CHEVRON_DOWN, p.ink, 10.));
        }
        let chip = button(container(inside).center_y(36))
            .padding([0, 14])
            .height(36)
            .on_press_maybe(enabled.then_some(Message::Journal(JournalMsg::Reading(target))))
            .style(move |_, status| button::Style {
                background: if matches!(status, button::Status::Hovered) {
                    Some(p.hover.into())
                } else if logged {
                    Some(p.note.into())
                } else {
                    None
                },
                text_color: p.ink,
                border: Border {
                    color: if logged { p.accent } else { Color::TRANSPARENT },
                    width: if logged { 1.0 } else { 0.0 },
                    radius: 999.0.into(),
                },
                ..Default::default()
            });
        let chip: Element<'_, Message> = if logged {
            chip.into()
        } else {
            stack![chip, design::dashed_outline(p.rule, 18.0)]
                .width(Length::Shrink)
                .into()
        };
        let editor = self
            .journal
            .reading
            .as_ref()
            .filter(|r| r.target == target)
            .map(|r| self.reading_editor(r, note));
        Some(
            crate::popup::popup(chip, editor)
                .on_dismiss(Message::Journal(JournalMsg::ReadingCancel))
                .placement(crate::popup::Placement {
                    gap: 8.0,
                    margin: 16.0,
                    clearance: 0.0,
                    right: false,
                    escape: crate::popup::Escape::Hold,
                    capture_outside: false,
                })
                .into(),
        )
    }

    fn reading_editor<'a>(&'a self, edit: &'a ReadingEdit, note: &'a Note) -> Element<'a, Message> {
        let p = self.p();
        let msg = |m: JournalMsg| Message::Journal(m);
        let small_label = |s: &'static str| text(s).size(12).font(sans(font::Weight::Semibold));
        let field = |value: &str, on: fn(String) -> JournalMsg, placeholder: &str| {
            text_input(placeholder, value)
                .on_input(move |v| Message::Journal(on(v)))
                .on_submit(Message::Journal(JournalMsg::ReadingSave))
                .size(14)
                .padding([7, 8])
                .style(move |_, status| text_input::Style {
                    background: Color::TRANSPARENT.into(),
                    border: Border {
                        color: if matches!(status, text_input::Status::Focused { .. }) {
                            p.accent
                        } else {
                            p.rule
                        },
                        width: 1.0,
                        radius: 8.0.into(),
                    },
                    icon: p.muted,
                    placeholder: p.faint,
                    value: p.ink,
                    selection: p.primary,
                })
        };
        let whole = chapter_source(&edit.choices[edit.chosen]);
        let scripture = whole.kind == store::SourceKind::Scripture && whole.location().is_some();
        let mut panel = column![
            text(if edit.editing {
                "Edit reading"
            } else {
                "Log reading"
            })
            .size(14)
            .font(sans(font::Weight::Bold))
        ]
        .spacing(16);
        if edit.choices.len() > 1 {
            let mut choices = column![
                text("Passage or guide")
                    .size(12)
                    .font(sans(font::Weight::Semibold))
                    .color(p.muted)
            ]
            .spacing(4);
            for (i, choice) in edit.choices.iter().enumerate() {
                choices = choices.push(
                    iced::widget::radio(chapter_source(choice).label, i, Some(edit.chosen), |i| {
                        Message::Journal(JournalMsg::ReadingChoose(i))
                    })
                    .size(14)
                    .text_size(14)
                    .spacing(8),
                );
            }
            panel = panel.push(choices);
        } else {
            panel = panel.push(
                text(whole.label.clone())
                    .size(14)
                    .font(sans(font::Weight::Semibold)),
            );
        }
        if scripture {
            let segment = |label: &'static str, chosen: bool, part: bool| {
                button(
                    container(text(label).size(12.5))
                        .center_x(Fill)
                        .center_y(33.6),
                )
                .padding(0)
                .height(33.6)
                .width(Fill)
                .on_press(msg(JournalMsg::ReadingPart(part)))
                .style(move |theme, status| button::Style {
                    border: Border {
                        radius: 999.0.into(),
                        ..Default::default()
                    },
                    ..design::segment(p, chosen)(theme, status)
                })
            };
            let mut range = column![
                container(
                    row![
                        segment("Whole chapter", !edit.part, false),
                        segment("Verses", edit.part, true)
                    ]
                    .spacing(4)
                )
                .padding(3.2)
                .style(move |_| container::Style {
                    background: Some(p.card.into()),
                    border: Border {
                        color: p.rule,
                        width: 1.0,
                        radius: 999.0.into(),
                    },
                    ..Default::default()
                })
            ]
            .spacing(12);
            if edit.part {
                range = range.push(
                    row![
                        column![
                            small_label("First verse"),
                            field(&edit.start, JournalMsg::ReadingStart, "1")
                        ]
                        .spacing(4)
                        .width(Fill),
                        column![
                            small_label("Last verse"),
                            field(&edit.end, JournalMsg::ReadingEnd, "1")
                        ]
                        .spacing(4)
                        .width(Fill),
                    ]
                    .spacing(8),
                );
            }
            panel = panel.push(range);
        }
        panel = panel.push(
            column![
                small_label("Read on"),
                self.journal_date_field(
                    DateField::ReadOn,
                    field(&edit.date, JournalMsg::ReadingDate, "mm/dd/yyyy")
                        .id("journal-read-on")
                        .padding(Padding {
                            top: 7.0,
                            right: 38.0,
                            bottom: 7.0,
                            left: 8.0,
                        }),
                    Length::Fill,
                )
            ]
            .spacing(4),
        );
        if let Some(error) = &edit.error {
            panel = panel.push(
                text(error.clone())
                    .size(12)
                    .font(sans(font::Weight::Semibold))
                    .color(p.accent),
            );
        }
        let can_remove = match edit.target {
            ReadingTarget::Note => self
                .journal
                .open
                .as_ref()
                .is_some_and(|o| !o.body.text().trim().is_empty()),
            ReadingTarget::Composer => true,
        };
        let mut actions = row![].spacing(8).align_y(Center);
        if edit.editing {
            actions = actions.push(
                button(
                    text("Remove reading")
                        .size(12)
                        .font(sans(font::Weight::Semibold)),
                )
                .padding([9, 8])
                .on_press_maybe(can_remove.then_some(msg(JournalMsg::ReadingRemove)))
                .style(design::link(p.accent)),
            );
        }
        actions = actions
            .push(space::horizontal())
            .push(
                button(text("Cancel").size(12).font(sans(font::Weight::Semibold)))
                    .padding([9, 12])
                    .on_press(msg(JournalMsg::ReadingCancel))
                    .style(design::outlined(p, 999.0)),
            )
            .push(
                button(
                    text(if edit.editing {
                        "Save reading"
                    } else {
                        "Log reading"
                    })
                    .size(12)
                    .font(sans(font::Weight::Semibold)),
                )
                .padding([9, 12])
                .on_press(msg(JournalMsg::ReadingSave))
                .style(design::active(p)),
            );
        panel = panel.push(actions);
        if edit.editing && !can_remove {
            panel = panel.push(
                text("Add a note before removing the reading, or delete the entry.")
                    .size(12)
                    .color(p.muted),
            );
        }
        let _ = note;
        container(panel)
            .padding(16)
            .width(352)
            .style(move |_| container::Style {
                background: Some(p.card.into()),
                text_color: Some(p.ink),
                border: Border {
                    color: p.rule,
                    width: 1.0,
                    radius: 16.0.into(),
                },
                shadow: design::soft_shadow(p),
                ..Default::default()
            })
            .into()
    }

    pub(super) fn composer_card<'a>(&'a self, c: &'a Composer, width: f32) -> Element<'a, Message> {
        let p = self.p();
        let msg = |m: JournalMsg| Message::Journal(m);
        let mut panel = column![].spacing(12);
        if let Some(prompt) = &c.draft.prompt {
            panel = panel.push(
                container(text(prompt.clone()).font(serif()).size(18).color(p.muted))
                    .padding(Padding::ZERO.bottom(4)),
            );
        }
        panel = panel.push(
            row![
                text("New entry").font(serif()).size(16).width(Fill),
                button(text("Close").size(14).font(sans(font::Weight::Semibold)))
                    .padding([8, 16])
                    .on_press(msg(JournalMsg::CloseComposer))
                    .style(design::outlined(p, 999.0)),
            ]
            .align_y(Center),
        );
        let mut chips = row![].spacing(12).align_y(Center);
        let mut any_chip = false;
        if let Some(chip) = self.reading_chip(ReadingTarget::Composer, &c.draft.note, true) {
            chips = chips.push(chip);
            any_chip = true;
        }
        if let Some(source) = &c.draft.note.source
            && c.draft.note.reading_at.is_none()
        {
            chips = chips.push(
                text(format!("Linked to {}", source.label))
                    .size(12)
                    .color(p.muted),
            );
            any_chip = true;
        }
        if any_chip {
            panel = panel.push(chips);
        }
        let placeholder = if c.draft.note.reading_at.is_some() {
            "Add a note (optional)…"
        } else {
            "Write a note…"
        };
        let editor = md_editor::md_editor(&c.draft.body, self.editor_palette(), |a| {
            Message::Journal(JournalMsg::ComposerBody(a))
        })
        .id("journal-composer")
        .on_undo(msg(JournalMsg::ComposerUndo))
        .on_redo(msg(JournalMsg::ComposerRedo))
        .on_link(Message::NoteLink)
        .placeholder(placeholder)
        .on_focus(|f| Message::Journal(JournalMsg::ComposerFocus(f)))
        .grow(192.0);
        let focused = c.focused;
        panel = panel.push(
            container(editor)
                .padding([8, 12])
                .width(Fill)
                .style(move |_| container::Style {
                    border: Border {
                        color: if focused { p.accent } else { p.rule },
                        width: 1.0,
                        radius: 16.0.into(),
                    },
                    ..Default::default()
                }),
        );
        if let Some(problem) = &c.problem {
            panel = panel.push(
                text(problem.clone())
                    .size(14)
                    .font(sans(font::Weight::Semibold))
                    .color(p.accent),
            );
        }
        let day = column![
            text("Day").size(14).font(sans(font::Weight::Semibold)),
            self.journal_date_field(
                DateField::Day,
                text_input("mm/dd/yyyy", &c.day)
                    .id("journal-entry-day")
                    .on_input(|v| Message::Journal(JournalMsg::ComposerDay(v)))
                    .on_submit(msg(JournalMsg::SaveEntry))
                    .size(14)
                    .padding(Padding {
                        top: 7.0,
                        right: 38.0,
                        bottom: 7.0,
                        left: 10.0,
                    })
                    .width(146)
                    .style(move |_, status| text_input::Style {
                        background: Color::TRANSPARENT.into(),
                        border: Border {
                            color: if matches!(status, text_input::Status::Focused { .. }) {
                                p.accent
                            } else {
                                p.rule
                            },
                            width: 1.0,
                            radius: 8.0.into(),
                        },
                        icon: p.muted,
                        placeholder: p.faint,
                        value: p.ink,
                        selection: p.primary,
                    }),
                Length::Fixed(146.0),
            ),
        ]
        .spacing(4);
        let save = button(
            container(text("Save entry").size(14).font(sans(font::Weight::Bold))).center_y(36),
        )
        .padding([0, 16])
        .height(36)
        .on_press(msg(JournalMsg::SaveEntry))
        .style(design::active(p));
        panel = panel.push(
            row![day, space::horizontal(), save]
                .align_y(iced::Alignment::End)
                .spacing(12),
        );
        let _ = width;
        column![
            container(panel)
                .padding(16)
                .width(Fill)
                .style(move |_| container::Style {
                    background: Some(p.card.into()),
                    text_color: Some(p.ink),
                    border: Border {
                        color: p.rule,
                        width: 1.0,
                        radius: 9.6.into(),
                    },
                    ..Default::default()
                }),
        ]
        .push(
            container(
                text("Closing keeps what you wrote here until you save it.")
                    .size(12)
                    .color(p.muted),
            )
            .padding(Padding::ZERO.top(8)),
        )
        .into()
    }

    fn journal_date_field<'a>(
        &'a self,
        field: DateField,
        input: iced::widget::TextInput<'a, Message>,
        width: Length,
    ) -> Element<'a, Message> {
        let p = self.p();
        let msg = |m: JournalMsg| Message::Journal(m);
        let open = self.journal.date.filter(|d| d.field == field);
        let anchor = date_picker::with_toggle(
            p,
            input,
            open.is_some(),
            msg(JournalMsg::DateOpen(field)),
            width,
        );
        let panel = open.map(|d| {
            let chosen = self
                .date_field_value(field)
                .and_then(|v| date_picker::parse_typed_date(&v))
                .and_then(|k| chrono::NaiveDate::parse_from_str(&k, "%Y-%m-%d").ok());
            self.date_calendar(
                &d.calendar,
                chosen,
                None,
                field == DateField::ReadOn,
                move |key| Message::Journal(JournalMsg::DatePick(field, key)),
                |by| Message::Journal(JournalMsg::DateMonth(by)),
            )
        });
        crate::popup::popup(anchor, panel)
            .on_dismiss(msg(JournalMsg::DateClose))
            .on_open(msg(JournalMsg::DateOpen(field)))
            .on_key(date_picker::calendar_keys(
                |by| Message::Journal(JournalMsg::DateStep(by)),
                |by| Message::Journal(JournalMsg::DateMonth(by)),
                msg(JournalMsg::DateEnter),
            ))
            .placement(crate::popup::Placement {
                escape: crate::popup::Escape::Hold,
                capture_outside: true,
                ..Default::default()
            })
            .into()
    }

    fn editor_palette(&self) -> md_editor::Palette {
        let p = self.p();
        md_editor::Palette {
            ink: p.ink,
            soft: p.faint,
            rubric: p.accent,
            quote: p.accent,
            rule_strong: design::rule_strong(p),
            code: p.hover,
            selection: p.primary,
        }
    }

    pub(super) fn note_card<'a>(
        &'a self,
        open: &'a OpenNote,
        p: Colors,
        interactive: bool,
        width: f32,
    ) -> Element<'a, Message> {
        let msg = |m: JournalMsg| interactive.then_some(Message::Journal(m));
        let read_only = open.read_only();
        let note = &open.note;
        let created_day = store::local_date(note.created);
        let when = if created_day == note.journal_date {
            clock(note.created)
        } else {
            format!(
                "Written {}, {}",
                short_day_heading(&created_day),
                clock(note.created)
            )
        };
        let time_line = text(when.to_uppercase())
            .size(12)
            .font(sans(font::Weight::Bold))
            .color(p.accent);
        let logged = note.reading_at.is_some() && note.source.is_some();
        let mut meta = row![].spacing(8).align_y(Center);
        if (!read_only || logged)
            && let Some(chip) =
                self.reading_chip(ReadingTarget::Note, note, interactive && !read_only)
        {
            meta = meta.push(chip);
        }
        match &note.source {
            Some(source) if logged => {
                meta = meta.push(
                    button(
                        container(icon(&icons::ARROW_RIGHT, p.muted, 14.))
                            .center_x(36)
                            .center_y(36),
                    )
                    .padding(0)
                    .on_press_maybe(msg(JournalMsg::OpenSource(source.clone())))
                    .style(design::circle(p)),
                );
            }
            Some(source) => {
                let glyph = if source.kind == store::SourceKind::Guide {
                    &icons::FEATHER
                } else {
                    &icons::BOOK_OPEN
                };
                meta = meta.push(
                    row![
                        text("From").size(12).color(p.muted),
                        button(
                            column![
                                row![
                                    icon(glyph, p.ink, 10.),
                                    text(source.label.clone())
                                        .size(12)
                                        .font(sans(font::Weight::Semibold))
                                        .color(p.ink)
                                ]
                                .spacing(6)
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
                        .on_press_maybe(msg(JournalMsg::OpenSource(source.clone())))
                        .style(|_, _| button::Style::default()),
                    ]
                    .spacing(6)
                    .align_y(Center),
                );
            }
            None => {
                meta = meta.push(
                    text("Personal note")
                        .size(12)
                        .font(iced::Font {
                            style: font::Style::Italic,
                            ..sans(font::Weight::Normal)
                        })
                        .color(p.muted),
                );
            }
        }
        let mut left = column![container(time_line).padding(Padding::ZERO.top(2))]
            .spacing(6)
            .width(Fill);
        left = left.push(meta.wrap().vertical_spacing(4));
        let touch = self.window_width < PHONE_BELOW;
        let close_size = if touch { 44.0 } else { 36.0 };
        let close = button(
            container(icon(&icons::XMARK, p.muted, 16.))
                .center_x(close_size)
                .center_y(close_size),
        )
        .padding(0)
        .on_press_maybe(msg(JournalMsg::Close))
        .style(design::circle(p));
        let inner = (width - 42.0).max(120.0);
        let mut header = column![
            stack![
                container(left).padding(Padding::ZERO.right(36)),
                pin(close).x(inner - close_size + 8.0).y(-8.0),
            ]
            .width(Fill)
        ]
        .spacing(6);
        if read_only {
            header = header.push(
                container(
                    text(if open.status == "published" {
                        "Published · read-only"
                    } else {
                        "Archived · read-only"
                    })
                    .size(12)
                    .font(sans(font::Weight::Bold)),
                )
                .padding([4, 12])
                .style(move |_| iced::widget::container::Style {
                    background: Some(p.mint.into()),
                    text_color: Some(p.ink),
                    border: Border {
                        color: p.rule,
                        width: 1.0,
                        radius: 999.0.into(),
                    },
                    ..Default::default()
                }),
            );
        }
        let mut editor = md_editor::md_editor(&open.body, self.editor_palette(), |a| {
            Message::Journal(JournalMsg::Body(a))
        })
        .id("journal-body")
        .on_undo(Message::Journal(JournalMsg::Undo))
        .on_redo(Message::Journal(JournalMsg::Redo))
        .on_link(Message::NoteLink)
        .read_only(read_only);
        if !read_only {
            editor = editor.placeholder(if note.reading_at.is_some() {
                "Add a note (optional)…"
            } else {
                "Write a note…"
            });
        }
        let body: Element<'_, Message> = if read_only && open.body.text().trim().is_empty() {
            container(text("This note is empty.").size(14).color(p.muted))
                .height(Fill)
                .into()
        } else {
            container(editor).height(Fill).into()
        };
        let mut content = column![header, body].spacing(12);
        if open.confirm_delete && open.can_delete() {
            let logs = note.reading_at.is_some();
            content = content.push(
                container(
                    column![
                        text("Delete this note?")
                            .size(14)
                            .font(sans(font::Weight::Semibold)),
                        text(if logs {
                            "It and its reading will be removed from your notes, calendar and reading history. Chapters you marked read stay read. This can't be undone."
                        } else {
                            "It will be removed from your notes and calendar. This can't be undone."
                        })
                        .size(12)
                        .color(p.muted),
                        row![
                            button(
                                container(
                                    text("Delete note")
                                        .size(12)
                                        .font(sans(font::Weight::Bold))
                                )
                                .center_y(32)
                            )
                            .padding([0, 12])
                            .height(32)
                            .on_press_maybe(msg(JournalMsg::ConfirmDelete(true)))
                            .style(move |_, status| button::Style {
                                background: Some(
                                    design::fade(
                                        p.accent,
                                        if matches!(status, button::Status::Hovered) {
                                            0.9
                                        } else {
                                            1.0
                                        }
                                    )
                                    .into()
                                ),
                                text_color: p.paper,
                                border: Border {
                                    color: p.accent,
                                    width: 1.0,
                                    radius: 999.0.into(),
                                },
                                ..Default::default()
                            }),
                            button(
                                container(
                                    text("Cancel")
                                        .size(12)
                                        .font(sans(font::Weight::Semibold))
                                )
                                .center_y(32)
                            )
                            .padding([0, 12])
                            .height(32)
                            .on_press_maybe(msg(JournalMsg::ConfirmDelete(false)))
                            .style(design::outlined(p, 999.0)),
                        ]
                        .spacing(8),
                    ]
                    .spacing(8),
                )
                .padding(12)
                .width(Fill)
                .style(move |_| container::Style {
                    background: Some(p.card.into()),
                    border: Border {
                        color: p.rule,
                        width: 1.0,
                        radius: 16.0.into(),
                    },
                    ..Default::default()
                }),
            );
        } else if !(read_only && !open.can_delete()) {
            let state: Element<'_, Message> = if read_only {
                space().into()
            } else if open.dirty {
                text("Unsaved changes").size(12).color(p.faint).into()
            } else if let Some(at) = open.saved_at {
                text(format!("Saved at {}", clock(at)))
                    .size(12)
                    .color(p.faint)
                    .into()
            } else {
                space().into()
            };
            let mut footer = row![container(state).width(Fill)].align_y(iced::Alignment::Start);
            if open.can_delete() {
                footer = footer.push(
                    button(
                        container(
                            row![
                                icon(&icons::TRASH, p.ink, 12.),
                                text("Delete note")
                                    .size(if touch { 14 } else { 12 })
                                    .font(sans(font::Weight::Semibold))
                            ]
                            .spacing(6)
                            .align_y(Center),
                        )
                        .center_y(if touch { 44 } else { 32 }),
                    )
                    .padding([0, if touch { 16 } else { 12 }])
                    .height(if touch { 44 } else { 32 })
                    .on_press_maybe(msg(JournalMsg::Delete))
                    .style(design::outlined(p, 999.0)),
                );
            }
            content = content.push(footer);
        }
        container(content)
            .padding(21)
            .width(Fill)
            .height(Fill)
            .style(design::card(p, 12.0))
            .into()
    }
}
