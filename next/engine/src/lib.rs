//! Browser worker bindings for the shared, UI-independent PDF model.
use pdftool_core::{AddAnnotation, AnnotKind, Annotation, Color, CoreError, Document, Point};
use wasm_bindgen::prelude::*;

fn error(err: CoreError) -> JsError {
    JsError::new(&err.to_string())
}

#[wasm_bindgen]
pub struct Editor {
    document: Document,
}

#[wasm_bindgen]
impl Editor {
    #[wasm_bindgen(constructor)]
    pub fn new(bytes: Vec<u8>) -> Result<Self, JsError> {
        let document = Document::from_bytes(bytes).map_err(error)?;
        if document.security().is_some() {
            return Err(JsError::new(
                "Geschützte Dokumente bitte im klassischen Editor bearbeiten.",
            ));
        }
        Ok(Self { document })
    }

    /// Seite ab 0. Die linke obere Ecke der Notiz liegt im unrotierten PDF-Raum.
    pub fn add(&mut self, page_index: usize, x: f32, y: f32, text: String) -> Result<(), JsError> {
        let bounds = self.document.page(page_index).map_err(error)?.crop_box;
        if !(bounds.x0..=bounds.x1).contains(&x) || !(bounds.y0..=bounds.y1).contains(&y) {
            return Err(JsError::new("Position außerhalb der Seite."));
        }
        if text.trim().is_empty() {
            return Err(JsError::new("Die Notiz ist leer."));
        }
        let mut note = Annotation::new(
            page_index,
            AnnotKind::Note {
                pos: Point::new(x, y),
            },
            Color::YELLOW,
        );
        note.id = self.document.allocate_annotation_id();
        note.contents = text;
        self.document
            .execute(Box::new(AddAnnotation::new(note)))
            .map_err(error)
    }

    pub fn undo(&mut self) -> Result<bool, JsError> {
        self.document.undo().map_err(error)
    }

    pub fn redo(&mut self) -> Result<bool, JsError> {
        self.document.redo().map_err(error)
    }

    /// Update the incremental base and object references for subsequent exports.
    pub fn save(&mut self) -> Result<js_sys::Uint8Array, JsError> {
        if self.document.is_dirty() {
            self.document
                .save_with("document.pdf", |_, _| Ok(()))
                .map_err(error)?;
        }
        // Copy directly to an independent JS buffer. Avoid cloning the PDF in WASM.
        Ok(js_sys::Uint8Array::from(self.document.bytes().as_slice()))
    }
}

#[cfg(not(feature = "export"))]
mod ink;

#[cfg(not(feature = "export"))]
mod pages;

#[cfg(not(feature = "export"))]
mod ocr;

#[cfg(feature = "export")]
mod export;

#[cfg(not(feature = "export"))]
mod forms;
