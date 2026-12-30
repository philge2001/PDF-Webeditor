import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage();
  const file = execFileSync("python3", [
    "-c",
    `
from reportlab.pdfgen import canvas
import sys
doc=canvas.Canvas(sys.stdout.buffer)
doc.drawString(70,600,"Webeditor")
doc.showPage()
doc.save()`,
  ]);
  await page.goto(process.env.EDITOR_URL || "http://127.0.0.1:4173/");
  await page.setInputFiles("#file", {
    name: "sample.pdf",
    mimeType: "application/pdf",
    buffer: file,
  });
  await page.click("#export");
  const dialog = page.locator("#exportDialog");
  for (const mode of ["compress", "pdfa", "docx"]) {
    await dialog.locator("select").first().selectOption(mode);
    const pending = page.waitForEvent("download");
    await dialog.locator("button[type=submit]").click();
    const download = await pending.catch(async (e) => {
      throw Error(
        String(e) + " " + (await dialog.locator("[role=status]").textContent()),
      );
    });
    assert.match(
      download.suggestedFilename(),
      mode === "docx" ? /\.docx$/ : /\.pdf$/,
    );
    execFileSync("python3", [
      "-c",
      `
import sys, zipfile
from pypdf import PdfReader
if sys.argv[2]=='docx':
    assert b'Webeditor' in zipfile.ZipFile(sys.argv[1]).read('word/document.xml')
else:
    doc=PdfReader(sys.argv[1])
    assert len(doc.pages)==1
    assert 'Webeditor' in doc.pages[0].extract_text()`,
      await download.path(),
      mode,
    ]);
  }
  console.log(
    "Verified text content after compression, PDF/A and DOCX downloads.",
  );
} finally {
  await browser.close();
}
