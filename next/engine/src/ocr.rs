use super::{Editor, error};
use pdftool_core::OcrWord;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
impl Editor {
    /// Tesseract TSV level 5 contains word boxes in the rotated raster.
    pub fn ocr(&mut self, index: usize, tsv: &str, width: u32, height: u32) -> Result<(), JsError> {
        self.document.page(index).map_err(error)?;
        if width == 0 || height == 0 {
            return Err(JsError::new("Ungültige Bildgröße."));
        }
        let words = tsv
            .lines()
            .filter_map(|line| {
                let mut fields = line.splitn(12, '\t');
                if fields.next()? != "5" {
                    return None;
                }
                let x = fields.nth(5)?.parse::<u32>().ok()?;
                let y = fields.next()?.parse::<u32>().ok()?;
                let w = fields.next()?.parse::<u32>().ok()?;
                let h = fields.next()?.parse::<u32>().ok()?;
                let text = fields.nth(1)?.trim();
                if text.is_empty()
                    || w == 0
                    || h == 0
                    || x.checked_add(w)? > width
                    || y.checked_add(h)? > height
                {
                    return None;
                }
                Some(OcrWord {
                    text: text.to_owned(),
                    left: x as f32 / width as f32,
                    top: y as f32 / height as f32,
                    right: (x + w) as f32 / width as f32,
                    bottom: (y + h) as f32 / height as f32,
                })
            })
            .collect::<Vec<_>>();
        if words.is_empty() {
            return Err(JsError::new("Keine Wörter erkannt."));
        }
        self.document
            .add_ocr_layers(vec![(index, words)])
            .map_err(error)?;
        if !self.document.is_dirty() {
            return Err(JsError::new("Keine unterstützten Zeichen erkannt."));
        }
        Ok(())
    }
}
