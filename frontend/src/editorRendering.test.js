import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const appStyles = readFileSync(new URL('./App.css', import.meta.url), 'utf8')
const scoreRenderer = readFileSync(new URL('./ScoreRenderer.jsx', import.meta.url), 'utf8')

test('the imported-score renderer uses a white, scrollable notation surface', () => {
  const scoreScrollStyles = /\.score-scroll\s*\{([^}]+)\}/.exec(appStyles)?.[1]

  assert.match(scoreRenderer, /className="score-scroll"/)
  assert.ok(scoreScrollStyles)
  assert.match(scoreScrollStyles, /background-color:\s*#ffffff/i)
  assert.match(scoreScrollStyles, /overflow:\s*auto/i)
})
