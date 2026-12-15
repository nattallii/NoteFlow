const DURATION_TOKENS = {
  whole: 'w',
  half: 'h',
  quarter: 'q',
  eighth: '8',
  '16th': '16',
  '32nd': '32',
  '64th': '64',
  '128th': '128',
  '256th': '256',
}

const CLEFS = {
  G: 'treble',
  F: 'bass',
  C: 'alto',
  percussion: 'percussion',
}

const ACCIDENTAL_ALIASES = {
  '#': '#',
  '♯': '#',
  sharp: '#',
  '+': '#',
  b: 'b',
  '♭': 'b',
  flat: 'b',
  '-': 'b',
  '##': '##',
  '𝄪': '##',
  'double-sharp': '##',
  bb: 'bb',
  '♭♭': 'bb',
  'double-flat': 'bb',
  n: 'n',
  '♮': 'n',
  natural: 'n',
}

export function toVexKeySignature(keySignature) {
  const raw = String(keySignature || 'C').trim()
  if (!raw) return 'C'
  const compact = raw.replace(/\s+/g, '').replace(/major|minor/gi, '').toUpperCase()
  const aliases = {
    'BB': 'Bb',
    'EB': 'Eb',
    'AB': 'Ab',
    'DB': 'Db',
    'GB': 'Gb',
    'CB': 'Cb',
    'B-': 'Bb',
    'E-': 'Eb',
    'A-': 'Ab',
    'D-': 'Db',
    'G-': 'Gb',
    'C-': 'Cb',
  }
  let normalized = aliases[compact] || compact
  normalized = normalized
    .replace(/([A-G])-$/, '$1b')
    .replace(/SHARP/gi, '#')
    .replace(/FLAT/gi, 'b')
  const valid = new Set([
    'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#',
    'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb',
  ])
  return valid.has(normalized) ? normalized : 'C'
}

export function toVexNoteKey(value, fallbackOctave, explicitAccidental = null) {
  const normalizedValue = String(value ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/([A-Ga-g])sharp(-?\d+)?$/i, '$1#$2')
    .replace(/([A-Ga-g])flat(-?\d+)?$/i, '$1b$2')
  const match = /^([A-Ga-g])(##|bb|#|b|--|-)?(-?\d+)?$/.exec(normalizedValue)
  if (!match) {
    throw new Error(`Unsupported pitch in recognized score: ${value || '(empty)'}`)
  }

  const embeddedAccidental = (match[2] ?? '').replaceAll('-', 'b')
  const octave = match[3] ?? fallbackOctave
  if (octave === undefined || octave === null || !Number.isInteger(Number(octave))) {
    throw new Error(`Recognized pitch is missing an octave: ${value}`)
  }
  const accidentalValue = embeddedAccidental || explicitAccidental
  const accidental = accidentalValue
    ? ACCIDENTAL_ALIASES[String(accidentalValue).toLowerCase()]
    : null
  if (accidentalValue && !accidental) {
    throw new Error(`Unsupported accidental in recognized score: ${accidentalValue}`)
  }
  return {
    key: `${match[1].toLowerCase()}/${Number(octave)}`,
    accidental,
  }
}

function parseElement(element) {
  if (!element.id || !element.type || !DURATION_TOKENS[element.type]) {
    throw new Error(`Unsupported notation element or duration: ${element.id || '(missing id)'}`)
  }

  const duration = `${DURATION_TOKENS[element.type]}${element.dotted ? 'd' : ''}`
  if (element.kind === 'rest') {
    return {
      id: element.id,
      kind: element.kind,
      keys: ['b/4'],
      accidentals: [],
      duration: `${duration}r`,
      dotted: element.dotted,
      offset: element.offset,
      quarterLength: element.duration,
      voiceId: element.voice_id ?? 'default',
      staff: element.staff ?? 1,
      toneIds: Array.isArray(element.tone_ids) ? [...element.tone_ids] : [],
    }
  }

  if (element.kind !== 'note' && element.kind !== 'chord') {
    throw new Error(`Unsupported notation element kind: ${element.kind}`)
  }
  const pitches = element.kind === 'chord'
    ? (element.pitch ?? '').split('.').map((pitch, index) => (
      toVexNoteKey(pitch, undefined, element.pitch_accidentals?.[index])
    ))
    : [toVexNoteKey(
      `${element.pitch}${element.octave}`,
      undefined,
      element.pitch_accidentals?.[0] ?? element.accidental,
    )]

  return {
    id: element.id,
    kind: element.kind,
    keys: pitches.map((pitch) => pitch.key),
    accidentals: pitches.map((pitch) => pitch.accidental),
    duration,
    dotted: element.dotted,
    offset: element.offset,
    quarterLength: element.duration,
    voiceId: element.voice_id ?? 'default',
    staff: element.staff ?? 1,
    toneIds: Array.isArray(element.tone_ids) ? [...element.tone_ids] : [],
  }
}

export function prepareNotation(notation) {
  if (!notation || !Array.isArray(notation.parts) || notation.parts.length === 0) {
    throw new Error('The imported score contains no parts to render.')
  }

  let noteCount = 0
  const seenElementIds = new Set()
  const parts = notation.parts.map((part) => {
    if (!Array.isArray(part.measures) || part.measures.length === 0) {
      throw new Error(`Part "${part.name || part.id}" contains no measures.`)
    }
    return {
      id: part.id,
      name: part.name || part.id,
      measures: part.measures.map((measure) => {
        const clef = CLEFS[measure.clef]
        if (!clef) {
          throw new Error(`Unsupported or missing clef in measure ${measure.number}.`)
        }
        if (!Array.isArray(measure.elements)) {
          throw new Error(`Measure ${measure.number} has invalid notation data.`)
        }
        const elements = measure.elements
          .filter((element) => {
            if (!element.id) return false
            const stableKey = `${part.id}:${element.id}`
            if (seenElementIds.has(stableKey)) return false
            seenElementIds.add(stableKey)
            return true
          })
          .map(parseElement)
        noteCount += elements.filter((element) => element.kind !== 'rest').length
        return {
          number: measure.number,
          clef,
          keySignature: measure.key_signature,
          timeSignature: measure.time_signature,
          elements,
        }
      }),
    }
  })

  if (noteCount === 0) {
    throw new Error('Recognition produced no notes or chords to display.')
  }

  return { ...notation, parts, noteCount }
}

export function splitGap(quarterLength) {
  const values = [
    [4, 'w'],
    [3, 'hd'],
    [2, 'h'],
    [1.5, 'qd'],
    [1, 'q'],
    [0.75, '8d'],
    [0.5, '8'],
    [0.375, '16d'],
    [0.25, '16'],
    [0.1875, '32d'],
    [0.125, '32'],
    [0.0625, '64'],
    [0.03125, '128'],
    [0.015625, '256'],
  ]
  const gaps = []
  let remaining = quarterLength
  while (remaining > 0.0001) {
    const match = values.find(([value]) => value <= remaining + 0.0001)
    if (!match) {
      throw new Error(`Unsupported rhythmic gap of ${quarterLength} quarter notes.`)
    }
    gaps.push(match[1])
    remaining = Math.round((remaining - match[0]) * 10000) / 10000
  }
  return gaps
}
