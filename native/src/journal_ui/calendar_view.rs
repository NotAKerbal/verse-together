use super::{GAP, JournalMsg, PHONE_BELOW, entries_view::rule};
use crate::design::{self, Colors, icon, sans, serif};
use crate::header::CONTENT_TOP;
use crate::icons;
use crate::journal::{self, WEEKDAYS};
use crate::store::{self, JournalGoals};
use crate::{App, Message};
use iced::widget::{
    button, column, container, image, mouse_area, opaque, pin, row, space, stack, text,
};
use iced::{Alignment::Center, Border, Color, Element, Fill, Length, Padding, font};
use std::sync::OnceLock;

pub(super) fn dawn() -> image::Handle {
    static ART: OnceLock<image::Handle> = OnceLock::new();
    ART.get_or_init(|| {
        image::Handle::from_bytes(&include_bytes!("../../../public/art/journal-dawn.webp")[..])
    })
    .clone()
}

impl App {
    pub(crate) fn journal_view(&self) -> Element<'_, Message> {
        if self.window_width < PHONE_BELOW {
            return self.journal_stages_view();
        }
        let p = self.p();
        let now = self.now;
        let t = self.journal.motion.value(now);
        let gutter = (self.window_width * 0.026).clamp(16.0, 32.0);
        let width = self.window_width - 2.0 * gutter;
        let height = (self.window_height - CONTENT_TOP - 32.0).max(320.0);
        let rail = if self.window_width >= 1280.0 {
            384.0
        } else {
            352.0
        };
        let main_x = rail + GAP;
        let main_w = (width - main_x).max(320.0);
        let mut layers = stack![].width(Fill).height(Fill);
        layers = layers.push(if t < 1.0 {
            Element::from(
                pin(container(self.calendar_card(p.faded(1.0 - t), t == 0.0))
                    .width(rail)
                    .height(height))
                .x(-12.0 * t),
            )
        } else {
            space().into()
        });
        layers = layers.push(match &self.journal.open {
            Some(open) => Element::from(
                pin(
                    container(self.note_card(open, p.faded(t), t == 1.0, main_w))
                        .width(main_w)
                        .height(height),
                )
                .x(main_x + 24.0 * (1.0 - t)),
            ),
            None => space().into(),
        });
        let chooser_x = main_x * (1.0 - t);
        let chooser_w = main_w + (rail - main_w) * t;
        layers = layers.push(
            pin(container(self.chooser_card(t > 0.5, chooser_w))
                .width(chooser_w)
                .height(height))
            .x(chooser_x),
        );
        let page = stack![container(layers).padding(Padding {
            top: CONTENT_TOP,
            right: gutter,
            bottom: 32.0,
            left: gutter,
        })]
        .width(Fill)
        .height(Fill);
        page.into()
    }

    fn journal_stages_view(&self) -> Element<'_, Message> {
        let p = self.p();
        let gutter = 24.0;
        let width = self.window_width - 2.0 * gutter;
        let back = |label: String, m: JournalMsg| {
            button(
                container(
                    row![
                        icon(&icons::CHEVRON_LEFT, p.ink, 14.),
                        text(label).size(14).font(sans(font::Weight::Bold))
                    ]
                    .spacing(6)
                    .align_y(Center),
                )
                .center_y(40),
            )
            .padding([0, 8])
            .height(40)
            .on_press(Message::Journal(m))
            .style(design::circle(p))
        };
        let page_padding = Padding {
            top: CONTENT_TOP,
            right: gutter,
            bottom: 32.0,
            left: gutter,
        };
        if let Some(open) = &self.journal.open {
            let height = self.window_height * 0.6;
            let note = container(self.note_card(open, p, true, width)).height(height);
            return container(
                column![
                    back(
                        journal::day_heading(&open.note.journal_date),
                        JournalMsg::Close
                    ),
                    note
                ]
                .spacing(12),
            )
            .padding(page_padding)
            .into();
        }
        let content: Element<'_, Message> = if self.journal.phone_day {
            column![
                container(back("Calendar".into(), JournalMsg::ShowCalendar)),
                self.chooser_content(false, width + 42.0),
            ]
            .spacing(12)
            .into()
        } else {
            let mut screen = column![
                self.invitation(),
                container(self.calendar_content(p, true, true)).style(design::card(p, 12.0)),
            ]
            .spacing(12);
            let today = store::today();
            if let Some(note) = journal::revisit(&self.journal.notes, &today) {
                screen = screen.push(self.revisit(note, width + 42.0));
            }
            screen.into()
        };
        self.scroll(container(content).padding(page_padding))
            .height(Fill)
            .into()
    }

    fn calendar_card(&self, p: Colors, interactive: bool) -> Element<'_, Message> {
        container(
            self.scroll(self.calendar_content(p, interactive, false))
                .height(Fill),
        )
        .width(Fill)
        .height(Fill)
        .style(design::card(p, 12.0))
        .into()
    }

    fn calendar_content(&self, p: Colors, interactive: bool, phone: bool) -> Element<'_, Message> {
        let day_height = if phone { 48.0 } else { 36.0 };
        let today = store::today();
        let month = &self.journal.month;
        let nav = |glyph: &'static icons::Icon, by: i32| {
            button(container(icon(glyph, p.ink, 13.)).center_x(36).center_y(36))
                .padding(0)
                .on_press_maybe(interactive.then_some(Message::Journal(JournalMsg::Month(by))))
                .style(design::outlined(p, 18.0))
        };
        let header = row![
            text(journal::month_heading(month))
                .font(serif())
                .size(18)
                .width(Fill),
            nav(&icons::CHEVRON_LEFT, -1),
            button(
                container(text("Today").size(14).font(sans(font::Weight::Semibold))).center_y(Fill)
            )
            .padding([0, 14])
            .height(36)
            .on_press_maybe(interactive.then_some(Message::Journal(JournalMsg::Today)))
            .style(design::outlined(p, 18.0)),
            nav(&icons::CHEVRON_RIGHT, 1),
        ]
        .spacing(6)
        .align_y(Center);
        let mut weekdays = row![].spacing(4);
        for day in WEEKDAYS {
            weekdays = weekdays.push(
                text(day)
                    .size(11)
                    .font(sans(font::Weight::Bold))
                    .color(p.faint)
                    .center()
                    .width(Fill),
            );
        }
        let counts = |day: &str| journal::day_entries(&self.journal.entries, day).len();
        let mut grid = column![].spacing(4);
        for week in journal::month_grid(month).chunks(7) {
            let mut line = row![].spacing(4);
            for cell in week {
                line = line.push(match cell {
                    None => Element::from(space().width(Fill).height(day_height)),
                    Some(day) => {
                        let selected = *day == self.journal.day;
                        let is_today = *day == today;
                        let has = counts(day) > 0;
                        let number = day[8..].trim_start_matches('0').to_string();
                        let dot = container(space().width(6).height(6)).style(move |_| {
                            container::Style {
                                background: has.then(|| p.primary.into()),
                                border: Border {
                                    color: if has { p.rule } else { Color::TRANSPARENT },
                                    width: if has { 1.0 } else { 0.0 },
                                    radius: 3.0.into(),
                                },
                                ..Default::default()
                            }
                        });
                        button(
                            container(
                                column![text(number).size(14).font(sans(font::Weight::Bold)), dot]
                                    .spacing(2)
                                    .align_x(Center),
                            )
                            .center_x(Fill)
                            .padding(Padding::ZERO.top(if phone { 12.0 } else { 6.0 })),
                        )
                        .padding(0)
                        .width(Fill)
                        .height(day_height)
                        .on_press_maybe(
                            interactive.then(|| Message::Journal(JournalMsg::Day(day.clone()))),
                        )
                        .style(move |_, status| button::Style {
                            background: if selected {
                                Some(p.ink.into())
                            } else if matches!(status, button::Status::Hovered) {
                                Some(p.hover.into())
                            } else {
                                None
                            },
                            text_color: if selected { p.paper } else { p.ink },
                            border: Border {
                                color: if selected {
                                    p.rule
                                } else if is_today {
                                    p.accent
                                } else {
                                    Color::TRANSPARENT
                                },
                                width: 2.0,
                                radius: 12.8.into(),
                            },
                            ..Default::default()
                        })
                        .into()
                    }
                });
            }
            grid = grid.push(line);
        }
        let calendar = column![header, weekdays, grid].spacing(6);
        let content = column![
            calendar,
            space().height(20),
            self.goals_section(p, &today, interactive),
        ];
        container(content)
            .padding(if phone { 16 } else { 20 })
            .into()
    }

    fn goals_section(&self, p: Colors, today: &str, interactive: bool) -> Element<'_, Message> {
        let progress = journal::progress(&self.journal.entries, today);
        let goals = self.journal_goals();
        let (start, end) = journal::goal_week(today);
        let section_rule = || {
            container(space().height(1).width(Fill)).style(move |_| container::Style {
                background: Some(p.rule.into()),
                ..Default::default()
            })
        };
        let goal_icon = |glyph: &'static icons::Icon| {
            container(icon(glyph, p.goal, 19.))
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
        };
        let bar = |count: usize, target: u32| {
            let fraction = (count as f32 / target.max(1) as f32).min(1.0);
            let filled = (fraction * 1000.0).round() as u16;
            let mut track = row![].width(Fill);
            if filled > 0 {
                track = track.push(
                    container(space().height(9))
                        .width(Length::FillPortion(filled))
                        .style(move |_| container::Style {
                            background: Some(p.goal.into()),
                            border: Border {
                                radius: 16.0.into(),
                                ..Default::default()
                            },
                            ..Default::default()
                        }),
                );
            }
            if filled < 1000 {
                track = track.push(space().width(Length::FillPortion(1000 - filled)).height(9));
            }
            container(track)
                .width(Fill)
                .height(9)
                .style(move |_| container::Style {
                    background: Some(p.rule.into()),
                    border: Border {
                        radius: 16.0.into(),
                        ..Default::default()
                    },
                    ..Default::default()
                })
        };
        let lh = |px: f32| iced::widget::text::LineHeight::Absolute(px.into());
        let goal = |glyph: &'static icons::Icon,
                    title: String,
                    count: usize,
                    target: u32,
                    hint: &'static str| {
            row![
                goal_icon(glyph),
                column![
                    text(title).font(serif()).size(16.32).line_height(lh(22.85)),
                    space().height(8),
                    row![
                        bar(count, target),
                        row![
                            text(count.to_string())
                                .size(12.8)
                                .font(sans(font::Weight::Semibold)),
                            text(format!(" / {target}")).size(12.8).color(p.muted),
                        ]
                    ]
                    .spacing(12.8)
                    .align_y(Center),
                    space().height(8),
                    text(hint).size(11.84).line_height(lh(17.76)).color(p.muted),
                ]
                .width(Fill),
            ]
            .spacing(16)
            .align_y(Center)
        };
        let plural = |n: u32, one: &str, many: &str| {
            if n == 1 {
                one.to_string()
            } else {
                many.to_string()
            }
        };
        let study_hint = if progress.study_days >= goals.study_days as usize {
            "Your weekly study goal is met. Keep a little light with you."
        } else {
            "A little time in scripture each day."
        };
        let reflect_hint = if progress.reflections >= goals.reflections as usize {
            "Your weekly reflection goal is met."
        } else {
            "Turn what you read into a note."
        };
        let edit = button(
            container(
                row![
                    icon(&icons::PEN, p.accent, 12.8),
                    text("Edit goals")
                        .size(12.48)
                        .font(sans(font::Weight::Semibold))
                ]
                .spacing(7.2)
                .align_y(Center),
            )
            .center_y(31.2),
        )
        .padding(0)
        .height(31.2)
        .on_press_maybe(interactive.then_some(Message::Journal(JournalMsg::EditGoals)))
        .style(design::link(p.accent));
        let weekly = column![
            row![
                text("Weekly goals")
                    .font(serif())
                    .size(20.8)
                    .line_height(lh(31.2))
                    .width(Fill),
                edit
            ]
            .align_y(Center),
            space().height(4),
            text(format!(
                "{} – {}",
                journal::short_date(&start),
                journal::short_date(&end)
            ))
            .size(12)
            .line_height(lh(18.0))
            .color(p.faint),
            space().height(26.4),
            goal(
                &icons::BOOK_OPEN,
                format!(
                    "Study {} {} a week",
                    goals.study_days,
                    plural(goals.study_days, "day", "days")
                ),
                progress.study_days,
                goals.study_days,
                study_hint
            ),
            space().height(26.4),
            goal(
                &icons::PEN,
                format!(
                    "Write {} {} a week",
                    goals.reflections,
                    plural(goals.reflections, "reflection", "reflections")
                ),
                progress.reflections,
                goals.reflections,
                reflect_hint
            ),
            space().height(10.4),
            container(if self.journal.goals_saved {
                Element::from(text("Weekly goals saved.").size(12).color(p.muted))
            } else {
                space().into()
            })
            .height(16),
        ];
        let month_days = progress.month_study_days;
        let month = column![
            row![
                text("This month")
                    .font(serif())
                    .size(20.8)
                    .line_height(lh(31.2))
                    .width(Fill),
                text(journal::month_heading(&journal::month_of(today)))
                    .size(11.52)
                    .color(p.faint)
            ]
            .align_y(Center),
            space().height(16),
            row![
                goal_icon(&icons::CALENDAR_DAYS),
                column![
                    text(format!(
                        "{} of study",
                        journal::plural(month_days, "day", "days")
                    ))
                    .font(serif())
                    .size(18.4)
                    .line_height(lh(25.76)),
                    space().height(8),
                    text(if month_days > 0 {
                        "You're showing up. Keep going."
                    } else {
                        "A fresh moment to begin."
                    })
                    .size(11.84)
                    .line_height(lh(17.76))
                    .color(p.muted),
                ]
                .width(Fill),
            ]
            .spacing(16)
            .align_y(Center),
        ];
        column![
            section_rule(),
            space().height(20.8),
            weekly,
            space().height(19.2),
            section_rule(),
            space().height(20.8),
            month
        ]
        .into()
    }

    pub(crate) fn goal_dialog(&self, goals: JournalGoals) -> Element<'_, Message> {
        let p = self.p();
        let divider = move || {
            container(space().width(1).height(33.6)).style(move |_| container::Style {
                background: Some(p.rule.into()),
                ..Default::default()
            })
        };
        let stepper = |label: &'static str, hint: String, value: u32, max: u32, study: bool| {
            let step = |glyph: &'static icons::Icon, by: i32, enabled: bool| {
                button(
                    container(icon(glyph, p.ink, 13.6))
                        .center_x(44)
                        .center_y(44),
                )
                .padding(0)
                .on_press_maybe(
                    enabled.then_some(Message::Journal(JournalMsg::GoalStep(study, by))),
                )
                .style(design::quiet(p))
            };
            column![
                container(
                    row![
                        column![
                            text(label)
                                .font(serif())
                                .size(18.4)
                                .line_height(iced::widget::text::LineHeight::Absolute(27.6.into())),
                            text(hint)
                                .size(12)
                                .line_height(iced::widget::text::LineHeight::Absolute(18.0.into()))
                                .color(p.muted)
                        ]
                        .spacing(4.8)
                        .width(Fill),
                        container(
                            row![
                                step(&icons::MINUS, -1, value > 1),
                                divider(),
                                text(value.to_string()).size(16).center().width(46),
                                divider(),
                                step(&icons::PLUS, 1, value < max),
                            ]
                            .align_y(Center)
                        )
                        .style(move |_| container::Style {
                            border: Border {
                                color: p.rule,
                                width: 1.0,
                                radius: 9.6.into(),
                            },
                            ..Default::default()
                        }),
                    ]
                    .align_y(Center)
                )
                .padding([20, 0]),
                rule(p),
            ]
        };
        let mut form = column![
            row![
                text("Edit weekly goals")
                    .font(serif())
                    .size(29.6)
                    .line_height(iced::widget::text::LineHeight::Absolute(35.52.into()))
                    .width(Fill),
                container(
                    button(
                        container(icon(&icons::XMARK, p.muted, 16.8))
                            .center_x(44)
                            .center_y(44)
                    )
                    .padding(0)
                    .on_press(Message::Journal(JournalMsg::CancelGoals))
                    .style(design::quiet(p))
                )
                .padding(Padding::ZERO.left(8)),
            ]
            .align_y(iced::Alignment::Center),
            space().height(8),
            text("Choose a rhythm that works for you.")
                .size(14.4)
                .line_height(iced::widget::text::LineHeight::Absolute(21.6.into()))
                .color(p.muted),
            space().height(5.6),
            stepper(
                "Study days per week",
                "1–7 days".into(),
                goals.study_days,
                7,
                true
            ),
            stepper(
                "Reflections per week",
                format!("1–{} notes each week", store::MAX_WEEKLY_REFLECTIONS),
                goals.reflections,
                store::MAX_WEEKLY_REFLECTIONS,
                false
            ),
        ];
        if let Some(error) = &self.journal.goal_error {
            form = form
                .push(space().height(16))
                .push(text(error.as_str()).size(13.6).color(p.accent));
        }
        let action = |label: &'static str, m: JournalMsg, primary: bool| {
            button(
                container(text(label).size(14.08).font(sans(font::Weight::Semibold))).center_y(44),
            )
            .padding([0.0, 19.2])
            .height(44)
            .on_press(Message::Journal(m))
            .style(move |_, status| {
                let hovered = matches!(status, button::Status::Hovered);
                let shade = |c: Color| {
                    if hovered {
                        design::mix(c, Color::BLACK, 0.05)
                    } else {
                        c
                    }
                };
                button::Style {
                    background: primary.then(|| shade(p.accent).into()),
                    text_color: if primary { p.paper } else { p.ink },
                    border: Border {
                        color: if primary { p.accent } else { p.rule },
                        width: 1.0,
                        radius: 9.6.into(),
                    },
                    ..Default::default()
                }
            })
        };
        form = form
            .push(space().height(16))
            .push(
                text("Changing a goal keeps your recorded progress.")
                    .size(12)
                    .line_height(1.5)
                    .color(p.muted),
            )
            .push(space().height(20))
            .push(
                row![
                    space::horizontal(),
                    action("Cancel", JournalMsg::CancelGoals, false),
                    action("Save goals", JournalMsg::SaveGoals, true),
                ]
                .spacing(10.4),
            );
        let dialog = container(form)
            .padding(26.4)
            .width(512)
            .style(move |_| container::Style {
                background: Some(p.card_strong.into()),
                text_color: Some(p.ink),
                border: Border {
                    color: p.rule,
                    width: 1.0,
                    radius: 12.8.into(),
                },
                shadow: iced::Shadow {
                    color: Color::from_rgba(0., 0., 0., 0.25),
                    offset: iced::Vector::new(0., 20.),
                    blur_radius: 80.,
                },
                ..Default::default()
            });
        stack![
            mouse_area(
                container(space())
                    .width(Fill)
                    .height(Fill)
                    .style(|_| container::Style {
                        background: Some(Color::from_rgba(0., 0., 0., 0.55).into()),
                        ..Default::default()
                    })
            )
            .on_press(Message::Journal(JournalMsg::CancelGoals)),
            container(opaque(dialog)).center_x(Fill).center_y(Fill),
        ]
        .into()
    }
}
