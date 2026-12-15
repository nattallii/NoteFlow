import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const appStyles = readFileSync(new URL('./App.css', import.meta.url), 'utf8')
const app = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8')
const scoreRenderer = readFileSync(new URL('./ScoreRenderer.jsx', import.meta.url), 'utf8')

test('the imported-score renderer uses a white, scrollable notation surface', () => {
  const scoreScrollStyles = /\.score-scroll\s*\{([^}]+)\}/.exec(appStyles)?.[1]

  assert.match(scoreRenderer, /className="score-scroll"/)
  assert.ok(scoreScrollStyles)
  assert.match(scoreScrollStyles, /background-color:\s*#ffffff/i)
  assert.match(scoreScrollStyles, /overflow:\s*auto/i)
})

test('the imported-score renderer clears stale SVGs and ignores cancelled renders', () => {
  assert.match(scoreRenderer, /container\.replaceChildren\(\)/)
  assert.match(scoreRenderer, /if \(isCancelled\(\)\) return \[\]/)
  assert.match(scoreRenderer, /if \(cancelled\) return/)
  assert.match(scoreRenderer, /\[notation, selectedElementId\]/)
})

test('adding a note prevents the form submission from reloading the editor', () => {
  const addNoteHandler = /async function handleAddNote\(event\) \{([\s\S]*?)\n {2}\}/.exec(app)?.[1]

  assert.ok(addNoteHandler)
  assert.match(addNoteHandler, /^\s*event\.preventDefault\(\)/)
})
