//! Dedicated conversion binary. The interactive worker never loads these codecs.
use super::{Editor, error};
use pdftool_core::{
    compress::{CompressOptions, compress_pdf, human},
    docx::export_docx,
    embedded_font::register_liberation,
    pdfa::convert_to_pdfa,
};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn add_font(name: &str, bytes: Vec<u8>) {
    register_liberation(name, bytes);
}

#[wasm_bindgen]
pub struct Output {
    #[wasm_bindgen(getter_with_clone, readonly)]
    pub bytes: js_sys::Uint8Array,
    #[wasm_bindgen(getter_with_clone, readonly)]
    pub report: String,
}

#[wasm_bindgen]
pub fn convert(input: Vec<u8>, format: &str, dpi: u32, quality: u8) -> Result<Output, JsError> {
    let (bytes, report) = match format {
        "compress" => {
            if !matches!(dpi, 0 | 72 | 96 | 150 | 300) || !(1..=100).contains(&quality) {
                return Err(JsError::new("Ungültige Bildqualität."));
            }
            let options = CompressOptions {
                image_dpi: (dpi != 0).then_some(dpi),
                jpeg_quality: quality,
            };
            // The pinned core writes object streams but inherits the input's xref type.
            // Classic tables cannot address compressed objects. Normalize them before compression.
            let original_size = input.len();
            let input = with_xref_stream(input)?;
            let (bytes, mut stats) = compress_pdf(&input, &options, &|_, _| true).map_err(error)?;
            stats.size_before = original_size;
            let summary = if bytes.len() < original_size {
                stats.summary()
            } else {
                format!(
                    "Keine Verkleinerung möglich. Vorher {}, nachher {}.",
                    human(original_size),
                    human(bytes.len())
                )
            };
            (bytes, summary)
        }
        "pdfa" => {
            let (bytes, stats) = convert_to_pdfa(&input).map_err(error)?;
            (bytes, stats.summary())
        }
        "docx" => {
            let document = Editor::new(input)?.document;
            let pages = (0..document.page_count()).collect::<Vec<_>>();
            let bytes = export_docx(&document, &pages, &|_, _| true).map_err(error)?;
            (bytes, "Word-Datei erstellt.".to_string())
        }
        _ => return Err(JsError::new("Unbekanntes Format.")),
    };
    Ok(Output {
        bytes: js_sys::Uint8Array::from(bytes.as_slice()),
        report,
    })
}

fn with_xref_stream(bytes: Vec<u8>) -> Result<Vec<u8>, JsError> {
    use lopdf::{Document, SaveOptions, xref::XrefType};
    let mut pdf = Document::load_mem(&bytes).map_err(|e| JsError::new(&e.to_string()))?;
    if pdf.is_encrypted() {
        return Err(JsError::new(
            "Geschützte Dokumente bitte im klassischen Editor bearbeiten.",
        ));
    }
    if matches!(
        pdf.reference_table.cross_reference_type,
        XrefType::CrossReferenceStream
    ) {
        return Ok(bytes);
    }
    drop(bytes);
    pdf.trailer.remove(b"Prev");
    pdf.trailer.remove(b"XRefStm");
    let mut normalized = Vec::new();
    let options = SaveOptions::builder().use_xref_streams(true).build();
    pdf.save_with_options(&mut normalized, options)
        .map_err(|e| JsError::new(&e.to_string()))?;
    Ok(normalized)
}
