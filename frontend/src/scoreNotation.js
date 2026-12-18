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
    throw new Error(`Непідтримувана висота ноти в розпізнаній партитурі: ${value || '(порожньо)'}`)
  }

  const embeddedAccidental = (match[2] ?? '').replaceAll('-', 'b')
  const octave = match[3] ?? fallbackOctave
  if (octave === undefined || octave === null || !Number.isInteger(Number(octave))) {
    throw new Error(`Для розпізнаної висоти ноти не вказано октаву: ${value}`)
  }
  const accidentalValue = embeddedAccidental || explicitAccidental
  const accidental = accidentalValue
    ? ACCIDENTAL_ALIASES[String(accidentalValue).toLowerCase()]
    : null
  if (accidentalValue && !accidental) {
    throw new Error(`Непідтримуваний знак альтерації в розпізнаній партитурі: ${accidentalValue}`)
  }
  return {
    key: `${match[1].toLowerCase()}/${Number(octave)}`,
    accidental,
  }
}

function parseElement(element) {
  const isGrace = element.grace === true || element.is_grace === true;
  if (!element.id || (!isGrace && (!element.type || !DURATION_TOKENS[element.type]))) {
    throw new Error(`Непідтримуваний елемент нотації або тривалість: ${element.id || '(ID відсутній)'}`)
  }

  const graceType = DURATION_TOKENS[element.type] || '8'
  const duration = isGrace
    ? `${graceType}${element.dotted ? 'd' : ''}`
    : `${DURATION_TOKENS[element.type]}${element.dotted ? 'd' : ''}`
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
      grace: false,
      slash: false,
      dots: Number(element.dots) || (element.dotted ? 1 : 0),
      tie: element.tie ? String(element.tie) : null,
      tuplets: Array.isArray(element.tuplets) ? element.tuplets : [],
      sourceId: element.source_id ? String(element.source_id) : null,
    }
  }

  if (element.kind !== 'note' && element.kind !== 'chord') {
    throw new Error(`Непідтримуваний тип елемента нотації: ${element.kind}`)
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
    grace: isGrace,
    slash: isGrace ? Boolean(element.slash) : false,
    dots: Number(element.dots) || (element.dotted ? 1 : 0),
    tie: element.tie ? String(element.tie) : null,
    tuplets: Array.isArray(element.tuplets) ? element.tuplets : [],
    sourceId: element.source_id ? String(element.source_id) : null,
  }
}

export function prepareNotation(notation) {
  if (!notation || !Array.isArray(notation.parts) || notation.parts.length === 0) {
    throw new Error('Імпортована партитура не містить партій для відображення.')
  }

  let noteCount = 0
  const seenElementIds = new Set()
  const diagnostics = []
  const parts = notation.parts.map((part) => {
    if (!Array.isArray(part.measures) || part.measures.length === 0) {
      throw new Error(`Партія "${part.name || part.id}" не містить тактів.`)
    }
    return {
      id: part.id,
      name: part.name || part.id,
      measures: part.measures.map((measure) => {
        const clef = CLEFS[measure.clef]
        if (!clef) {
          throw new Error(`Непідтримуваний або відсутній ключ у такті ${measure.number}.`)
        }
        if (!Array.isArray(measure.elements)) {
          throw new Error(`Такт ${measure.number} містить неприпустимі дані нотації.`)
        }
        const elements = measure.elements
          .filter((element) => Boolean(element.id))
          .map((element, elementIndex) => {
            const sourceId = String(element.source_id || element.id)
            let stableId = String(element.id)
            const stableKey = `${part.id}:${stableId}`
            if (seenElementIds.has(stableKey)) {
              stableId = `${stableId}-duplicate-${elementIndex + 1}`
              while (seenElementIds.has(`${part.id}:${stableId}`)) {
                stableId = `${stableId}-x`
              }
            }
            seenElementIds.add(`${part.id}:${stableId}`)
            try {
              return parseElement({
                ...element,
                id: stableId,
                source_id: sourceId,
              })
            } catch (error) {
              diagnostics.push({
                id: sourceId,
                part: part.name || part.id,
                measure: measure.number,
                message: error instanceof Error ? error.message : String(error),
              })
              return null
            }
          })
          .filter(Boolean)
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

  return { ...notation, parts, noteCount, diagnostics }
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
      throw new Error(`Непідтримувана ритмічна пауза тривалістю ${quarterLength} чвертей.`)
    }
    gaps.push(match[1])
    remaining = Math.round((remaining - match[0]) * 10000) / 10000
  }
  return gaps
}
