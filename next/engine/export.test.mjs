import { test } from "node:test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import init, { convert } from "./pkg/export.js";

await init({
  module_or_path: readFileSync(
    new URL("./pkg/export_bg.wasm", import.meta.url),
  ),
});
test("export PDF, PDF/A metadata and editable DOCX text", () => {
  const source = execFileSync("python3", [
    "-c",
    `
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject, DictionaryObject
import sys, io
doc = PdfWriter()
page = doc.add_blank_page(400,500)
ink = DecodedStreamObject()
ink.set_data(b'BT /F1 14 Tf 50 440 Td (Hello) Tj ET' + b' ' * 20000)
page[NameObject('/Contents')] = doc._add_object(ink)
font = DictionaryObject({NameObject(k):NameObject(v) for k,v in [('/Type','/Font'),('/Subtype','/Type1'),('/BaseFont','/Helvetica')]})
page['/Resources'][NameObject('/Font')] = DictionaryObject({NameObject('/F1'):doc._add_object(font)})
out = io.BytesIO()
doc.write(out)
sys.stdout.buffer.write(out.getvalue())
`,
  ]);
  assert.throws(() => convert(source, "compress", 150, 150));
  for (const mode of ["compress", "docx", "pdfa"]) {
    const output = convert(source, mode, 150, 75);
    const bytes = output.bytes;
    assert.ok(output.report.length);
    output.free();
    if (mode === "compress") assert.ok(bytes.length < source.length);
    execFileSync(
      "python3",
      [
        "-c",
        `
import io, sys, zipfile, xml.etree.ElementTree as ET
from pypdf import PdfReader
result = io.BytesIO(sys.stdin.buffer.read())
if sys.argv[1] == 'docx':
    with zipfile.ZipFile(result) as doc:
        assert doc.testzip() is None
        assert 'Hello' in ''.join(ET.fromstring(doc.read('word/document.xml')).itertext())
else:
    doc = PdfReader(result, strict=True)
    assert 'Hello' in doc.pages[0].extract_text()
    if sys.argv[1] == 'pdfa':
        root = doc.root_object
        assert root['/OutputIntents']
        assert b'<pdfaid:part>2</pdfaid:part>' in root['/Metadata'].get_data()
`,
        mode,
      ],
      { input: bytes },
    );
  }
});
