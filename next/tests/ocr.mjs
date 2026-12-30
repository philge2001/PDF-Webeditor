import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage({
    viewport: { width: 1700, height: 950 },
  });
  const failures = [];
  page.on("pageerror", (e) => failures.push(e.message));
  // Generate a genuine pixel-only scan without installing fonts or an image library.
  const scan = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 600;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1200, 600);
    ctx.font = "48px sans-serif";
    ctx.fillStyle = "black";
    for (let i = 0; i < 4; i++)
      ctx.fillText("Sample document with searchable text", 100, 120 + i * 100);
    return canvas.toDataURL("image/jpeg", 0.98).split(",")[1];
  });
  const buffer = execFileSync(
    "python3",
    [
      "-c",
      `
import sys
from io import BytesIO
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject as D, NameObject as N, NumberObject, DecodedStreamObject
pdf=PdfWriter()
pdf.add_blank_page(360,180)
page=pdf.add_blank_page(360,180)
image=DecodedStreamObject()
image.set_data(sys.stdin.buffer.read())
for key, value in dict(Type="XObject",Subtype="Image",Filter="DCTDecode",ColorSpace="DeviceRGB").items():
    image[N("/"+key)]=N("/"+value)
for key, value in dict(Width=1200,Height=600,BitsPerComponent=8).items():
    image[N("/"+key)]=NumberObject(value)
page[N('/Resources')]=D({N('/XObject'):D({N('/Scan'):pdf._add_object(image)})})
stream=DecodedStreamObject()
stream.set_data(b'q 360 0 0 180 0 0 cm /Scan Do Q')
page[N('/Contents')]=pdf._add_object(stream)
out=BytesIO()
pdf.write(out)
sys.stdout.buffer.write(out.getvalue())
`,
    ],
    { input: Buffer.from(scan, "base64") },
  );
  await page.goto(process.env.EDITOR_URL || "http://127.0.0.1:4173/");
  await page
    .locator("#file")
    .setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer });
  await page.locator("#next").click();
  await page.locator("#ocr").click();
  const dialog = page.locator('dialog[aria-labelledby="ocr-title"]');
  assert.match(await dialog.locator("h2").innerText(), /Seite 2/);
  await dialog.locator('[type="submit"]').click();
  await dialog
    .locator('[type="submit"]:enabled')
    .waitFor({ state: "attached", timeout: 90000 });
  assert.equal(
    await dialog.isVisible(),
    false,
    await dialog.locator("[role=status]").textContent(),
  );
  const pending = page.waitForEvent("download");
  await page.locator("#download").click();
  const file = await (await pending).path();
  execFileSync("python3", [
    "-c",
    `
import sys
from pypdf import PdfReader
doc=PdfReader(sys.argv[1])
assert not doc.pages[0].extract_text()
text=''.join(doc.pages[1].extract_text().lower().split())
assert 'searchable' in text, text
`,
    file,
  ]);
  assert.deepEqual(failures, []);
  console.log("Passed local OCR on page 2 and verified searchable download.");
} finally {
  await browser.close();
}
