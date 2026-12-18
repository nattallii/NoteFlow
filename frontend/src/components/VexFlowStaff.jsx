import { memo, useEffect, useRef } from 'react';
import VexFlow from 'vexflow';
import { toVexKeySignature, toVexNoteKey } from '../scoreNotation.js';
import useContainerWidth from '../useContainerWidth.js';
import { commitRender, createRenderStage, selectAtEvent, showSelection } from '../notationInteraction.js';

const VF = VexFlow.Flow || VexFlow;
const {
  Renderer,
  Stave,
  StaveNote,
  Voice,
  Formatter,
  Accidental,
  Dot,
  GraceNote,
  GraceNoteGroup,
} = VF;

const MAX_ELEMENTS_PER_ROW = 9;
const ELEMENTS_PER_MEASURE = 3;

function toVexDuration(element) {
  if (element.grace) {
    const types = { whole: 'w', half: 'h', quarter: 'q', eighth: '8', '16th': '16', '32nd': '32', '64th': '64' };
    const base = types[String(element.type || '').toLowerCase()] || '8';
    return `${base}${element.dotted ? 'd' : ''}`;
  }
  const t = String(element.type || '').toLowerCase();
  const dur = Number(element.duration) || 1;
  const types = { whole: 'w', half: 'h', quarter: 'q', eighth: '8', '8th': '8', '16th': '16', '32nd': '32', '64th': '64' };
  const base = types[t] || (dur >= 4 ? 'w' : dur >= 2 ? 'h' : dur >= 1 ? 'q' : dur >= 0.5 ? '8' : '16');
  return `${base}${element.dotted ? 'd' : ''}${element.kind === 'rest' ? 'r' : ''}`;
}

function getChordNotes(el, clef) {
  const defaultOctave = clef === 'bass' ? 3 : 4;
  const withDefaultOctave = (tone) => {
    const octave = Number(tone.octave);
    return toVexNoteKey(
      tone.pitch,
      Number.isFinite(octave) ? octave : defaultOctave,
      tone.accidental,
    );
  };
  if (Array.isArray(el.notes) && el.notes.length > 0) {
    return el.notes.map(withDefaultOctave);
  }
  return [withDefaultOctave({
    pitch: el.pitch || 'C',
    octave: el.octave,
    accidental: el.accidental,
  })];
}

function VexFlowStaff({
  elements,
  selectedElementId,
  onSelectElement,
  clef = 'treble',
  timeSignature = '4/4',
  keySignature = 'C',
}) {
  const containerRef = useRef(null);
  const hitTargetsRef = useRef([]);
  const selectedRef = useRef(selectedElementId);
  const hasElements = Array.isArray(elements) && elements.length > 0;
  const containerWidth = useContainerWidth(containerRef, hasElements);

  useEffect(() => {
    selectedRef.current = selectedElementId;
    showSelection(containerRef.current, hitTargetsRef.current, selectedElementId);
  }, [selectedElementId]);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    const safeElements = Array.isArray(elements) ? elements : [];
    if (safeElements.length === 0) return;
    const stage = createRenderStage();
    const hitTargets = [];
    try {
      const rows = [];
      for (let i = 0; i < safeElements.length; i += MAX_ELEMENTS_PER_ROW) {
        rows.push(safeElements.slice(i, i + MAX_ELEMENTS_PER_ROW));
      }

      const rowHeight = 136;
      const topPadding = 12;
      const leftMargin = 14;
      const maxMeasuresInRow = Math.min(3, Math.ceil(safeElements.length / ELEMENTS_PER_MEASURE));
      const minWidth = leftMargin + 285 + 225 * (maxMeasuresInRow - 1) + 20;
      const totalWidth = Math.max(minWidth, containerWidth);
      const totalHeight = topPadding + rows.length * rowHeight + 12;

      const backend = Renderer.Backends?.SVG ?? 2;
      const renderer = new Renderer(stage, backend);
      renderer.resize(totalWidth, totalHeight);
      // VexFlow sets the host width as well as the SVG width; leave the host responsive.
      stage.style.width = '';
      const context = renderer.getContext();

      const [beatsStr, beatTypeStr] = String(timeSignature || '4/4').split('/');
      const numBeats = Number(beatsStr) || 4;
      const beatValue = Number(beatTypeStr) || 4;

      rows.forEach((rowElements, rowIdx) => {
        const measuresInRow = [];
        for (let i = 0; i < rowElements.length; i += ELEMENTS_PER_MEASURE) {
          measuresInRow.push(rowElements.slice(i, i + ELEMENTS_PER_MEASURE));
        }
        const extraWidth = (
          totalWidth - leftMargin - 20 - 285 - 225 * (measuresInRow.length - 1)
        ) / measuresInRow.length;
        const firstMeasureWidth = 285 + extraWidth;
        const regularMeasureWidth = 225 + extraWidth;

        const rowBaseY = topPadding + rowIdx * rowHeight + 24;
        let cursorX = leftMargin;

        measuresInRow.forEach((group, mIdx) => {
          const mWidth = mIdx === 0 ? firstMeasureWidth : regularMeasureWidth;
          const stave = new Stave(cursorX, rowBaseY, mWidth);

          if (mIdx === 0) {
            stave.addClef(clef || 'treble');
            if (rowIdx === 0) {
              stave.addTimeSignature(`${numBeats}/${beatValue}`);
              try {
                stave.addKeySignature(toVexKeySignature(keySignature));
              } catch (err) {
                console.error('Invalid VexFlow key signature:', keySignature, err);
                stave.addKeySignature('C');
              }
            }
          }

          stave.setContext(context).draw();

          const pendingGrace = []
          const vexNotes = []
          group.forEach((el, idxInGroup) => {
            const isRest = el.kind === 'rest';
            const vexDur = toVexDuration(el);

            let keys;
            let toneItems = [];

            if (isRest) {
              keys = [clef === 'bass' ? 'd/3' : 'b/4'];
            } else {
              toneItems = getChordNotes(el, clef);
              keys = toneItems.map((tone) => tone.key);
            }

            const staveNote = new StaveNote({
              keys,
              duration: vexDur,
              clef: clef || 'treble',
            });

            if (el.grace && GraceNote) {
              const graceKeys = isRest
                ? [clef === 'bass' ? 'd/3' : 'b/4']
                : toneItems.map((tone) => tone.key);
              const graceNote = new GraceNote({
                keys: graceKeys,
                duration: vexDur,
                clef: clef || 'treble',
                slash: Boolean(el.slash),
              });
              toneItems.forEach((tone, noteIdx) => {
                if (tone.accidental) {
                  graceNote.addModifier(new Accidental(tone.accidental), noteIdx);
                }
              });
              if (el.dotted && Dot) graceNote.addModifier(new Dot(), 0);
              pendingGrace.push(graceNote);
              vexNotes.push({
                el,
                staveNote: graceNote,
                idxInGroup,
                toneCount: graceKeys.length,
                standaloneGrace: true,
              });
              return;
            }

            if (!isRest && typeof staveNote.addModifier === 'function') {
              toneItems.forEach((t, noteIdx) => {
                if (t.accidental) {
                  staveNote.addModifier(new Accidental(t.accidental), noteIdx);
                }
              });
            }

            if (el.dotted && typeof staveNote.addModifier === 'function' && Dot) {
              const dotCount = Math.max(1, Number(el.dots) || 1);
              for (let dotIndex = 0; dotIndex < dotCount; dotIndex += 1) {
                staveNote.addModifier(new Dot(), 0);
              }
            }

            if (pendingGrace.length > 0 && GraceNoteGroup) {
              staveNote.addModifier(new GraceNoteGroup(pendingGrace, true));
              pendingGrace.length = 0;
            }
            vexNotes.push({ el, staveNote, idxInGroup, toneCount: keys.length });
          });

          const voice = new Voice({
            num_beats: numBeats,
            beat_value: beatValue,
          }).setStrict(false);

          const regularTickables = vexNotes
            .filter((item) => !item.standaloneGrace)
            .map((item) => item.staveNote);
          if (pendingGrace.length > 0) {
            regularTickables.push(...pendingGrace);
          }
          voice.addTickables(regularTickables);

          const formatWidth = mIdx === 0 ? mWidth - 86 : mWidth - 28;
          new Formatter().joinVoices([voice]).format([voice], formatWidth);

          voice.draw(context, stave);

          vexNotes.forEach(({ el, staveNote, idxInGroup, toneCount }) => {
            staveNote.getSVGElement()?.setAttribute('data-notation-id', el.id);
            const approxX =
              typeof staveNote.getAbsoluteX === 'function'
                ? staveNote.getAbsoluteX()
                : cursorX + 68 + idxInGroup * 56;
            const ys = staveNote.getYs();
            for (let index = 0; index < toneCount; index += 1) {
              hitTargets.push({
                id: el.tone_ids?.[index] || el.id,
                groupId: el.id,
                x: approxX + 6,
                y: ys[index] ?? ys[0],
              });
            }
          });

          cursorX += mWidth;
        });
      });

      const svgEl = stage.querySelector('svg');
      if (svgEl) {
        svgEl.style.cursor = 'pointer';
        svgEl.style.userSelect = 'none';
        svgEl.style.display = 'block';
      }
      commitRender(host, stage);
      hitTargetsRef.current = hitTargets;
      showSelection(host, hitTargets, selectedRef.current);
    } finally {
      stage.remove();
    }
  }, [elements, clef, timeSignature, keySignature, containerWidth]);

  function handleCanvasClick(e) {
    selectAtEvent(e, containerRef.current, hitTargetsRef.current, onSelectElement);
  }

  if (!hasElements) {
    return (
      <div className="nf-empty-staff">
        Немає елементів на нотоносці. Натисніть «+ Нота» або імпортуйте файл / MusicXML.
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="nf-vexflow-canvas"
      onClick={handleCanvasClick}
      title="Натисніть на ноту, акорд або паузу на нотоносці"
    />
  );
}

export default memo(VexFlowStaff);