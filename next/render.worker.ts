import { init, type WrappedPdfiumModule } from "@embedpdf/pdfium";
import url from "@embedpdf/pdfium/pdfium.wasm?url";

let api: WrappedPdfiumModule;
let doc: number;
let scratch: number;

// One document per worker. The backing buffer must outlive the PDFium document.
async function open(file: File) {
  // Let Emscripten compile the same-origin WASM response as it streams.
  const [instance, bytes] = await Promise.all([
    init({ locateFile: () => url }),
    file.arrayBuffer(),
  ]);
  api = instance;
  api.PDFiumExt_Init();
  const heap = api.pdfium;
  scratch = heap.wasmExports.malloc(16);
  const data = heap.wasmExports.malloc(bytes.byteLength);
  if (!scratch || !data) throw Error("Zu wenig Speicher.");
  heap.HEAPU8.set(new Uint8Array(bytes), data);
  doc = api.FPDF_LoadMemDocument(data, bytes.byteLength, "");
  if (!doc)
    throw Error(
      api.FPDF_GetLastError() === 4
        ? "Passwortgeschützte Dateien werden noch nicht unterstützt."
        : "PDF konnte nicht geöffnet werden.",
    );
  const count = api.FPDF_GetPageCount(doc);
  if (!count) throw Error("Keine Seiten gefunden.");
  return Array.from({ length: count }, (_, i) => {
    if (!api.FPDF_GetPageSizeByIndexF(doc, i, scratch))
      throw Error("Ungültige Seite.");
    const [w, h] = new Float32Array(heap.HEAPU8.buffer, scratch, 2);
    if (!(w > 0 && h > 0 && Number.isFinite(w + h)))
      throw Error("Ungültiges Seitenformat.");
    return { w, h };
  });
}

function annotations(page: number) {
  const notes = [];
  for (let i = 0; i < api.FPDFPage_GetAnnotCount(page); i++) {
    const a = api.FPDFPage_GetAnnot(page, i);
    if (!a) continue;
    try {
      if (
        api.FPDFAnnot_GetSubtype(a) !== 1 ||
        !api.FPDFAnnot_GetRect(a, scratch)
      )
        continue;
      const [x, y, r, b] = new Float32Array(
        api.pdfium.HEAPU8.buffer,
        scratch,
        4,
      );
      if (
        !api.FPDF_PageToDevice(
          page,
          0,
          0,
          10000,
          10000,
          0,
          (x + r) / 2,
          (y + b) / 2,
          scratch,
          scratch + 4,
        )
      )
        continue;
      const [left, top] = new Int32Array(api.pdfium.HEAPU8.buffer, scratch, 2);
      const n = api.FPDFAnnot_GetStringValue(a, "Contents", 0, 0);
      if (n < 2 || n > 1048576) continue;
      const ptr = api.pdfium.wasmExports.malloc(n);
      if (!ptr) continue;
      try {
        if (api.FPDFAnnot_GetStringValue(a, "Contents", ptr, n) === n)
          notes.push({
            u: left / 10000,
            v: top / 10000,
            text: api.pdfium.UTF16ToString(ptr),
          });
      } finally {
        api.pdfium.wasmExports.free(ptr);
      }
    } finally {
      api.FPDFPage_CloseAnnot(a);
    }
  }
  return notes;
}

function render(page: number, w: number, h: number) {
  const bitmap = api.FPDFBitmap_Create(w, h, 1);
  if (!bitmap) throw Error("Zu wenig Grafikspeicher.");
  try {
    api.FPDFBitmap_FillRect(bitmap, 0, 0, w, h, 0xffffffff);
    // Annotations and reverse byte order for RGBA canvas pixels.
    api.FPDF_RenderPageBitmap(bitmap, page, 0, 0, w, h, 0, 1 | 0x10);
    const ptr = api.FPDFBitmap_GetBuffer(bitmap);
    const pixels = new Uint8ClampedArray(
      api.pdfium.HEAPU8.buffer,
      ptr,
      w * h * 4,
    ).slice();
    return { pixels, notes: annotations(page) };
  } finally {
    api.FPDFBitmap_Destroy(bitmap);
  }
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.file)
      return self.postMessage({ id: m.id, value: await open(m.file) });
    const page = api.FPDF_LoadPage(doc, m.index);
    if (!page) throw Error("Seite konnte nicht geladen werden.");
    try {
      if (m.point) {
        // PDFium handles crop boxes and inherited page rotations.
        if (
          !api.FPDF_DeviceToPage(
            page,
            0,
            0,
            10000,
            10000,
            0,
            Math.round(m.u * 10000),
            Math.round(m.v * 10000),
            scratch,
            scratch + 8,
          )
        )
          throw Error("Ungültige Position.");
        const [x, y] = new Float64Array(api.pdfium.HEAPU8.buffer, scratch, 2);
        self.postMessage({ id: m.id, value: { x, y } });
      } else {
        const value = render(page, m.w, m.h);
        self.postMessage(
          { id: m.id, value },
          { transfer: [value.pixels.buffer] },
        );
      }
    } finally {
      api.FPDF_ClosePage(page);
    }
  } catch (e) {
    self.postMessage({ id: m.id, error: String(e) });
  }
};
