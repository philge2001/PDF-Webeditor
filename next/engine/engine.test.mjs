// Run node --test engine/engine.test.mjs after building. Uses the same pypdf fixture as E2E.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import init, { Editor } from './pkg/engine.js'

const fixture = (...args) => execFileSync('python3', [
  fileURLToPath(new URL('../tests/fixture.py', import.meta.url)), ...args
])
await init({ module_or_path: readFileSync(new URL('./pkg/engine_bg.wasm', import.meta.url)) })

test('rejects invalid PDFs', () => {
  assert.throws(() => new Editor(new Uint8Array()))
})

test('incremental revisions retain history, geometry and text', t => {
  const dir = mkdtempSync(join(tmpdir(), 'editor-engine-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const original = join(dir, 'original.pdf')
  fixture('create', original)
  const editor = new Editor(readFileSync(original))
  t.after(() => editor.free())
  assert.equal(editor.undo(), false)
  assert.equal(editor.redo(), false)
  assert.throws(() => editor.add(500, 60, 200, 'outside'))
  assert.throws(() => editor.add(3, -1, 200, 'outside'))
  assert.throws(() => editor.add(3, 60, 200, ' '))
  assert.throws(() => editor.add(3, NaN, 200, 'outside'))
  assert.deepEqual(editor.save(), new Uint8Array(readFileSync(original)))

  const one = 'Änderung'
  const two = 'Zweite Notiz'
  let previous = original
  let revision = 0
  function save(...notes) {
    const path = join(dir, ++revision + '.pdf')
    const bytes = editor.save()
    writeFileSync(path, bytes)
    fixture('check', previous, path, ...notes)
    structuredClone(bytes, { transfer: [bytes.buffer] })
    assert.deepEqual(editor.save(), new Uint8Array(readFileSync(path)))
    previous = path
  }
  editor.add(3, 160, 390, one)
  assert.equal(editor.undo(), true)
  assert.equal(editor.redo(), true)
  save(one)
  editor.add(3, 260, 210, two)
  save(one, two)
  assert.equal(editor.undo(), true)
  save(one)
  assert.equal(editor.redo(), true)
  save(one, two)
})
