import { memo, useEffect, useRef } from 'react'
import { prepareNotation, splitGap } from './scoreNotation'
import useContainerWidth from './useContainerWidth'
import { commitRender, createRenderStage, selectAtEvent, showSelection } from './notationInteraction'

const MEASURE_WIDTH = 230
const STAFF_HEIGHT = 150
const MEASURES_PER_SYSTEM = 4
const ACCIDENTALS = new Set(['#', 'b', 'n', '##', 'bb'])

function createTickables(elements, clef, Vex) {
  const byVoice = new Map()
  for (const element of elements) {
    if (!byVoice.has(element.voiceId)) byVoice.set(element.voiceId, [])
    byVoice.get(element.voiceId).push(element)
  }

  return [...byVoice.values()].map((voiceElements) => {
    const tickables = []
    const selectableNotes = []
    let cursor = 0
    let pendingGrace = []
    for (const element of voiceElements.sort((left, right) => left.offset - right.offset)) {
      if (!Number.isFinite(element.offset) || element.offset < 0 ||
          (!element.grace && element.quarterLength <= 0)) {
        throw new Error(`Неприпустимий ритм елемента нотації ${element.id}.`)
      }
      if (element.offset < cursor - 0.0001) {
        if (!element.grace) {
        throw new Error(`Накладені ноти в одному голосі не підтримуються (${element.id}).`)
        }
      }
      if (element.grace) {
        const grace = new Vex.GraceNote({
          keys: element.keys,
          duration: element.duration.replace(/d$/, ''),
          clef,
          slash: element.slash,
        })
        element.accidentals.forEach((accidental, index) => {
          if (accidental) {
            if (!ACCIDENTALS.has(accidental)) {
              throw new Error(`Непідтримувана альтерація "${accidental}" у елементі ${element.id}.`)
            }
            grace.addModifier(new Vex.Accidental(accidental), index)
          }
        })
        pendingGrace.push(grace)
        selectableNotes.push({ element, note: grace })
        continue
      }
      for (const duration of splitGap(element.offset - cursor)) {
        tickables.push(new Vex.GhostNote(duration))
      }

      const note = new Vex.StaveNote({
        keys: element.kind === 'rest'
          ? [clef === 'bass' ? 'd/3' : clef === 'alto' ? 'c/4' : 'b/4']
          : element.keys,
        duration: element.duration,
        clef,
        autoStem: true,
      })
      element.accidentals.forEach((accidental, index) => {
        if (accidental) {
          if (!ACCIDENTALS.has(accidental)) {
            throw new Error(`Непідтримувана альтерація "${accidental}" у елементі ${element.id}.`)
          }
          note.addModifier(new Vex.Accidental(accidental), index)
        }
      })
      if (element.dotted) {
        const dotCount = Math.max(1, Number(element.dots) || 1)
        for (let dotIndex = 0; dotIndex < dotCount; dotIndex += 1) {
          note.addModifier(new Vex.Dot(), 0)
        }
      }
      if (pendingGrace.length > 0 && Vex.GraceNoteGroup) {
        note.addModifier(new Vex.GraceNoteGroup(pendingGrace, true))
        pendingGrace = []
      }
      tickables.push(note)
      selectableNotes.push({ element, note })
      cursor = element.offset + element.quarterLength
    }
    if (pendingGrace.length > 0) {
      tickables.push(...pendingGrace)
    }
    return { tickables, selectableNotes }
  })
}

async function drawNotation(container, notation, containerWidth, isCancelled, onDiagnostics) {
  const prepared = prepareNotation(notation)
  if (prepared.diagnostics?.length > 0) {
    onDiagnostics(prepared.diagnostics)
  }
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
              note.getSVGElement()?.setAttribute('data-notation-id', element.id)
              const x = note.getAbsoluteX()
              const ys = note.getYs()
              const count = element.keys.length
              for (let index = 0; index < count; index += 1) {
                hitTargets.push({
                  id: element.kind === 'chord'
                    ? element.toneIds[index] || element.id
                    : element.id,
                  groupId: element.id,
                  x: x + 6,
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

function ScoreRenderer({ notation, selectedElementId, onSelectElement }) {
  const containerRef = useRef(null)
  const errorRef = useRef(null)
  const hitTargetsRef = useRef([])
  const selectedRef = useRef(selectedElementId)
  const containerWidth = useContainerWidth(containerRef)

  useEffect(() => {
    selectedRef.current = selectedElementId
    showSelection(containerRef.current, hitTargetsRef.current, selectedElementId)
  }, [selectedElementId])

  useEffect(() => {
    const container = containerRef.current
    const errorElement = errorRef.current
    if (!container || !errorElement || !notation) return
    errorElement.hidden = true
    errorElement.textContent = ''
    let cancelled = false
    async function render() {
      try {
        const stage = createRenderStage()
        try {
          const hitTargets = await drawNotation(
            stage,
            notation,
            containerWidth,
            () => cancelled,
            (diagnostics) => {
              const summary = diagnostics.map((item) =>
                `Елемент ${item.id} (партія ${item.part}, такт ${item.measure}): ${item.message}`
              ).join('\n')
              console.warn('Notation element diagnostics:', diagnostics)
              errorElement.textContent = summary
              errorElement.hidden = false
            },
          )
          if (cancelled) return
          commitRender(container, stage)
          container.style.visibility = ''
          hitTargetsRef.current = hitTargets
          showSelection(container, hitTargets, selectedRef.current)
        } finally {
          stage.remove()
        }

      } catch (error) {
        if (cancelled) return
        console.error('Could not render score notation:', error)
        container.style.visibility = 'hidden'
        errorElement.textContent = error instanceof Error
          ? error.message
          : 'Не вдалося відобразити партитуру.'
        errorElement.hidden = false
      }
    }
    void render()
    return () => {
      cancelled = true
    }
  }, [notation, containerWidth])

  function handleCanvasClick(event) {
    selectAtEvent(event, containerRef.current, hitTargetsRef.current, onSelectElement)
  }

  return (
    <div className="score-frame">
      <p className="error-message" role="alert" ref={errorRef} hidden />
      <div
        className="score-scroll"
        ref={containerRef}
        onClick={handleCanvasClick}
        aria-label="Розпізнаний нотний аркуш"
      />
      <p className="score-note">
        Оригінальний MusicXML зберігається разом із партитурою. Редакторські позначки та складна
        нотація, які не підтримує API нотного запису, тут не відображаються.
      </p>
    </div>
  )
}

export default memo(ScoreRenderer)
