import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import init, { Editor } from "./pkg/engine.js";

await init({
  module_or_path: readFileSync(
    new URL("./pkg/engine_bg.wasm", import.meta.url),
  ),
});

test("organize pages and validate saved geometry with pypdf", () => {
  const file = execFileSync("python3", [
    "-c",
    `
from pypdf import PdfWriter
import sys, io
doc = PdfWriter()
for width in (100, 200, 300):
    doc.add_blank_page(width, 400)
out = io.BytesIO()
doc.write(out)
sys.stdout.buffer.write(out.getvalue())
`,
  ]);
  for (const [action, widths, rotation] of [
    ["left", [100, 200, 300], 270],
    ["right", [100, 200, 300], 90],
    ["move", [200, 100, 300], 0],
    ["merge", [100, 200, 300, 100, 200, 300], 0],
    ["extract", [200], 0],
    ["delete", [100, 300], 0],
  ]) {
    const doc = new Editor(file);
    try {
      assert.throws(() => doc.organize("delete", "1-3", 0));
      const input = doc.organize(
        action,
        "2",
        1,
        action === "merge" ? file : undefined,
      );
      const geometry = execFileSync(
        "python3",
        [
          "-c",
          `
from pypdf import PdfReader
import io, sys, json
pages = PdfReader(io.BytesIO(sys.stdin.buffer.read()), strict=True).pages
print(json.dumps([[p.mediabox.width, p.rotation] for p in pages]))
`,
        ],
        { input, encoding: "utf8" },
      );
      assert.deepEqual(
        JSON.parse(geometry),
        widths.map((w, i) => [w, i === 1 ? rotation : 0]),
        action,
      );
    } finally {
      doc.free();
    }
  }
});
