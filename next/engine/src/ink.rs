use super::{AddAnnotation, AnnotKind, Annotation, Color, Editor, Point, error};
use pdftool_core::{Quad, Rect};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
impl Editor {
    /// Alternating x,y pairs in unrotated PDF user space.
    pub fn ink(&mut self, index: usize, coords: Vec<f32>, highlight: bool) -> Result<(), JsError> {
        let bounds = self.document.page(index).map_err(error)?.crop_box;
        if coords.len() < 4 || coords.len() % 2 != 0 || (highlight && coords.len() != 4) {
            return Err(JsError::new("Ungültige Zeichnung."));
        }
        let points: Vec<_> = coords
            .chunks_exact(2)
            .map(|pair| Point::new(pair[0], pair[1]))
            .collect();
        if points.iter().any(|&p| !bounds.contains(p)) {
            return Err(JsError::new("Zeichnung außerhalb der Seite."));
        }
        let mut annotation = if highlight {
            let rect = Rect::from_points(points[0], points[1]);
            if rect.width() == 0.0 || rect.height() == 0.0 {
                return Err(JsError::new("Leere Markierung."));
            }
            Annotation::new(
                index,
                AnnotKind::Highlight {
                    quads: vec![Quad::from_rect(rect)],
                },
                Color::YELLOW,
            )
        } else {
            Annotation::new(
                index,
                AnnotKind::Ink {
                    strokes: vec![points],
                    width: 2.0,
                },
                Color::BLUE,
            )
        };
        annotation.id = self.document.allocate_annotation_id();
        self.document
            .execute(Box::new(AddAnnotation::new(annotation)))
            .map_err(error)
    }
}
