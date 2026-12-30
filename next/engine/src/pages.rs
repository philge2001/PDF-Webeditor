use super::{Editor, error};
use pdftool_core::{DeletePages, ReorderPages, RotatePages, extract_pages, parse_page_ranges};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
impl Editor {
    /// One-based page ranges. A blank destination means append.
    pub fn organize(
        &mut self,
        action: &str,
        ranges: &str,
        before: usize,
        source: Option<Vec<u8>>,
    ) -> Result<js_sys::Uint8Array, JsError> {
        let doc = &mut self.document;
        let count = doc.page_count();
        let at = before.checked_sub(1).unwrap_or(count);
        if count == 0 || at > count {
            return Err(JsError::new("Ungültige Zielseite."));
        }
        if action == "merge" {
            let other = Editor::new(source.ok_or_else(|| JsError::new("Bitte PDF wählen."))?)?;
            let indices = (0..other.document.page_count()).collect::<Vec<_>>();
            let insert = doc
                .prepare_insert(&other.document, &indices, at)
                .map_err(error)?;
            doc.execute(Box::new(insert)).map_err(error)?;
        } else {
            let pages = parse_page_ranges(ranges, count).map_err(error)?;
            match action {
                "right" | "left" => doc.execute(Box::new(RotatePages::new(
                    &pages,
                    if action == "right" { 1 } else { -1 },
                ))),
                "delete" => doc.execute(Box::new(DeletePages::new(&pages))),
                "move" => {
                    let order = ReorderPages::moving(&pages, at, count).map_err(error)?;
                    if order.is_identity() {
                        return Err(JsError::new("Diese Reihenfolge ist bereits eingestellt."));
                    }
                    doc.execute(Box::new(order))
                }
                "extract" => {
                    let bytes = extract_pages(doc.pdf(), &pages).map_err(error)?;
                    return Ok(js_sys::Uint8Array::from(bytes.as_slice()));
                }
                _ => return Err(JsError::new("Unbekannte Aktion.")),
            }
            .map_err(error)?;
        }
        self.save()
    }
}
