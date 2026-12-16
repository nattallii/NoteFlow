import { useEffect, useRef } from 'react';
import VexFlow from 'vexflow';
import { toVexKeySignature, toVexNoteKey } from '../scoreNotation.js';
import useContainerWidth from '../useContainerWidth.js';

const VF = VexFlow.Flow || VexFlow;
const {
  Renderer,
  Stave,
  StaveNote,
  Voice,
  Formatter,
  Accidental,
  Dot,
} = VF;

const MAX_ELEMENTS_PER_ROW = 9;
const ELEMENTS_PER_MEASURE = 3;

function toVexDuration(element) {
  if (element.kind === 'rest') {
    const dur = Number(element.duration) || 1;
    const base = dur >= 4 ? 'w' : dur >= 2 ? 'h' : dur >= 1 ? 'q' : dur >= 0.5 ? '8' : '16';
    return `${base}r`;
  }

  const t = String(element.type || '').toLowerCase();
  const dur = Number(element.duration) || 1;
  if (t === 'whole' || dur >= 4) return 'w';
  if (t === 'half' || dur >= 2) return 'h';
  if (t === 'quarter' || dur >= 1) return 'q';
  if (t === 'eighth' || t === '8th' || dur >= 0.5) return '8';
  return '16';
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

export default function VexFlowStaff({
  elements,
  selectedElementId,
  onSelectElement,
  clef = 'treble',
  timeSignature = '4/4',
  keySignature = 'C',
}) {
  const containerRef = useRef(null);
  const hitTargetsRef = useRef([]);
  const hasElements = Array.isArray(elements) && elements.length > 0;
  const containerWidth = useContainerWidth(containerRef, hasElements);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    host.innerHTML = '';
    hitTargetsRef.current = [];

    const safeElements = Array.isArray(elements) ? elements : [];
    if (safeElements.length === 0) return;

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
    const renderer = new Renderer(host, backend);
    renderer.resize(totalWidth, totalHeight);
    // VexFlow sets the host width as well as the SVG width; leave the host responsive.
    host.style.width = '';
    const context = renderer.getContext();

    const [beatsStr, beatTypeStr] = String(timeSignature || '4/4').split('/');
    const numBeats = Number(beatsStr) || 4;
    const beatValue = Number(beatTypeStr) || 4;

    const selectedBoxes = [];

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

        const vexNotes = group.map((el, idxInGroup) => {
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

          if (!isRest && typeof staveNote.addModifier === 'function') {
            toneItems.forEach((t, noteIdx) => {
              if (t.accidental) {
                staveNote.addModifier(new Accidental(t.accidental), noteIdx);
              }
            });
          }

          if (el.dotted && typeof staveNote.addModifier === 'function' && Dot) {
            staveNote.addModifier(new Dot(), 0);
          }

          const isSelected = el.id === selectedElementId;
          if (isSelected && typeof staveNote.setStyle === 'function') {
            staveNote.setStyle({
              fillStyle: '#6d28d9',
              strokeStyle: '#6d28d9',
            });
          }

          return { el, staveNote, idxInGroup, isSelected, toneCount: keys.length };
        });

        const voice = new Voice({
          num_beats: numBeats,
          beat_value: beatValue,
        }).setStrict(false);

        voice.addTickables(vexNotes.map((item) => item.staveNote));

        const formatWidth = mIdx === 0 ? mWidth - 86 : mWidth - 28;
        new Formatter().joinVoices([voice]).format([voice], formatWidth);

        voice.draw(context, stave);

        vexNotes.forEach(({ el, staveNote, idxInGroup, isSelected, toneCount }) => {
          const approxX =
            typeof staveNote.getAbsoluteX === 'function'
              ? staveNote.getAbsoluteX()
              : cursorX + 68 + idxInGroup * 56;
          const approxY = rowBaseY + 32;

          hitTargetsRef.current.push({
            id: el.id,
            x: approxX,
            y: approxY,
          });

          if (isSelected) {
            const boxHeight = Math.max(36, 20 + toneCount * 8);
            selectedBoxes.push({
              x: approxX - 9,
              y: approxY - 12,
              width: 24,
              height: boxHeight,
            });
          }
        });

        cursorX += mWidth;
      });
    });

    const svgEl = host.querySelector('svg');
    if (svgEl) {
      svgEl.style.cursor = 'pointer';
      svgEl.style.userSelect = 'none';
      svgEl.style.display = 'block';

      selectedBoxes.forEach((box) => {
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('x', String(box.x));
        rect.setAttribute('y', String(box.y));
        rect.setAttribute('width', String(box.width));
        rect.setAttribute('height', String(box.height));
        rect.setAttribute('rx', '5');
        rect.setAttribute('fill', 'rgba(124, 92, 255, 0.14)');
        rect.setAttribute('stroke', '#7c5cff');
        rect.setAttribute('stroke-width', '1.6');
        rect.setAttribute('pointer-events', 'none');
        svgEl.appendChild(rect);
      });
    }
  }, [elements, selectedElementId, clef, timeSignature, keySignature, containerWidth]);

  function handleCanvasClick(e) {
    const host = containerRef.current;
    const svgEl = host?.querySelector('svg');
    if (!host || !svgEl || !onSelectElement) return;

    const svgRect = svgEl.getBoundingClientRect();
    const viewBoxWidth = svgEl.viewBox?.baseVal?.width || svgEl.clientWidth || svgRect.width || 1;
    const viewBoxHeight = svgEl.viewBox?.baseVal?.height || svgEl.clientHeight || svgRect.height || 1;

    const scaleX = viewBoxWidth / (svgRect.width || 1);
    const scaleY = viewBoxHeight / (svgRect.height || 1);

    const clickX = (e.clientX - svgRect.left) * scaleX;
    const clickY = (e.clientY - svgRect.top) * scaleY;

    let best = null;
    let bestDist = Infinity;

    for (const target of hitTargetsRef.current) {
      const dx = target.x - clickX;
      const dy = target.y - clickY;
      const dist = Math.hypot(dx, dy * 0.8);
      if (dist < bestDist) {
        bestDist = dist;
        best = target;
      }
    }

    if (best && bestDist <= 65) {
      onSelectElement(best.id);
    }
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