import assert from 'node:assert/strict'
import test from 'node:test'
import VexFlow from 'vexflow'

import {
  prepareNotation,
  splitGap,
  toVexKeySignature,
  toVexNoteKey,
} from './scoreNotation.js'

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
  assert.deepEqual(elements[0].keys, ['f/4'])
  assert.deepEqual(elements[0].accidentals, ['#'])
  assert.deepEqual(elements[1].keys, ['c/4', 'e/4', 'g/4'])
  assert.equal(elements[2].duration, 'hr')
  assert.deepEqual(elements.map((element) => element.id), [
    'P1-m1-note-1',
    'P1-m1-chord-1',
    'P1-m1-rest-1',
  ])
})

test('renders a score containing only rests', () => {
  const empty = structuredClone(notation)
  empty.parts[0].measures[0].elements = [
    { ...empty.parts[0].measures[0].elements[2] },
  ]

  const prepared = prepareNotation(empty)
  assert.equal(prepared.noteCount, 0)
  assert.equal(prepared.parts[0].measures[0].elements[0].kind, 'rest')
})

test('rejects unsupported durations rather than silently dropping elements', () => {
  const unsupported = structuredClone(notation)
  unsupported.parts[0].measures[0].elements[0].type = 'complex'

  assert.throws(() => prepareNotation(unsupported), /Непідтримуваний елемент нотації/)
})

test('splits empty rhythmic space into VexFlow rests', () => {
  assert.deepEqual(splitGap(2.25), ['h', '16'])
  assert.deepEqual(splitGap(0), [])
  assert.throws(() => splitGap(0.3333), /Непідтримувана ритмічна пауза/)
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

test('maps written key signatures to valid VexFlow names', () => {
  assert.equal(toVexKeySignature('C'), 'C')
  assert.equal(toVexKeySignature('Bb'), 'Bb')
  assert.equal(toVexKeySignature('B-'), 'Bb')
  assert.equal(toVexKeySignature('F#'), 'F#')
  assert.equal(toVexKeySignature('Db major'), 'Db')
  assert.equal(toVexKeySignature('unsupported'), 'C')
})

test('converts pitch spelling into valid VexFlow keys and separate accidentals', () => {
  assert.deepEqual(toVexNoteKey('B-4'), { key: 'b/4', accidental: 'b' })
  assert.deepEqual(toVexNoteKey('F#', 5), { key: 'f/5', accidental: '#' })
  assert.deepEqual(toVexNoteKey('C', 4, 'natural'), { key: 'c/4', accidental: 'n' })
  assert.deepEqual(toVexNoteKey('D', 3, 'double-flat'), { key: 'd/3', accidental: 'bb' })
  assert.deepEqual(toVexNoteKey('F sharp 5'), { key: 'f/5', accidental: '#' })
  assert.throws(() => toVexNoteKey('H4'), /Непідтримувана висота ноти/)
})

test('converted flat and sharp notes are accepted by VexFlow', () => {
  const VF = VexFlow.Flow || VexFlow
  for (const spelling of ['B-4', 'F#5']) {
    const converted = toVexNoteKey(spelling)
    const note = new VF.StaveNote({
      keys: [converted.key],
      duration: 'q',
      clef: 'treble',
    })
    if (converted.accidental) {
      note.addModifier(new VF.Accidental(converted.accidental), 0)
    }
    assert.deepEqual(note.getKeys(), [converted.key])
  }
})
