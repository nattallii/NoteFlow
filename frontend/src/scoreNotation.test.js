import assert from 'node:assert/strict'
import test from 'node:test'

import { prepareNotation, splitGap } from './scoreNotation.js'

const notation = {
  score_id: 'score-1',
  revision: 1,
  parts: [{
    id: 'P1',
    name: 'Piano',
    measures: [{
      number: 1,
      clef: 'G',
      key_signature: 'C',
      time_signature: '4/4',
      elements: [
        {
          id: 'P1-m1-note-1',
          kind: 'note',
          pitch: 'F#',
          octave: 4,
          accidental: 'sharp',
          duration: 1,
          type: 'quarter',
          dotted: false,
          offset: 0,
          voice_id: null,
        },
        {
          id: 'P1-m1-chord-1',
          kind: 'chord',
          pitch: 'C4.E4.G4',
          octave: 4,
          accidental: null,
          duration: 1,
          type: 'quarter',
          dotted: false,
          offset: 1,
          voice_id: null,
        },
        {
          id: 'P1-m1-rest-1',
          kind: 'rest',
          pitch: null,
          octave: null,
          accidental: null,
          duration: 2,
          type: 'half',
          dotted: false,
          offset: 2,
          voice_id: null,
        },
      ],
    }],
  }],
}

test('maps recognized notes, chords, rests, IDs, and clef to VexFlow input', () => {
  const prepared = prepareNotation(notation)
  const elements = prepared.parts[0].measures[0].elements

  assert.equal(prepared.noteCount, 2)
  assert.equal(prepared.parts[0].measures[0].clef, 'treble')
  assert.deepEqual(elements[0].keys, ['f#/4'])
  assert.deepEqual(elements[1].keys, ['c/4', 'e/4', 'g/4'])
  assert.equal(elements[2].duration, 'hr')
  assert.deepEqual(elements.map((element) => element.id), [
    'P1-m1-note-1',
    'P1-m1-chord-1',
    'P1-m1-rest-1',
  ])
})

test('does not invent notation when a recognition result contains no notes', () => {
  const empty = structuredClone(notation)
  empty.parts[0].measures[0].elements = [
    { ...empty.parts[0].measures[0].elements[2] },
  ]

  assert.throws(() => prepareNotation(empty), /no notes or chords/)
})

test('rejects unsupported durations rather than silently dropping elements', () => {
  const unsupported = structuredClone(notation)
  unsupported.parts[0].measures[0].elements[0].type = 'complex'

  assert.throws(() => prepareNotation(unsupported), /Unsupported notation element or duration/)
})

test('splits empty rhythmic space into VexFlow rests', () => {
  assert.deepEqual(splitGap(2.25), ['h', '16'])
  assert.deepEqual(splitGap(0), [])
  assert.throws(() => splitGap(0.3333), /Unsupported rhythmic gap/)
})

test('deduplicates accidental repeated element IDs without changing real parts', () => {
  const duplicate = structuredClone(notation)
  duplicate.parts[0].measures[0].elements.push({
    ...duplicate.parts[0].measures[0].elements[0],
  })

  const prepared = prepareNotation(duplicate)
  assert.equal(prepared.parts[0].measures[0].elements.length, 3)
  assert.equal(prepared.noteCount, 2)
})

test('preserves staff and voice identifiers in prepared notation', () => {
  const staffNotation = structuredClone(notation)
  staffNotation.parts[0].measures[0].elements.forEach((element) => {
    element.staff = 2
    element.voice_id = '2'
  })

  const prepared = prepareNotation(staffNotation)
  assert.deepEqual(
    prepared.parts[0].measures[0].elements.map((element) => element.staff),
    [2, 2, 2],
  )
  assert.deepEqual(
    prepared.parts[0].measures[0].elements.map((element) => element.voiceId),
    ['2', '2', '2'],
  )
})
