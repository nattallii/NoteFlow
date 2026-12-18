import assert from 'node:assert/strict'
import test from 'node:test'

import { durationFromDivisions, getSelectedTone, normalizeElement, notePropertyChanges } from './editorElements.js'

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

test('preserves grace-note attributes while keeping its duration zero', () => {
  const element = normalizeElement({
    id: 'Voice-m15-note-31',
    kind: 'note',
    pitch: 'D',
    octave: 5,
    accidental: '',
    duration: 0,
    quarter_length: 0,
    type: 'eighth',
    grace: true,
    slash: true,
    dotted: false,
  }, 0)

  assert.equal(element.kind, 'note')
  assert.equal(element.duration, 0)
  assert.equal(element.grace, true)
  assert.equal(element.slash, true)
  assert.equal(element.type, 'eighth')
  assert.equal(element.pitch, 'D')
  assert.equal(element.octave, 5)
})

test('converts MusicXML division units to quarter-note durations', () => {
  assert.equal(durationFromDivisions('6', 4), 1.5)
  assert.equal(durationFromDivisions('2', 4), 0.5)
  assert.throws(() => durationFromDivisions('', 4), /Неприпустима тривалість/)
})

test('sends only changed properties and preserves a chord tone accidental on pitch edits', () => {
  const element = normalizeElement({
    id: 'chord', kind: 'chord', pitch: 'F#4.C5',
    pitch_accidentals: ['sharp', null], tone_ids: ['sharp', 'plain'],
    duration: 1.5, type: 'quarter', dotted: true,
  }, 0)
  assert.deepEqual(notePropertyChanges(element, 'plain', {
    pitch: 'C', octave: 5, accidental: '', duration: 1.5,
  }), {})
  assert.deepEqual(notePropertyChanges(element, 'sharp', {
    pitch: 'G', octave: 4, accidental: 'sharp', duration: 1.5,
  }), { pitch: 'G', accidental: 'sharp' })
  assert.deepEqual(notePropertyChanges(element, 'sharp', {
    pitch: 'F', octave: 3, accidental: '', duration: 1,
  }), { accidental: null, octave: 3, quarter_length: 1 })
})

test('does not turn a grace note into a timed note during pitch edits', () => {
  const grace = normalizeElement({
    id: 'grace',
    kind: 'note',
    pitch: 'D',
    octave: 5,
    duration: 0,
    type: 'eighth',
    grace: true,
    slash: true,
  }, 0)

  assert.deepEqual(notePropertyChanges(grace, 'grace', {
    pitch: 'E', octave: 5, accidental: '', duration: 1,
  }), { pitch: 'E', accidental: null })
})
