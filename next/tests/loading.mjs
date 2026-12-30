// Run against the static Vite preview. Each sample has an empty HTTP cache.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const base = process.env.EDITOR_URL || "http://127.0.0.1:4173/";
const tmp = await mkdtemp(join(tmpdir(), "editor-loading-"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const path = join(tmp, "500.pdf");
  execFileSync("python3", ["tests/fixture.py", "create", path]);
  for (let trial = 0; trial < Number(process.env.RUNS || 3); trial++) {
    const page = await browser.newPage();
    const wasm = [],
      errors = [];
    page.on("request", (r) => {
      const url = new URL(r.url());
      if (url.pathname.endsWith(".wasm")) wasm.push(url.pathname);
      if (
        url.protocol.startsWith("http") &&
        (url.origin !== new URL(base).origin || r.method() !== "GET")
      )
        errors.push(r.url());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base);
    await page.locator("#drop").waitFor();
    assert.deepEqual(wasm, [], "Landing screen must not fetch a WASM engine");
    await page.evaluate(() => {
      // Measure in the browser so Playwright polling delays do not affect the result.
      const observer = new MutationObserver(() => {
        if (!document.querySelector('[data-page="1"] canvas')) return;
        observer.disconnect();
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            performance.measure("file-to-first-canvas", "selected"),
          ),
        );
      });
      observer.observe(document.querySelector("#viewer"), {
        childList: true,
        subtree: true,
      });
      document
        .querySelector("#file")
        .addEventListener("change", () => performance.mark("selected"), {
          capture: true,
        });
    });
    await page.locator("#file").setInputFiles(path);
    await page.locator('[data-page="1"] canvas').waitFor();
    const timings = await page.evaluate(async () => {
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      );
      return {
        firstCanvasMs: Math.round(
          performance.getEntriesByName("file-to-first-canvas")[0].duration,
        ),
        mountedCanvases: document.querySelectorAll("canvas").length,
      };
    });
    assert.equal(wasm.length, 1);
    assert.match(wasm[0], /pdfium/);
    await page.locator("#page").fill("500");
    await page.locator("#page").press("Enter");
    await page.locator('[data-page="500"] canvas').waitFor();
    assert.equal(await page.locator('[data-page="1"] canvas').count(), 0);
    await page.locator("#note").click();
    await page.keyboard.press("Enter");
    await page.locator("#text").fill("Tastatur");
    await page.locator("#add").click();
    await page.locator('[data-page="500"] .marker').click();
    assert.equal(await page.locator("#text").inputValue(), "Tastatur");
    await page.keyboard.press("Escape");
    assert.equal(wasm.length, 2);
    assert.match(wasm[1], /engine/);
    await page.keyboard.press("Control+z");
    await page.locator(".marker").waitFor({ state: "detached" });
    await page.locator("#file").setInputFiles({
      name: "invalid.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("invalid"),
    });
    await page.getByText(/konnte nicht geöffnet/).waitFor();
    await page.locator('[data-page="500"] canvas').waitFor();
    assert.deepEqual(errors, []);
    console.log(timings);
    await page.close();
  }
} finally {
  await browser.close();
  await rm(tmp, { recursive: true, force: true });
}
