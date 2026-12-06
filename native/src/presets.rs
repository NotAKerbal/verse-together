use crate::marks::{self, MarkColor, MarkKind, MarkPreset};
use crate::{App, Message};
use iced::Task;

#[derive(Default)]
pub(crate) struct PresetEditorState {
    pub(crate) adding: Option<MarkPreset>,
    pub(crate) custom: Option<(Option<usize>, String)>,
    pub(crate) error: Option<String>,
}

impl App {
    pub(crate) fn set_presets(&mut self, presets: Vec<MarkPreset>) {
        self.preferences.mark_presets = Some(marks::normalize_presets(presets));
        self.persist();
    }

    pub(crate) fn new_preset(&self) -> Option<MarkPreset> {
        let presets = self.preferences.presets();
        if presets.len() >= marks::PRESETS_MAX {
            return None;
        }
        self.presets
            .adding
            .clone()
            .filter(|a| !presets.iter().any(|p| p.same_mark(a)))
            .or_else(|| marks::first_unused(&presets))
    }

    pub(crate) fn add_preset(&mut self, preset: MarkPreset) {
        let mut presets = self.preferences.presets();
        if !presets.iter().any(|p| p.same_mark(&preset)) {
            if presets.len() >= marks::PRESETS_MAX {
                self.error = Some(format!(
                    "Choose up to {} quick marks. Remove one in Settings first.",
                    marks::PRESETS_MAX
                ));
                return;
            }
            presets.push(preset);
            self.set_presets(presets);
        }
    }

    pub(crate) fn remove_preset(&mut self, i: usize) {
        let mut presets = self.preferences.presets();
        if i < presets.len() {
            presets.remove(i);
            self.set_presets(presets);
        }
    }

    pub(crate) fn move_preset_up(&mut self, i: usize) {
        let mut presets = self.preferences.presets();
        if i > 0 && i < presets.len() {
            presets.swap(i - 1, i);
            self.set_presets(presets);
        }
    }

    pub(crate) fn move_preset_down(&mut self, i: usize) {
        let mut presets = self.preferences.presets();
        if i + 1 < presets.len() {
            presets.swap(i, i + 1);
            self.set_presets(presets);
        }
    }

    pub(crate) fn set_preset_name(&mut self, i: usize, name: String) {
        let mut presets = self.preferences.presets();
        if let Some(preset) = presets.get_mut(i) {
            let name: String = name.chars().take(marks::PRESET_NAME_MAX).collect();
            preset.name = (!name.trim().is_empty()).then_some(name);
            self.preferences.mark_presets = Some(presets);
            self.persist();
        }
    }

    pub(crate) fn set_preset_style(&mut self, i: usize, kind: MarkKind, color: MarkColor) {
        let mut presets = self.preferences.presets();
        if i >= presets.len() {
            return;
        }
        if let Some(other) = marks::taken_by(&presets, Some(i), kind, &color) {
            self.presets.error = Some(format!(
                "{} is already quick mark {}.",
                MarkPreset::new(kind, color).label(),
                other + 1
            ));
            return;
        }
        self.presets.error = None;
        presets[i].kind = kind;
        presets[i].color = color;
        self.set_presets(presets);
    }

    pub(crate) fn set_new_preset_style(&mut self, kind: MarkKind, color: MarkColor) {
        let name = self.new_preset().and_then(|p| p.name);
        self.presets.adding = Some(MarkPreset {
            name,
            ..MarkPreset::new(kind, color)
        });
    }

    pub(crate) fn set_new_preset_name(&mut self, name: String) {
        if let Some(preset) = self.new_preset() {
            let name: String = name.chars().take(marks::PRESET_NAME_MAX).collect();
            self.presets.adding = Some(MarkPreset {
                name: (!name.is_empty()).then_some(name),
                ..preset
            });
        }
    }

    pub(crate) fn add_new_preset(&mut self) {
        let mut presets = self.preferences.presets();
        if let Some(preset) = self.new_preset()
            && presets.len() < marks::PRESETS_MAX
        {
            presets.push(preset);
            self.presets.adding = None;
            self.presets.error = None;
            self.set_presets(presets);
        }
    }

    pub(crate) fn toggle_preset_custom(&mut self, slot: Option<usize>) {
        self.presets.custom = match &self.presets.custom {
            Some((open, _)) if *open == slot => None,
            _ => {
                let current = match slot {
                    Some(i) => self.preferences.presets().get(i).map(|p| p.color.clone()),
                    None => self.new_preset().map(|p| p.color),
                };
                let hex = match current {
                    Some(MarkColor::Custom(hex)) => hex,
                    _ => String::new(),
                };
                Some((slot, hex))
            }
        };
    }

    pub(crate) fn update_preset_custom_input(&mut self, value: String) {
        if let Some((_, typed)) = &mut self.presets.custom {
            *typed = value.chars().filter(|c| *c != ' ').take(7).collect();
        }
    }

    pub(crate) fn apply_preset_custom(&mut self) -> Task<Message> {
        let Some((slot, typed)) = self.presets.custom.clone() else {
            return Task::none();
        };
        let Some(color) = MarkColor::parse_input(&typed) else {
            self.presets.error = Some("Type a color as six hex digits, like #3a7bd5.".into());
            return Task::none();
        };
        let presets = self.preferences.presets();
        let (kind, except) = match slot {
            Some(i) => match presets.get(i) {
                Some(p) => (p.kind, Some(i)),
                None => return Task::none(),
            },
            None => match self.new_preset() {
                Some(p) => (p.kind, None),
                None => return Task::none(),
            },
        };
        if let Some(other) = marks::taken_by(&presets, except, kind, &color) {
            self.presets.error = Some(format!(
                "{} is already quick mark {}.",
                MarkPreset::new(kind, color).label(),
                other + 1
            ));
            return Task::none();
        }
        self.presets.custom = None;
        self.update(match slot {
            Some(i) => Message::PresetStyle(i, kind, color),
            None => Message::NewPresetStyle(kind, color),
        })
    }

    pub(crate) fn reset_presets(&mut self) {
        self.preferences.mark_presets = None;
        self.presets.custom = None;
        self.presets.error = None;
        self.persist();
    }
}
