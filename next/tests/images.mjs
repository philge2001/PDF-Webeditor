import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = await mkdtemp(join(tmpdir(), "editor-images-"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const path = join(dir, "fixture.pdf");
  execFileSync("python3", ["tests/fixture.py", "create", path]);
  const page = await browser.newPage();
  page.on("pageerror", console.error);
  page.setDefaultTimeout(15000);
  await page.goto(process.env.EDITOR_URL || "http://127.0.0.1:5173/");
  await page.setInputFiles("#file", path);
  await page.locator(".page canvas").first().waitFor();
  const dialog = page.locator("#images-dialog");
  const format = dialog.locator("select");
  const range = dialog.locator("input[type=text]");
  const submit = dialog.locator("button[type=submit]");
  await page.click("#images");
  await range.fill("0, 501");
  await submit.click();
  await dialog.getByText("Bitte Seiten zwischen", { exact: false }).waitFor();
  for (const [type, selection, dpi, name, width, height] of [
    ["image/png", "4–4", 72, "fixture-4.png", 600, 400],
    ["image/jpeg", "1, 1", 144, "fixture-1.jpg", 920, 1360],
  ]) {
    await format.selectOption(type);
    await range.fill(selection);
    await dialog.locator("input[type=number]").fill(String(dpi));
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      submit.click(),
    ]);
    assert.equal(download.suggestedFilename(), name);
    const bytes = await readFile(await download.path());
    assert.equal(bytes[0], type === "image/png" ? 137 : 255);
    const dimensions = await page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(new Blob([data]));
      return [bitmap.width, bitmap.height];
    }, new Uint8Array(bytes));
    assert.deepEqual(dimensions, [width, height]);
    await dialog.waitFor({ state: "hidden" });
    await page.click("#images");
  }
  await dialog.locator("button[type=button]").click();
  await page.click("#note");
  await page
    .locator(".page canvas")
    .first()
    .click({ position: { x: 80, y: 100 } });
  await page.fill("#text", "Druckprobe");
  await page.click("#add");
  await page.locator("#undo:enabled").waitFor();
  await page.click("#images");
  await format.selectOption("print");
  await submit.click();
  const link = dialog.locator("a");
  await link.waitFor();
  const encoded = await link.evaluate(async (link) => {
    const pdf = await (await fetch(link.href)).blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(pdf);
    });
  });
  assert.ok(encoded.startsWith("data:application/pdf;base64,"));
  execFileSync(
    "python3",
    [
      "-c",
      `import sys,io
from pypdf import PdfReader
doc=PdfReader(io.BytesIO(sys.stdin.buffer.read()))
assert len(doc.pages)==500
assert doc.pages[0].annotations[0].get_object()['/Contents']=='Druckprobe'`,
    ],
    { input: Buffer.from(encoded.split(",")[1], "base64") },
  );
  console.log(
    "Verified range validation, PNG/JPEG sizes, rotated export and edited print PDF.",
  );
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
