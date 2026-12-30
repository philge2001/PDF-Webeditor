use super::{Editor, error};
use js_sys::Array;
use pdftool_core::{FieldId, FieldKind, FieldValue, UpdateField};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
impl Editor {
    pub fn fields(&self) -> Array {
        let out = Array::new();
        for f in self.document.forms().iter().filter(|f| !f.read_only) {
            let typ = match f.kind {
                FieldKind::Text {
                    password: false,
                    multiline,
                    ..
                } => {
                    if multiline {
                        "area"
                    } else {
                        "text"
                    }
                }
                FieldKind::CheckBox => "checkbox",
                FieldKind::Radio => "radio",
                FieldKind::Combo { .. } | FieldKind::List { multi: false } => "select",
                _ => continue,
            };
            let options = Array::new();
            for choice in &f.options {
                options.push(&Array::of2(
                    &choice.export.as_str().into(),
                    &choice.display.as_str().into(),
                ));
            }
            if typ == "radio" {
                for state in f.widgets.iter().filter_map(|w| w.on_state.as_deref()) {
                    options.push(&Array::of2(&state.into(), &state.into()));
                }
            }
            let row = Array::of4(
                &f.id.0.into(),
                &f.name.as_str().into(),
                &typ.into(),
                &f.value.as_text().into(),
            );
            row.push(&options);
            out.push(&row);
        }
        out
    }
    pub fn fill(&mut self, id: u32, value: String) -> Result<(), JsError> {
        let before = self
            .document
            .forms()
            .get(FieldId(id))
            .filter(|f| !f.read_only)
            .cloned()
            .ok_or_else(|| JsError::new("Ungültiges Feld."))?;
        let mut after = before.clone();
        after.value = match before.kind {
            FieldKind::Text {
                password: false,
                max_len,
                ..
            } => {
                if max_len.is_some_and(|n| value.chars().count() > n as usize) {
                    return Err(JsError::new("Text ist zu lang."));
                }
                FieldValue::Text(value)
            }
            FieldKind::CheckBox => FieldValue::Toggle(if value.is_empty() {
                None
            } else {
                Some(
                    before
                        .widgets
                        .iter()
                        .find_map(|w| w.on_state.clone())
                        .unwrap_or_else(|| "Yes".into()),
                )
            }),
            FieldKind::Radio
                if before
                    .widgets
                    .iter()
                    .any(|w| w.on_state.as_ref() == Some(&value)) =>
            {
                FieldValue::Toggle(Some(value))
            }
            FieldKind::Combo { .. } | FieldKind::List { multi: false }
                if before.options.iter().any(|o| o.export == value) =>
            {
                FieldValue::Choice(vec![value])
            }
            _ => return Err(JsError::new("Ungültige Auswahl.")),
        };
        self.document
            .execute(Box::new(UpdateField::new(before, after)))
            .map_err(error)
    }
}
