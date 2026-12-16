import assert from 'node:assert/strict'
import test from 'node:test'
import { findHitTarget } from './notationInteraction.js'

test('selects the closest note or rest and clears selection away from noteheads', () => {
  const targets = [
    { id: 'tone-low', x: 100, y: 120 },
    { id: 'tone-high', x: 100, y: 100 },
    { id: 'rest', x: 130, y: 110 },
    { id: 'next-measure', x: 250, y: 105 },
  ]
  assert.equal(findHitTarget(targets, 101, 100), 'tone-high')
  assert.equal(findHitTarget(targets, 101, 120), 'tone-low')
  assert.equal(findHitTarget(targets, 130, 110), 'rest')
  assert.equal(findHitTarget(targets, 250, 105), 'next-measure')
  assert.equal(findHitTarget(targets, 180, 110), '')
})
