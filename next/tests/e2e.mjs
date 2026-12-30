// Start Vite first. Requires Python 3 + pypdf 6, and a local Chromium executable.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const base = new URL(process.env.EDITOR_URL || 'http://127.0.0.1:5173/')
const tmp = await mkdtemp(join(tmpdir(), 'editor-test-'))
const fixture = (...args) => execFileSync('python3', [
  fileURLToPath(new URL('./fixture.py', import.meta.url)), ...args
], { stdio: 'inherit' })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
  const errors = []
  const wasm = []
  page.on('pageerror', error => { console.error(error.message); errors.push(error.message) })
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('.wasm')) wasm.push(url.pathname)
    if (url.protocol.startsWith('http') && (url.origin !== base.origin || request.method() !== 'GET')) {
      errors.push('Unexpected request: ' + request.method() + ' ' + url.origin)
    }
  })
  const source = join(tmp, '500.pdf')
  fixture('create', source)
  const fourth = '.page[data-page="4"]'
  const canvas = page.locator(fourth + ' canvas').first()
  async function painted(selector) {
    await page.waitForFunction(selector => {
      const current = document.querySelector(selector + ' canvas')
      if (!current?.width) return false
      const sample = document.createElement('canvas').getContext('2d')
      sample.drawImage(current, 0, 0, 1, 1)
      const [r, , , a] = sample.getImageData(0, 0, 1, 1).data
      return a === 255 && r > 165 && r < 225
    }, selector)
  }
  async function open(path) {
    const started = performance.now()
    await page.locator('#file').setInputFiles(path)
    await painted('.page[data-page="1"]')
    console.log('File selection to first detected paint (local, ms):', Math.round(performance.now() - started))
    assert.match(await page.locator('#total').innerText(), /500/)
    await page.locator('#page').fill('500')
    await page.locator('#page').press('Enter')
    await painted('.page[data-page="500"]')
    await page.locator('.page[data-page="1"] canvas').waitFor({ state: 'detached' })
    await page.locator('#page').fill('4')
    await page.locator('#page').press('Enter')
    await painted(fourth)
    await canvas.scrollIntoViewIfNeeded()
    assert.ok(await page.locator('#viewer canvas').count() < 30, 'Canvases must be virtualized')
  }
  async function note(text, x, y) {
    await page.locator('#note').click()
    const { width, height } = await canvas.boundingBox()
    await canvas.click({ position: { x: width * x, y: height * y } })
    await page.locator('#text').fill(text)
    await page.locator('#add').click()
    await page.locator('#undo:enabled').waitFor()
    await page.getByRole('button', { name: text, exact: true }).waitFor()
  }
  async function save(previous, ...notes) {
    const pending = page.waitForEvent('download')
    await page.locator('#download').click()
    const path = join(tmp, 'revision-' + notes.length + '.pdf')
    await (await pending).saveAs(path)
    fixture('check', previous, path, ...notes)
    return path
  }

  await page.goto(base.href, { waitUntil: 'networkidle' })
  await page.locator('#drop').waitFor()
  assert.deepEqual(wasm, [], 'The landing screen must defer WASM until opening a file')
  const first = 'Grüße aus Köln'
  const second = 'Weitere Notiz'
  await open(source)
  const width = (await canvas.boundingBox()).width
  await page.locator('#zoomIn').click()
  await page.waitForFunction(({ fourth, width }) =>
    document.querySelector(fourth + ' canvas')?.getBoundingClientRect().width > width, { fourth, width })
  await painted(fourth)
  await note(first, .60, .35)
  await page.locator('#undo').click()
  await page.locator(fourth + ' .marker').waitFor({ state: 'detached' })
  await page.locator('#redo').click()
  await page.locator(fourth + ' .marker').waitFor()
  const saved = await save(source, first)
  await page.reload({ waitUntil: 'networkidle' })
  await open(saved)
  await page.getByRole('button', { name: first, exact: true }).waitFor()
  await note(second, .30, .60)
  await save(saved, first, second)
  assert.deepEqual(errors, [])
  console.log('Passed: 500 pages, rotated crop, zoom, notes, history, two incremental revisions and reopen.')
} finally {
  await browser.close()
  await rm(tmp, { recursive: true, force: true })
}
