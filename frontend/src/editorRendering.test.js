import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const appStyles = readFileSync(new URL('./App.css', import.meta.url), 'utf8')
const app = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8')
const scoreRenderer = readFileSync(new URL('./ScoreRenderer.jsx', import.meta.url), 'utf8')
const fallbackRenderer = readFileSync(new URL('./components/VexFlowStaff.jsx', import.meta.url), 'utf8')
const resizeHook = readFileSync(new URL('./useContainerWidth.js', import.meta.url), 'utf8')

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
  assert.match(scoreRenderer, /\[notation, selectedElementId, containerWidth\]/)
})

test('both renderers redraw at container width and clean up resize observation', () => {
  assert.match(scoreRenderer, /Math\.max\(containerWidth,/)
  assert.match(fallbackRenderer, /Math\.max\(minWidth, containerWidth\)/)
  assert.match(fallbackRenderer, /keySignature, containerWidth\]/)
  assert.match(scoreRenderer, /container\.style\.width = ''/)
  assert.match(fallbackRenderer, /host\.style\.width = ''/)
  assert.match(resizeHook, /new ResizeObserver/)
  assert.match(resizeHook, /observer\.disconnect\(\)/)
  assert.match(resizeHook, /removeEventListener\('resize', measure\)/)
})

test('editor controls precede the notation and feedback is not a banner', () => {
  const project = app.indexOf('className={`project-tools')
  const toolbar = app.indexOf('className="action-toolbar"')
  const properties = app.indexOf('className={`card props-card')
  const staff = app.indexOf('className="card staff-card"')
  assert.ok(project >= 0 && project < toolbar && toolbar < properties && properties < staff)
  assert.doesNotMatch(app, /className="banner/)
  assert.match(app, /className="toast toast-error" role="alert"/)
})

test('adding a note prevents the form submission from reloading the editor', () => {
  const addNoteHandler = /async function handleAddNote\(event\) \{([\s\S]*?)\n {2}\}/.exec(app)?.[1]

  assert.ok(addNoteHandler)
  assert.match(addNoteHandler, /^\s*event\.preventDefault\(\)/)
})
