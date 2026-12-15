export function findNextAvailablePosition(
  notation,
  partId,
  measureNumber,
  voiceId,
  quarterLength,
) {
  const measure = notation?.parts
    ?.find((part) => String(part.id) === String(partId))
    ?.measures?.find((item) => Number(item.number) === Number(measureNumber));
  if (!measure) return 0;

  const duration = Number(quarterLength);
  if (!Number.isFinite(duration) || duration <= 0) return 0;

  const [beats, beatValue] = String(measure.time_signature || notation.time_signature || '4/4')
    .split('/')
    .map(Number);
  const measureLength = (beats || 4) * 4 / (beatValue || 4);
  const elements = (measure.elements || [])
    .filter((element) => (
      element.kind !== 'rest' &&
      String(element.voice_id || '1') === String(voiceId || '1')
    ))
    .map((element) => ({
      start: Number(element.offset) || 0,
      end: (Number(element.offset) || 0) + (Number(element.duration) || 0),
    }))
    .sort((left, right) => left.start - right.start);

  let position = 0;
  for (const element of elements) {
    if (element.start - position >= duration - 0.0001) return position;
    position = Math.max(position, element.end);
  }
  if (measureLength - position >= duration - 0.0001) return position;
  return position;
}
