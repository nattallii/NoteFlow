import { useEffect, useRef } from 'react'
import { prepareNotation, splitGap } from './scoreNotation'
import useContainerWidth from './useContainerWidth'

const MEASURE_WIDTH = 230
const STAFF_HEIGHT = 150
const MEASURES_PER_SYSTEM = 4
const ACCIDENTALS = new Set(['#', 'b', 'n', '##', 'bb'])

function createTickables(elements, clef, Vex, selectedElementId) {
  const byVoice = new Map()
  for (const element of elements) {
    if (!byVoice.has(element.voiceId)) byVoice.set(element.voiceId, [])
    byVoice.get(element.voiceId).push(element)
  }

  return [...byVoice.values()].map((voiceElements) => {
    const tickables = []
    const selectableNotes = []
    let cursor = 0
    for (const element of voiceElements.sort((left, right) => left.offset - right.offset)) {
      if (!Number.isFinite(element.offset) || element.offset < 0 || element.quarterLength <= 0) {
        throw new Error(`Invalid rhythm for notation element ${element.id}.`)
      }
      if (element.offset < cursor - 0.0001) {
        throw new Error(`Overlapping notes in one voice are not supported (${element.id}).`)
      }
      for (const duration of splitGap(element.offset - cursor)) {
        tickables.push(new Vex.GhostNote(duration))
      }

      const note = new Vex.StaveNote({
        keys: element.keys,
        duration: element.duration,
        clef,
        autoStem: true,
      })
      element.accidentals.forEach((accidental, index) => {
        if (accidental) {
          if (!ACCIDENTALS.has(accidental)) {
            throw new Error(`Unsupported accidental "${accidental}" on ${element.id}.`)
          }
          note.addModifier(new Vex.Accidental(accidental), index)
        }
      })
      if (element.dotted) note.addModifier(new Vex.Dot(), 0)
      if (
        selectedElementId === element.id ||
        element.toneIds?.includes(selectedElementId)
      ) {
        note.setStyle({ fillStyle: '#6d28d9', strokeStyle: '#6d28d9' })
      }
      tickables.push(note)
      selectableNotes.push({ element, note })
      cursor = element.offset + element.quarterLength
    }
    return { tickables, selectableNotes }
  })
}

async function drawNotation(container, notation, selectedElementId, containerWidth, isCancelled) {
  const prepared = prepareNotation(notation)
  const Vex = await import('vexflow/bravura')
  if (isCancelled()) return []
  const maxMeasuresInSystem = Math.max(1, ...prepared.parts.map((part) => (
    Math.min(MEASURES_PER_SYSTEM, part.measures.length)
  )))
  const width = Math.max(containerWidth, 50 + maxMeasuresInSystem * MEASURE_WIDTH)
  const systemsByPart = prepared.parts.map((part) => (
    Math.ceil(part.measures.length / MEASURES_PER_SYSTEM)
  ))
  const height = 50 + prepared.parts.reduce((total, part, index) => {
    const staffCount = new Set(part.measures.flatMap((measure) => (
      measure.elements.map((element) => element.staff).filter(Boolean)
    ))).size || 1
    return total + staffCount * systemsByPart[index] * STAFF_HEIGHT
  }, 0)
  const renderer = new Vex.Renderer(container, Vex.Renderer.Backends.SVG)
  renderer.resize(width, height)
  // VexFlow sets the host width as well as the SVG width; leave the host responsive.
  container.style.width = ''
  const context = renderer.getContext()
  const hitTargets = []

  let nextPartY = 25
  prepared.parts.forEach((part) => {
    const staffNumbers = part.measures.some((measure) => (
      measure.elements.some((element) => element.staff)
    ))
      ? [...new Set([
        ...part.measures.flatMap((measure) => measure.elements
          .map((element) => element.staff)
          .filter(Boolean)),
      ])].sort((left, right) => left - right)
      : [1]
    const systems = Math.ceil(part.measures.length / MEASURES_PER_SYSTEM)
    context.save()
    context.setFont('Arial', 13, 'bold')
    context.fillText(part.name, 12, nextPartY - 5)
    context.restore()

    for (let systemIndex = 0; systemIndex < systems; systemIndex += 1) {
      const systemMeasures = part.measures.slice(
        systemIndex * MEASURES_PER_SYSTEM,
        (systemIndex + 1) * MEASURES_PER_SYSTEM,
      )
      const measureWidth = (width - 50) / systemMeasures.length
      staffNumbers.forEach((staffNumber, staffIndex) => {
        const y = nextPartY + staffIndex * STAFF_HEIGHT
        systemMeasures.forEach((measure, measureIndex) => {
          const stave = new Vex.Stave(
            15 + measureIndex * measureWidth,
            y,
            measureWidth,
          )
          stave.setMeasure(measure.number)
          if (staffIndex === 0) {
            const previousMeasure = measureIndex > 0 ? systemMeasures[measureIndex - 1] : null
            if (measureIndex === 0 || previousMeasure?.clef !== measure.clef) {
              stave.addClef(measure.clef)
            }
            if (measureIndex === 0 || previousMeasure?.keySignature !== measure.keySignature) {
              if (measure.keySignature) stave.addKeySignature(measure.keySignature)
            }
            if (measureIndex === 0 || previousMeasure?.timeSignature !== measure.timeSignature) {
              if (measure.timeSignature) stave.addTimeSignature(measure.timeSignature)
            }
          }
          stave.setContext(context).draw()

          const staffElements = measure.elements.filter((element) => (
            element.staff === staffNumber
          ))
          const tickableGroups = createTickables(
            staffElements,
            measure.clef,
            Vex,
            selectedElementId,
          )
          if (tickableGroups.length === 0) return
          const voices = tickableGroups.map((tickables) => {
            const [beats, beatValue] = String(measure.timeSignature || '4/4')
              .split('/')
              .map(Number)
            const voice = new Vex.Voice({
              num_beats: beats || 4,
              beat_value: beatValue || 4,
            }).setStrict(false)
            voice.addTickables(tickables.tickables)
            return voice
          })
          new Vex.Formatter().joinVoices(voices).format(voices, measureWidth - 60)
          voices.forEach((voice) => voice.draw(context, stave))
          tickableGroups.forEach(({ selectableNotes }) => {
            selectableNotes.forEach(({ element, note }) => {
              const x = note.getAbsoluteX()
              const ys = note.getYs()
              const count = element.keys.length
              for (let index = 0; index < count; index += 1) {
                hitTargets.push({
                  id: element.kind === 'chord'
                    ? element.toneIds[index] || element.id
                    : element.id,
                  x,
                  y: ys[index] ?? ys[0] ?? y + 40,
                })
              }
            })
          })
        })
      })
      nextPartY += staffNumbers.length * STAFF_HEIGHT
    }
  })
  return hitTargets
}

export default function ScoreRenderer({ notation, selectedElementId, onSelectElement }) {
  const containerRef = useRef(null)
  const errorRef = useRef(null)
  const hitTargetsRef = useRef([])
  const containerWidth = useContainerWidth(containerRef)

  useEffect(() => {
    const container = containerRef.current
    const errorElement = errorRef.current
    if (!container || !errorElement || !notation) return
    container.replaceChildren()
    hitTargetsRef.current = []
    errorElement.hidden = true
    errorElement.textContent = ''
    let cancelled = false
    async function render() {
      try {
        const hitTargets = await drawNotation(
          container,
          notation,
          selectedElementId,
          containerWidth,
          () => cancelled,
        )
        if (cancelled) return
        hitTargetsRef.current = hitTargets
      } catch (error) {
        if (cancelled) return
        console.error('Could not render score notation:', error)
        container.replaceChildren()
        errorElement.textContent = error instanceof Error
          ? error.message
          : 'The score could not be rendered.'
        errorElement.hidden = false
      }
    }
    void render()
    return () => {
      cancelled = true
      container.replaceChildren()
    }
  }, [notation, selectedElementId, containerWidth])

  function handleCanvasClick(event) {
    if (!onSelectElement) return
    const svg = containerRef.current?.querySelector('svg')
    if (!svg) return
    const bounds = svg.getBoundingClientRect()
    const width = svg.viewBox?.baseVal?.width || bounds.width || 1
    const height = svg.viewBox?.baseVal?.height || bounds.height || 1
    const scaleX = width / (bounds.width || 1)
    const scaleY = height / (bounds.height || 1)
    const x = (event.clientX - bounds.left) * scaleX
    const y = (event.clientY - bounds.top) * scaleY
    let closest = null
    let closestDistance = Infinity
    for (const target of hitTargetsRef.current) {
      const distance = Math.hypot(target.x - x, (target.y - y) * 0.8)
      if (distance < closestDistance) {
        closestDistance = distance
        closest = target
      }
    }
    if (closest && closestDistance <= 36) onSelectElement(closest.id)
  }

  return (
    <div className="score-frame">
      <p className="error-message" role="alert" ref={errorRef} hidden />
      <div
        className="score-scroll"
        ref={containerRef}
        onClick={handleCanvasClick}
        aria-label="Recognized sheet music"
      />
      <p className="score-note">
        The original MusicXML remains stored with the score. Editorial marks and advanced notation
        not represented by the notation API are not drawn here.
      </p>
    </div>
  )
}
