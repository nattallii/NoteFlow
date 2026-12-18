export function durationToType(quarterLength) {
  const num = Number(quarterLength) || 1;
  if (num >= 4) return 'whole';
  if (num >= 2) return 'half';
  if (num >= 1) return 'quarter';
  if (num >= 0.5) return 'eighth';
  return '16th';
}

export function durationFromDivisions(duration, divisions) {
  const value = Number(duration);
  const unit = Number(divisions);
  if (!(value > 0 && unit > 0)) throw new Error('Неприпустима тривалість або кількість поділок у MusicXML.');
  return value / unit;
}

function normalizeTone(raw) {
  const rawPitch = String(raw?.pitch ?? raw?.step ?? 'C').trim();
  const match = /^([A-Ga-g])(##|bb|#|b|--|-|sharp|flat)?(-?\d+)?/i.exec(rawPitch);
  const pitch = (match?.[1] || 'C').toUpperCase();
  const accidentalSuffix = match?.[2] || '';
  let accidental = String(raw?.accidental ?? '');
  accidental = {
    '#': 'sharp', b: 'flat', n: 'natural', '♮': 'natural',
    '##': 'double-sharp', bb: 'double-flat',
  }[accidental] || accidental;
  if (!accidental) {
    accidental = {
      '#': 'sharp',
      sharp: 'sharp',
      b: 'flat',
      '-': 'flat',
      flat: 'flat',
      '##': 'double-sharp',
      '--': 'double-flat',
      bb: 'double-flat',
    }[accidentalSuffix.toLowerCase()] || '';
  }
  const octaveValue = Number(raw?.octave ?? match?.[3] ?? 4);
  return {
    pitch,
    octave: Number.isFinite(octaveValue) ? octaveValue : 4,
    accidental,
  };
}

export function normalizeElement(raw, index, fallbackMeasure = 1, fallbackPart = 'P1') {
  const isRest =
    raw.kind === 'rest' ||
    raw.is_rest === true ||
    String(raw.type || '').toLowerCase() === 'rest';
  const isGrace = raw.grace === true || raw.is_grace === true;
  const duration = isGrace
    ? 0
    : Number(raw.duration ?? raw.quarter_length ?? 1) || 1;

  if (isRest) {
    return {
      id: String(raw.id ?? raw.note_id ?? raw.rest_id ?? `rest-${fallbackMeasure}-${index + 1}`),
      kind: 'rest',
      pitch: null,
      octave: null,
      accidental: '',
      notes: [],
      duration,
      type: raw.type || 'rest',
      dotted: Boolean(raw.dotted),
      measure_number: Number(raw.measure_number ?? fallbackMeasure) || 1,
      part_id: String(raw.part_id ?? fallbackPart),
      voice_id: raw.voice_id ? String(raw.voice_id) : '1',
      offset: Number(raw.offset) || 0,
      staff: Number(raw.staff) || 1,
      tone_ids: Array.isArray(raw.tone_ids) ? raw.tone_ids.map(String) : [],
      grace: false,
      slash: false,
      dots: Number(raw.dots) || (raw.dotted ? 1 : 0),
      tie: raw.tie ? String(raw.tie) : null,
      tuplets: Array.isArray(raw.tuplets) ? raw.tuplets : [],
      source_id: raw.source_id ? String(raw.source_id) : null,
    };
  }

  const rawNotes = Array.isArray(raw.notes) && raw.notes.length > 0 ? raw.notes : null;
  const chordPitches = raw.kind === 'chord' && typeof raw.pitch === 'string'
    ? raw.pitch.split('.').map((pitch, toneIndex) => ({
        pitch,
        accidental: raw.pitch_accidentals?.[toneIndex],
      }))
    : null;
  const tones = rawNotes
    ? rawNotes.map(normalizeTone)
    : chordPitches
      ? chordPitches.map(normalizeTone)
      : [normalizeTone(raw)];

  const isChord = raw.kind === 'chord' || tones.length > 1;
  const primary = tones[0];

  return {
    id: String(raw.id ?? raw.note_id ?? raw.chord_id ?? `el-${fallbackMeasure}-${index + 1}`),
    kind: isChord ? 'chord' : 'note',
    pitch: primary.pitch,
    octave: primary.octave,
    accidental: primary.accidental,
    notes: tones,
    duration,
    type: raw.type || durationToType(duration),
    dotted: Boolean(raw.dotted),
    measure_number: Number(raw.measure_number ?? fallbackMeasure) || 1,
    part_id: String(raw.part_id ?? fallbackPart),
    voice_id: raw.voice_id ? String(raw.voice_id) : '1',
    offset: Number(raw.offset) || 0,
    staff: Number(raw.staff) || 1,
    tone_ids: Array.isArray(raw.tone_ids) ? raw.tone_ids.map(String) : [],
    grace: isGrace,
    slash: isGrace ? Boolean(raw.slash) : false,
    dots: Number(raw.dots) || (raw.dotted ? 1 : 0),
    tie: raw.tie ? String(raw.tie) : null,
    tuplets: Array.isArray(raw.tuplets) ? raw.tuplets : [],
    source_id: raw.source_id ? String(raw.source_id) : null,
  };
}

export function getSelectedTone(element, selectedId) {
  if (!element || element.kind === 'rest') return null;
  const toneIndex = element.tone_ids?.indexOf(selectedId) ?? -1;
  return toneIndex >= 0
    ? element.notes?.[toneIndex] || null
    : element.notes?.[0] || null;
}

export function notePropertyChanges(element, selectedId, properties) {
  const tone = getSelectedTone(element, selectedId);
  if (!tone) return {};
  const changes = {};
  if (properties.pitch !== tone.pitch) {
    changes.pitch = properties.pitch;
    changes.accidental = properties.accidental || null;
  } else if (properties.accidental !== tone.accidental) {
    changes.accidental = properties.accidental || null;
  }
  if (Number(properties.octave) !== tone.octave) changes.octave = Number(properties.octave);
  if (!element.grace && Number(properties.duration) !== element.duration) {
    changes.quarter_length = Number(properties.duration);
  }
  return changes;
}
