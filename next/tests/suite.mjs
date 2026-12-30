import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { strict as assert } from "node:assert";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = await mkdtemp(join(tmpdir(), "editor-suite-"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 850 },
  });
  const base = process.env.EDITOR_URL || "http://127.0.0.1:4173/";
  const errors = [];
  page
    .context()
    .on("page", (p) => p.on("pageerror", (e) => errors.push(String(e))));
  page.on("pageerror", (e) => errors.push(String(e)));
  page.context().on("request", (r) => {
    if (
      r.url().startsWith("http") &&
      (!r.url().startsWith(base) || r.method() !== "GET")
    )
      errors.push(r.url());
  });
  const original = join(dir, "fixture.pdf");
  execFileSync("python3", ["tests/fixture.py", "create", original]);
  await page.goto(base);
  await page.setInputFiles("#file", original);
  const c = page.locator(".page canvas").first();
  await c.waitFor();
  for (const [i, id] of ["pen", "highlight"].entries()) {
    await page.click("#" + id);
    const box = await c.boundingBox();
    await page.mouse.move(box.x + 80, box.y + 120 + i * 80);
    await page.mouse.down();
    await page.mouse.move(box.x + 230, box.y + 165 + i * 80, { steps: 10 });
    await page.mouse.up();
    await page.locator(".stroke").nth(i).waitFor();
  }
  await page.click("#undo");
  await page.locator(".stroke").nth(1).waitFor({ state: "detached" });
  await page.click("#redo");
  await page.locator(".stroke").nth(1).waitFor();
  await page.click("#pages");
  await page.click("#organize button[type=submit]");
  await page.locator("#organize").waitFor({ state: "hidden" });
  await c.waitFor();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#download"),
  ]);
  const output = join(dir, "result.pdf");
  await download.saveAs(output);
  execFileSync("python3", [
    "-c",
    `import sys
from pypdf import PdfReader
p=PdfReader(sys.argv[1],strict=True).pages[0]
assert p.rotation==90
assert sorted(str(a.get_object()['/Subtype']) for a in p.annotations)==['/Highlight','/Ink']`,
    output,
  ]);
  console.log("Passed drawing, highlighting, history, rotation and download");
  const [tab] = await Promise.all([
    page.waitForEvent("popup"),
    page.click("#tools"),
  ]);
  await tab.waitForFunction(() => document.title.endsWith("Kopie"), null, {
    timeout: 60000,
  });
  await tab.waitForTimeout(2500);
  if (process.env.SCREENSHOT)
    await tab.screenshot({ path: process.env.SCREENSHOT });
  assert.deepEqual(errors, []);
  console.log("Passed full editor startup and local drop dispatch");
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
