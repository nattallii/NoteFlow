import assert from 'node:assert/strict'
import test from 'node:test'

import { findNextAvailablePosition } from './noteInsertion.js'

const notation = {
  time_signature: '4/4',
  parts: [{
    id: 'P1',
    measures: [{
      number: 1,
      time_signature: '4/4',
      elements: [
        { voice_id: '1', offset: 0, duration: 1 },
        { kind: 'rest', voice_id: '1', offset: 1, duration: 1 },
        { voice_id: '1', offset: 2, duration: 1 },
        { voice_id: '2', offset: 0, duration: 2 },
      ],
    }],
  }],
}

test('finds the first gap that fits a new note in the selected voice', () => {
  assert.equal(findNextAvailablePosition(notation, 'P1', 1, '1', 1), 1)
  assert.equal(findNextAvailablePosition(notation, 'P1', 1, '1', 0.5), 1)
  assert.equal(findNextAvailablePosition(notation, 'P1', 1, '2', 1), 2)
})

test('starts at zero for an empty measure and reports the end when no room remains', () => {
  const empty = { parts: [{ id: 'P1', measures: [{ number: 1, elements: [] }] }] }
  assert.equal(findNextAvailablePosition(empty, 'P1', 1, '1', 1), 0)
  assert.equal(findNextAvailablePosition(notation, 'P1', 1, '1', 2), 3)
})
