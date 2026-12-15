import assert from 'node:assert/strict'
import test from 'node:test'

import { getSelectedTone, normalizeElement } from './editorElements.js'

test('preserves every chord tone and its stable backend tone ID', () => {
  const element = normalizeElement({
    id: 'P1-m1-chord-1',
    kind: 'chord',
    pitch: 'C4.E-4.G#5',
    octave: 5,
    pitch_accidentals: [null, 'flat', 'sharp'],
    tone_ids: ['tone-c', 'tone-e-flat', 'tone-g-sharp'],
    duration: 1,
  }, 0)

  assert.equal(element.id, 'P1-m1-chord-1')
  assert.deepEqual(element.tone_ids, ['tone-c', 'tone-e-flat', 'tone-g-sharp'])
  assert.deepEqual(element.notes, [
    { pitch: 'C', octave: 4, accidental: '' },
    { pitch: 'E', octave: 4, accidental: 'flat' },
    { pitch: 'G', octave: 5, accidental: 'sharp' },
  ])
  assert.deepEqual(getSelectedTone(element, 'tone-e-flat'), {
    pitch: 'E',
    octave: 4,
    accidental: 'flat',
  })
})

test('keeps octave zero when adapting backend notes for the editor', () => {
  const element = normalizeElement({
    id: 'P1-m1-note-1',
    kind: 'note',
    pitch: 'B-',
    octave: 0,
    accidental: 'flat',
    duration: 1,
  }, 0)

  assert.equal(element.octave, 0)
  assert.equal(element.notes[0].octave, 0)
  assert.equal(element.notes[0].accidental, 'flat')
})
