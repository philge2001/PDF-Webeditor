import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { strict as assert } from "node:assert";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(process.env.EDITOR_URL || "http://127.0.0.1:4173/");
  const buffer = execFileSync("python3", [
    "-c",
    `
import sys
from reportlab.pdfgen import canvas
c=canvas.Canvas(sys.stdout.buffer)
c.acroForm.textfield(name='Stadt',x=50,y=600,width=120,height=22)
c.acroForm.checkbox(name='Ja',x=50,y=550)
c.acroForm.choice(name='Land',options=['DE','AT'],value='DE',x=50,y=500)
c.showPage()
c.save()`,
  ]);
  await page.setInputFiles("#file", {
    name: "fields.pdf",
    mimeType: "application/pdf",
    buffer,
  });
  await page.click("#forms");
  await page.locator("#fill input[type=text]").fill("Köln");
  await page.locator("#fill input[type=checkbox]").check();
  await page.selectOption("#fill select", "AT");
  await page.click("#fill .primary");
  await page.locator("#fill").waitFor({ state: "detached" });
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#download"),
  ]);
  execFileSync("python3", [
    "-c",
    `
import sys
from pypdf import PdfReader
fields=PdfReader(sys.argv[1]).get_fields()
assert fields['Stadt']['/V']=='Köln'
assert fields['Ja']['/V']=='/Yes'
assert fields['Land']['/V']=='AT'`,
    await d.path(),
  ]);
  assert.deepEqual(errors, []);
  console.log("Passed form field editing and independent download checks.");
} finally {
  await browser.close();
}
