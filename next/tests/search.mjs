import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

const buffer = execFileSync("python3", [
  "-c",
  `
import sys
from io import BytesIO
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject
pdf=PdfWriter()
font=DictionaryObject({NameObject('/'+k):NameObject('/'+v) for k,v in dict(Type='Font',Subtype='Type1',BaseFont='Helvetica').items()})
for n in range(2):
    page=pdf.add_blank_page(400,600)
    page[NameObject('/Resources')]=DictionaryObject({NameObject('/Font'):DictionaryObject({NameObject('/F1'):font})})
    stream=DecodedStreamObject()
    stream.set_data(b'BT /F1 18 Tf 50 450 Td (Heute ist Montag. Morgen ist Dienstag.) Tj ET')
    page[NameObject('/Contents')]=pdf._add_object(stream)
    if n: page.rotate(90)
out=BytesIO()
pdf.write(out)
sys.stdout.buffer.write(out.getvalue())
`,
]);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage();
  page.on("pageerror", console.error);
  page.setDefaultTimeout(10000);
  await page.goto(process.env.EDITOR_URL || "http://127.0.0.1:5173/");
  await page
    .locator("#file")
    .setInputFiles({ name: "text.pdf", mimeType: "application/pdf", buffer });
  const first = page.locator(".pdf-text span").first();
  await first.dblclick({ position: { x: 10, y: 8 } });
  assert.equal(
    (await page.evaluate(() => window.getSelection().toString())).trim(),
    "Heute",
  );
  await page.keyboard.press("Control+f");
  const input = page.locator("#find-panel input");
  await input.fill("Montag.");
  await page.waitForFunction(
    () => document.querySelector("#find-panel output").value === "1 / 2",
  );
  await page.locator('[data-page="1"] mark.active').waitFor();
  await input.press("Enter");
  const rotated = page.locator('[data-page="2"] mark.active');
  await rotated.waitFor();
  const box = await rotated.boundingBox();
  assert.ok(box.height > box.width);
  await input.press("Shift+Enter");
  await page.locator('[data-page="1"] mark.active').waitFor();
  await input.fill("x+y?");
  await page.waitForFunction(
    () => document.querySelector("#find-panel output").value === "Kein Treffer",
  );
  await input.press("Escape");
  assert.ok(await input.isHidden());
  assert.equal(await page.locator(".pdf-text mark").count(), 0);
  console.log(
    "Text selection, literal search, rotated page navigation and reset passed.",
  );
} finally {
  await browser.close();
}
