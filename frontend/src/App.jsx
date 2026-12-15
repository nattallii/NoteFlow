import React, { useEffect, useMemo, useRef, useState } from 'react';
import { noteflowService } from './api/noteflowService';
import VexFlowStaff from './components/VexFlowStaff';
import './App.css';

const SAVED_SCORES_STORAGE_KEY = 'noteflow_saved_scores_v1';

function getSavedScores() {
  try {
    const raw = localStorage.getItem(SAVED_SCORES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveScoreRecord(record) {
  const current = getSavedScores();
  const id = String(record.id || `score-${Date.now()}`);
  const nextItem = {
    id,
    title: String(record.title || 'Партитура без назви').trim() || 'Партитура без назви',
    elements: Array.isArray(record.elements) ? record.elements : [],
    musicXml: String(record.musicXml || ''),
    scoreId: record.scoreId ? String(record.scoreId) : '',
    revision: Number(record.revision) || 1,
    updatedAt: new Date().toISOString(),
  };

  const filtered = current.filter((item) => item.id !== id);
  const updated = [nextItem, ...filtered];

  try {
    localStorage.setItem(SAVED_SCORES_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ігноруємо помилки квоти сховища
  }

  return updated;
}

function deleteSavedScore(id) {
  const updated = getSavedScores().filter((item) => item.id !== String(id));
  try {
    localStorage.setItem(SAVED_SCORES_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ігноруємо помилки квоти сховища
  }
  return updated;
}

const SAMPLE_MUSICXML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/musicxml.dtd">
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1">
      <part-name>Piano</part-name>
    </score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key>
          <fifths>0</fifths>
        </key>
        <time>
          <beats>4</beats>
          <beat-type>4</beat-type>
        </time>
        <clef>
          <sign>G</sign>
          <line>2</line>
        </clef>
      </attributes>
      <note id="note-1">
        <pitch>
          <step>C</step>
          <octave>4</octave>
        </pitch>
        <duration>1</duration>
        <type>quarter</type>
      </note>
      <note id="note-2">
        <pitch>
          <step>E</step>
          <octave>4</octave>
        </pitch>
        <duration>1</duration>
        <type>quarter</type>
      </note>
      <note id="note-3">
        <pitch>
          <step>G</step>
          <octave>4</octave>
        </pitch>
        <duration>1</duration>
        <type>quarter</type>
      </note>
      <note id="note-4">
        <pitch>
          <step>C</step>
          <octave>5</octave>
        </pitch>
        <duration>1</duration>
        <type>quarter</type>
      </note>
    </measure>
  </part>
</score-partwise>`;

const PITCHES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const OCTAVES = [2, 3, 4, 5, 6];
const ACCIDENTALS = [
  { label: 'Без знака', value: '' },
  { label: 'Дієз (#)', value: 'sharp' },
  { label: 'Бемоль (b)', value: 'flat' },
  { label: 'Бекар', value: 'natural' },
];
const DURATIONS = [
  { label: 'Ціла (4)', value: 4, type: 'whole' },
  { label: 'Половинна (2)', value: 2, type: 'half' },
  { label: 'Чверть (1)', value: 1, type: 'quarter' },
  { label: 'Восьма (0.5)', value: 0.5, type: 'eighth' },
  { label: 'Шістнадцята (0.25)', value: 0.25, type: '16th' },
];

function readRouteFromHash() {
  const hash = String(window.location.hash || '').replace(/^#/, '');
  if (hash === '/create') return '/create';
  if (hash === '/saved') return '/saved';
  return '/';
}

function durationToType(quarterLength) {
  const num = Number(quarterLength) || 1;
  if (num >= 4) return 'whole';
  if (num >= 2) return 'half';
  if (num >= 1) return 'quarter';
  if (num >= 0.5) return 'eighth';
  return '16th';
}

function formatAccidentalSymbol(accidental) {
  if (!accidental) return '';
  const low = String(accidental).toLowerCase();
  if (low === 'sharp' || low === '#' || low === '♯') return '#';
  if (low === 'flat' || low === 'b' || low === '♭') return 'b';
  if (low === 'natural' || low === '♮') return '♮';
  return accidental;
}

function formatRecognitionStatusUk(status) {
  const st = String(status || '').toLowerCase();
  if (st === 'processing' || st === 'running' || st === 'in_progress') return 'виконується';
  if (st === 'pending' || st === 'queued' || st === 'uploaded') return 'в черзі';
  if (st === 'completed' || st === 'done' || st === 'succeeded') return 'завершено';
  if (st === 'failed' || st === 'error') return 'помилка';
  return 'очікування';
}

function formatExportStatusUk(status) {
  const st = String(status || '').toLowerCase();
  if (st === 'completed' || st === 'done' || st === 'succeeded') return 'Завершено';
  if (st === 'processing' || st === 'running') return 'Виконується';
  if (st === 'pending' || st === 'queued') return 'В очікуванні';
  if (st === 'failed' || st === 'error') return 'Помилка';
  return 'Невідомо';
}

function localizeSystemMessage(rawMessage, fallbackUk = 'Сталася помилка запиту') {
  const text = String(rawMessage || '').trim();
  if (!text) return fallbackUk;
  const low = text.toLowerCase();

  if (low.includes('recognition is not completed')) {
    if (low.includes('pending') || low.includes('queued')) {
      return 'Розпізнавання ще не завершено (статус: в черзі). Зачекайте завершення задачі перед імпортом.';
    }
    if (low.includes('processing') || low.includes('running')) {
      return 'Розпізнавання ще триває (статус: виконується). Зачекайте завершення перед імпортом.';
    }
    return 'Розпізнавання ще не завершено. Зачекайте завершення задачі перед імпортом.';
  }
  if (low.includes('field required') || low.includes('unprocessable')) {
    return 'Не заповнено обов’язкове поле запиту на сервері. Перевірте обраний проєкт або файл.';
  }
  if (low.includes('active recognition task already exists')) {
    return 'Для цього файлу вже запущено активне завдання розпізнавання. Зачекайте його завершення або створіть новий проєкт.';
  }
  if (low.includes('not found')) {
    return 'Запитаний ресурс або файл не знайдено на сервері.';
  }
  if (low.includes('unauthorized') || low.includes('forbidden') || low.includes('not authenticated')) {
    return 'Немає доступу до виконання цієї операції.';
  }
  if (low.includes('network') || low.includes('failed to fetch')) {
    return 'Помилка мережі. Перевірте з’єднання із сервером.';
  }
  if (/[a-z]{3,}/i.test(text) && !text.includes('ID:')) {
    return fallbackUk;
  }
  return text;
}

function normalizeTone(raw) {
  return {
    pitch: String(raw?.pitch ?? raw?.step ?? 'C').toUpperCase(),
    octave: Number(raw?.octave ?? 4) || 4,
    accidental: String(raw?.accidental ?? ''),
  };
}

function normalizeElement(raw, index, fallbackMeasure = 1, fallbackPart = 'P1') {
  const isRest =
    raw.kind === 'rest' ||
    raw.is_rest === true ||
    String(raw.type || '').toLowerCase() === 'rest';
  const duration = Number(raw.duration ?? raw.quarter_length ?? 1) || 1;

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
    };
  }

  const rawNotes = Array.isArray(raw.notes) && raw.notes.length > 0 ? raw.notes : null;
  const tones = rawNotes ? rawNotes.map(normalizeTone) : [normalizeTone(raw)];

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
  };
}

function extractElementsFromNotation(notationData, fallbackPart = 'P1') {
  if (!notationData || typeof notationData !== 'object') return null;

  const candidates = [
    notationData,
    notationData.result,
    notationData.data,
    notationData.output,
    notationData.score,
    notationData.notation,
  ].filter((c) => c && typeof c === 'object');

  for (const src of candidates) {
    if (Array.isArray(src.parts) && src.parts.length > 0) {
      const result = [];
      for (const part of src.parts) {
        const partId = String(part.id || part.part_id || fallbackPart);
        if (Array.isArray(part.measures)) {
          for (const measure of part.measures) {
            const mNum = Number(measure.number ?? measure.measure_number ?? 1) || 1;
            const items = measure.elements || measure.notes || [];
            items.forEach((item, idx) => {
              result.push(normalizeElement(item, idx, mNum, partId));
            });
          }
        }
      }
      if (result.length > 0) return result;
    }

    if (Array.isArray(src.elements) && src.elements.length > 0) {
      return src.elements.map((item, idx) =>
        normalizeElement(item, idx, item.measure_number || 1, item.part_id || fallbackPart)
      );
    }

    if (Array.isArray(src.notes_and_rests) && src.notes_and_rests.length > 0) {
      return src.notes_and_rests.map((item, idx) =>
        normalizeElement(item, idx, item.measure_number || 1, item.part_id || fallbackPart)
      );
    }

    if (Array.isArray(src.notes) && src.notes.length > 0) {
      return src.notes.map((item, idx) =>
        normalizeElement(item, idx, item.measure_number || 1, item.part_id || fallbackPart)
      );
    }
  }

  return null;
}

function extractXmlFromPayload(payload) {
  if (!payload) return '';
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    return trimmed.startsWith('<') ? trimmed : '';
  }
  if (typeof payload !== 'object') return '';

  const directKeys = [
    'musicxml',
    'draft_musicxml_content',
    'xml',
    'music_xml',
    'score_xml',
  ];
  for (const key of directKeys) {
    if (typeof payload[key] === 'string' && payload[key].trim().startsWith('<')) {
      return payload[key].trim();
    }
  }

  const nestedKeys = ['result', 'data', 'output', 'score', 'notation'];
  for (const key of nestedKeys) {
    if (payload[key]) {
      const found = extractXmlFromPayload(payload[key]);
      if (found) return found;
    }
  }

  return '';
}

function extractScoreIdFromPayload(payload) {
  if (!payload || typeof payload !== 'object') return '';
  return String(
    payload.score_id ??
      payload.scoreId ??
      payload.id ??
      payload.result?.score_id ??
      payload.result?.id ??
      payload.data?.score_id ??
      payload.data?.id ??
      ''
  ).trim();
}

function parseMusicXmlToElements(xmlText, fallbackPart = 'P1') {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) return null;

    const elements = [];
    const parts = Array.from(doc.querySelectorAll('part'));
    const partList = parts.length > 0 ? parts : [doc];

    partList.forEach((partNode, pIdx) => {
      const partId = partNode.getAttribute('id') || `${fallbackPart}${pIdx ? `_${pIdx + 1}` : ''}`;
      const measures = Array.from(partNode.querySelectorAll('measure'));
      const measureList = measures.length > 0 ? measures : [partNode];

      measureList.forEach((measureNode, mIdx) => {
        const mNum = Number(measureNode.getAttribute('number')) || mIdx + 1;
        const noteNodes = Array.from(measureNode.querySelectorAll('note'));

        noteNodes.forEach((noteNode, nIdx) => {
          const restNode = noteNode.querySelector('rest');
          const id = noteNode.getAttribute('id') || `m${mNum}-n${nIdx + 1}-${pIdx}`;
          const durationText = noteNode.querySelector('duration')?.textContent;
          const typeText = noteNode.querySelector('type')?.textContent;
          const dotted = Boolean(noteNode.querySelector('dot'));
          const duration = Number(durationText) || 1;

          if (restNode) {
            elements.push({
              id,
              kind: 'rest',
              pitch: null,
              octave: null,
              accidental: '',
              notes: [],
              duration,
              type: typeText || 'rest',
              dotted,
              measure_number: mNum,
              part_id: partId,
              voice_id: noteNode.querySelector('voice')?.textContent || '1',
            });
            return;
          }

          const step = (noteNode.querySelector('pitch > step')?.textContent || 'C').toUpperCase();
          const octave = Number(noteNode.querySelector('pitch > octave')?.textContent) || 4;
          const alterText = noteNode.querySelector('pitch > alter')?.textContent;
          const accNodeText = noteNode.querySelector('accidental')?.textContent;

          let accidental = '';
          if (accNodeText) {
            accidental = accNodeText.toLowerCase();
          } else if (alterText === '1') {
            accidental = 'sharp';
          } else if (alterText === '-1') {
            accidental = 'flat';
          } else if (alterText === '0') {
            accidental = 'natural';
          }

          const isChord = Boolean(noteNode.querySelector('chord'));
          const tone = { pitch: step, octave, accidental };

          const prev = elements[elements.length - 1];
          if (
            isChord &&
            prev &&
            prev.kind !== 'rest' &&
            prev.measure_number === mNum &&
            prev.part_id === partId
          ) {
            const baseNotes =
              prev.kind === 'chord' && Array.isArray(prev.notes)
                ? prev.notes
                : [
                    {
                      pitch: prev.pitch || 'C',
                      octave: Number(prev.octave) || 4,
                      accidental: prev.accidental || '',
                    },
                  ];

            elements[elements.length - 1] = {
              ...prev,
              kind: 'chord',
              notes: [...baseNotes, tone],
            };
            return;
          }

          elements.push({
            id,
            kind: 'note',
            pitch: step,
            octave,
            accidental,
            notes: [tone],
            duration,
            type: typeText || durationToType(duration),
            dotted,
            measure_number: mNum,
            part_id: partId,
            voice_id: noteNode.querySelector('voice')?.textContent || '1',
          });
        });
      });
    });

    return elements;
  } catch {
    return null;
  }
}

function buildMusicXmlFromElements(title, elements) {
  const safeTitle = (title || 'Score').replace(/[<>&"]/g, '');
  const byMeasure = new Map();

  for (const el of elements) {
    const mNum = Number(el.measure_number) || 1;
    if (!byMeasure.has(mNum)) byMeasure.set(mNum, []);
    byMeasure.get(mNum).push(el);
  }

  if (byMeasure.size === 0) {
    byMeasure.set(1, []);
  }

  const measureNumbers = Array.from(byMeasure.keys()).sort((a, b) => a - b);
  const measuresXml = measureNumbers
    .map((mNum, idx) => {
      const attrsXml =
        idx === 0
          ? `
      <attributes>
        <divisions>4</divisions>
        <key>
          <fifths>0</fifths>
        </key>
        <time>
          <beats>4</beats>
          <beat-type>4</beat-type>
        </time>
        <clef>
          <sign>G</sign>
          <line>2</line>
        </clef>
      </attributes>`
          : '';

      const notesXml = (byMeasure.get(mNum) || [])
        .flatMap((el, elIdx) => {
          const quarterDur = Number(el.duration) || 1;
          const xmlDuration = Math.max(1, Math.round(quarterDur * 4));
          const noteType = el.type || durationToType(quarterDur);
          const dotXml = el.dotted ? '\n        <dot/>' : '';
          const baseId = String(el.id || `m${mNum}-el${elIdx + 1}`).replace(/"/g, '');

          if (el.kind === 'rest') {
            return [
              `      <note id="${baseId}">
        <rest/>
        <duration>${xmlDuration}</duration>
        <type>quarter</type>${dotXml}
      </note>`,
            ];
          }

          const tones =
            Array.isArray(el.notes) && el.notes.length > 0
              ? el.notes
              : [
                  {
                    pitch: el.pitch || 'C',
                    octave: Number(el.octave) || 4,
                    accidental: el.accidental || '',
                  },
                ];

          return tones.map((tone, toneIdx) => {
            const step = tone.pitch || 'C';
            const octave = Number(tone.octave) || 4;
            const chordXml = toneIdx > 0 ? '\n        <chord/>' : '';
            const idAttr = toneIdx === 0 ? ` id="${baseId}"` : '';

            let alterXml = '';
            let accXml = '';
            const acc = formatAccidentalSymbol(tone.accidental);
            if (acc === '#') {
              alterXml = '\n            <alter>1</alter>';
              accXml = '\n        <accidental>sharp</accidental>';
            } else if (acc === 'b') {
              alterXml = '\n            <alter>-1</alter>';
              accXml = '\n        <accidental>flat</accidental>';
            } else if (acc === '♮') {
              accXml = '\n        <accidental>natural</accidental>';
            }

            return `      <note${idAttr}>${chordXml}
        <pitch>
          <step>${step}</step>${alterXml}
          <octave>${octave}</octave>
        </pitch>
        <duration>${xmlDuration}</duration>
        <type>${noteType === 'rest' ? 'quarter' : noteType}</type>${accXml}${dotXml}
      </note>`;
          });
        })
        .join('\n');

      return `    <measure number="${mNum}">${attrsXml}
${notesXml}
    </measure>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/musicxml.dtd">
<score-partwise version="3.1">
  <work>
    <work-title>${safeTitle}</work-title>
  </work>
  <part-list>
    <score-part id="P1">
      <part-name>Piano</part-name>
    </score-part>
  </part-list>
  <part id="P1">
${measuresXml}
  </part>
</score-partwise>`;
}

export default function App() {
  const [route, setRoute] = useState(() => readRouteFromHash());

  const [projects, setProjects] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState('');
  const [newProjectTitle, setNewProjectTitle] = useState('Новий проєкт партитури');
  const [files, setFiles] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [activeFileId, setActiveFileId] = useState('');

  const [recognitionId, setRecognitionId] = useState('');
  const [recognitionStatus, setRecognitionStatus] = useState('idle');
  const [scoreId, setScoreId] = useState('');
  const [activeArchiveId, setActiveArchiveId] = useState('');
  const [scoreTitle, setScoreTitle] = useState('Партитура без назви');
  const [revision, setRevision] = useState(1);

  const [savedScores, setSavedScores] = useState(() => getSavedScores());

  const [elements, setElements] = useState(() => parseMusicXmlToElements(SAMPLE_MUSICXML) || []);
  const [selectedElementId, setSelectedElementId] = useState('note-1');

  const [propPitch, setPropPitch] = useState('C');
  const [propOctave, setPropOctave] = useState(4);
  const [propAccidental, setPropAccidental] = useState('');
  const [propDuration, setPropDuration] = useState(1);
  const [chordNotes, setChordNotes] = useState([]);

  const [musicXmlText, setMusicXmlText] = useState(SAMPLE_MUSICXML);
  const [showXmlEditor, setShowXmlEditor] = useState(true);

  const [exportJob, setExportJob] = useState(null);
  const [statusBanner, setStatusBanner] = useState('Готово до роботи. Завантажте файл або редагуйте ноти.');
  const [errorBanner, setErrorBanner] = useState('');
  const [busy, setBusy] = useState(false);

  const fileInputRef = useRef(null);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(readRouteFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  function navigateTo(nextRoute) {
    const normalized =
      nextRoute === '/create' || nextRoute === '/saved' ? nextRoute : '/';
    window.location.hash = `#${normalized}`;
    setRoute(normalized);
  }

  function persistCurrentWork(customTitle = scoreTitle, customElements = elements, customXml = musicXmlText) {
    const xmlToSave = customXml?.trim() || buildMusicXmlFromElements(customTitle, customElements);
    const idToUse = activeArchiveId || `score-${Date.now()}`;
    setActiveArchiveId(idToUse);
    const updated = saveScoreRecord({
      id: idToUse,
      title: customTitle,
      elements: customElements,
      musicXml: xmlToSave,
      scoreId,
      revision,
    });
    setSavedScores(updated);
    return updated;
  }

  function handleOpenSavedScore(item) {
    const nextElements =
      Array.isArray(item.elements) && item.elements.length > 0
        ? item.elements
        : parseMusicXmlToElements(item.musicXml) || [];
    const nextXml = item.musicXml || buildMusicXmlFromElements(item.title, nextElements);

    setActiveArchiveId(item.id);
    setScoreId(item.scoreId || '');
    setScoreTitle(item.title || 'Збережена партитура');
    setRevision(Number(item.revision) || 1);
    setElements(nextElements);
    setSelectedElementId(nextElements[0]?.id || '');
    setMusicXmlText(nextXml);
    setErrorBanner('');
    setStatusBanner(`Відкрито збережену партитуру «${item.title}» для редагування.`);
    navigateTo('/create');
  }

  function handleDeleteSavedItem(id) {
    const updated = deleteSavedScore(id);
    setSavedScores(updated);
    if (activeArchiveId === id) {
      setActiveArchiveId('');
    }
    setStatusBanner('Запис видалено зі збережених.');
  }

  const selectedElement = useMemo(
    () => elements.find((el) => el.id === selectedElementId) || null,
    [elements, selectedElementId]
  );

  useEffect(() => {
    if (!selectedElement) return;
    if (selectedElement.kind !== 'rest') {
      setPropPitch(selectedElement.pitch || 'C');
      setPropOctave(Number(selectedElement.octave) || 4);
      setPropAccidental(selectedElement.accidental || '');
      setChordNotes(
        Array.isArray(selectedElement.notes) && selectedElement.notes.length > 0
          ? selectedElement.notes.map(normalizeTone)
          : [normalizeTone(selectedElement)]
      );
    } else {
      setChordNotes([]);
    }
    setPropDuration(Number(selectedElement.duration) || 1);
  }, [selectedElement]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const list = await noteflowService.listProjects();
        if (!mounted) return;
        const items = Array.isArray(list) ? list : list?.items || list?.projects || [];
        setProjects(items);
        if (items.length > 0) {
          const firstId = String(items[0].id ?? items[0].project_id ?? '');
          setActiveProjectId(firstId);
          await loadProjectFiles(firstId);
        }
      } catch (err) {
        if (!mounted) return;
        setErrorBanner(localizeSystemMessage(err?.message, 'Не вдалося завантажити список проєктів.'));
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  async function loadProjectFiles(projId) {
    if (!projId) {
      setFiles([]);
      return;
    }
    try {
      const res = await noteflowService.listProjectFiles(projId);
      const list = Array.isArray(res) ? res : res?.items || res?.files || [];
      setFiles(list);
      if (list.length > 0 && !activeFileId) {
        setActiveFileId(String(list[0].id ?? list[0].file_id ?? ''));
      }
    } catch {
      setFiles([]);
    }
  }

  async function handleSelectProject(e) {
    const id = e.target.value;
    setActiveProjectId(id);
    setActiveFileId('');
    setErrorBanner('');
    await loadProjectFiles(id);
  }

  async function handleCreateProject(e) {
    e.preventDefault();
    const title = newProjectTitle.trim();
    if (!title) return;
    setBusy(true);
    setErrorBanner('');
    try {
      const created = await noteflowService.createProject({ title });
      const id = String(created?.id ?? created?.project_id ?? '');
      const updatedList = [created, ...projects];
      setProjects(updatedList);
      if (id) {
        setActiveProjectId(id);
        await loadProjectFiles(id);
      }
      setStatusBanner(`Створено проєкт: ${title}`);
    } catch (err) {
      setErrorBanner(localizeSystemMessage(err?.message, 'Помилка створення проєкту.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadFile(e) {
    e.preventDefault();
    if (!selectedFile) {
      setErrorBanner('Спочатку оберіть файл для завантаження.');
      return;
    }
    setBusy(true);
    setErrorBanner('');
    try {
      let projId = activeProjectId;
      if (!projId) {
        const created = await noteflowService.createProject({
          title: selectedFile.name.replace(/\.[^.]+$/, '') || 'Новий проєкт',
        });
        projId = String(created?.id ?? created?.project_id ?? '');
        setActiveProjectId(projId);
        setProjects((prev) => [created, ...prev]);
      }

      const uploaded = await noteflowService.uploadProjectFile(projId, selectedFile);
      const fileId = String(uploaded?.id ?? uploaded?.file_id ?? '');
      if (fileId) setActiveFileId(fileId);
      await loadProjectFiles(projId);
      const uploadedName = selectedFile.name;
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setStatusBanner(`Файл «${uploadedName}» завантажено в проєкт.`);
    } catch (err) {
      setErrorBanner(localizeSystemMessage(err?.message, 'Помилка завантаження файлу.'));
    } finally {
      setBusy(false);
    }
  }

  function applyRecognizedElementsToEditor(nextElements, nextXml = '', nextTitle = '') {
    if (!Array.isArray(nextElements) || nextElements.length === 0) return false;
    const titleToUse = nextTitle || scoreTitle;
    const xmlToUse = nextXml || buildMusicXmlFromElements(titleToUse, nextElements);

    setElements(nextElements);
    setSelectedElementId(nextElements[0].id);
    setMusicXmlText(xmlToUse);
    if (nextTitle) setScoreTitle(nextTitle);
    persistCurrentWork(titleToUse, nextElements, xmlToUse);
    return true;
  }

  async function loadScoreState(targetScoreId, seedData = null) {
    const id = targetScoreId || scoreId;
    if (!id) return false;

    let nextRevision = Number(seedData?.revision ?? revision) || 1;
    let nextTitle = seedData?.title || scoreTitle;
    let nextXml = extractXmlFromPayload(seedData) || '';
    let parsedElements = extractElementsFromNotation(seedData);

    try {
      const notation = await noteflowService.getScoreNotation(id);
      if (notation?.revision !== undefined && notation?.revision !== null) {
        nextRevision = Number(notation.revision);
      }
      if (notation?.title) nextTitle = notation.title;
      const fromNotation = extractElementsFromNotation(notation);
      if (fromNotation && fromNotation.length > 0) {
        parsedElements = fromNotation;
      }
      const xmlFromNotation = extractXmlFromPayload(notation);
      if (xmlFromNotation) nextXml = xmlFromNotation;
    } catch {
      // Продовжуємо перевірку
    }

    try {
      const content = await noteflowService.getScoreContent(id);
      if (content?.revision !== undefined && content?.revision !== null) {
        nextRevision = Number(content.revision);
      }
      const xmlFromContent = extractXmlFromPayload(content);
      if (xmlFromContent) {
        nextXml = xmlFromContent;
      }
      const fromContent = extractElementsFromNotation(content);
      if ((!parsedElements || parsedElements.length === 0) && fromContent && fromContent.length > 0) {
        parsedElements = fromContent;
      }
    } catch {
      // Продовжуємо перевірку
    }

    if ((!parsedElements || parsedElements.length === 0) && nextXml) {
      parsedElements = parseMusicXmlToElements(nextXml);
    }

    setRevision(nextRevision);
    if (nextTitle) setScoreTitle(nextTitle);
    if (nextXml) setMusicXmlText(nextXml);

    if (Array.isArray(parsedElements) && parsedElements.length > 0) {
      applyRecognizedElementsToEditor(parsedElements, nextXml, nextTitle);
      return true;
    }

    return Boolean(nextXml);
  }

  async function handleStartAndPollRecognition(targetFileId) {
    const fid = targetFileId || activeFileId;
    if (!fid) {
      setErrorBanner('Оберіть або завантажте файл для розпізнавання.');
      return;
    }
    setBusy(true);
    setErrorBanner('');
    setRecognitionStatus('processing');

    try {
      const started = await noteflowService.startRecognition({
        file_id: fid,
        project_id: activeProjectId || undefined,
        title: scoreTitle || 'Розпізнана сторінка',
      });
      const recId = String(started?.id ?? started?.recognition_id ?? started?.job_id ?? '');
      setRecognitionId(recId);
      setStatusBanner(`Розпізнавання запущено (ID: ${recId || 'очікування'})...`);

      let currentStatus = String(started?.status || 'pending').toLowerCase();
      let latest = started;

      if (recId) {
        for (let attempt = 0; attempt < 150; attempt += 1) {
          if (['completed', 'done', 'succeeded', 'failed', 'error'].includes(currentStatus)) {
            break;
          }
          await new Promise((r) => setTimeout(r, 1500));
          latest = await noteflowService.getRecognition(recId);
          currentStatus = String(latest?.status || currentStatus).toLowerCase();
          setStatusBanner(
            `Статус розпізнавання: ${formatRecognitionStatusUk(latest?.status || currentStatus)}`
          );
        }
      }

      if (['failed', 'error'].includes(currentStatus)) {
        throw new Error(latest?.error || latest?.detail || 'Розпізнавання завершилось помилкою.');
      }

      if (!['completed', 'done', 'succeeded'].includes(currentStatus)) {
        setRecognitionStatus('pending');
        setErrorBanner(
          'Розпізнавання ще не завершено (задача досі в черзі або виконується). Зачекайте ще трохи та натисніть «Розпізнати й імпортувати» знову.'
        );
        return;
      }

      setRecognitionStatus('completed');

      const directXmlFromJob = extractXmlFromPayload(latest);
      const directElementsFromJob =
        extractElementsFromNotation(latest) ||
        (directXmlFromJob ? parseMusicXmlToElements(directXmlFromJob) : null);

      let imported = null;
      try {
        imported = await noteflowService.importScore({
          recognition_id: recId || undefined,
        });
      } catch (importErr) {
        const msg = String(importErr?.message || '');
        if (!msg.toLowerCase().includes('field required')) {
          throw importErr;
        }
      }

      const mergedSeed = {
        ...(latest || {}),
        ...(imported || {}),
        musicxml: extractXmlFromPayload(imported) || directXmlFromJob || '',
      };

      const importedScoreId =
        extractScoreIdFromPayload(imported) || extractScoreIdFromPayload(latest);

      let loadedToEditor = false;
      if (importedScoreId) {
        setScoreId(importedScoreId);
        loadedToEditor = await loadScoreState(importedScoreId, mergedSeed);
      }

      if (!loadedToEditor) {
        const fallbackElements =
          directElementsFromJob ||
          extractElementsFromNotation(mergedSeed) ||
          (mergedSeed.musicxml ? parseMusicXmlToElements(mergedSeed.musicxml) : null);

        if (fallbackElements && fallbackElements.length > 0) {
          applyRecognizedElementsToEditor(
            fallbackElements,
            mergedSeed.musicxml,
            mergedSeed.title
          );
          loadedToEditor = true;
        } else if (mergedSeed.musicxml) {
          setMusicXmlText(mergedSeed.musicxml);
        }
      }

      setStatusBanner(
        loadedToEditor
          ? 'Розпізнані ноти та акорди виведено на полотно — клікніть будь-який елемент, щоб відредагувати.'
          : 'Розпізнавання завершено — поточні ноти збережено на полотні для редагування.'
      );
    } catch (err) {
      setRecognitionStatus('failed');
      setErrorBanner(
        localizeSystemMessage(err?.message, 'Помилка розпізнавання або імпорту партитури.')
      );
    } finally {
      setBusy(false);
    }
  }

  function handleAddNote() {
    const lastMeasure =
      elements.length > 0
        ? Math.max(...elements.map((e) => Number(e.measure_number) || 1))
        : 1;
    const newId = `note-${Date.now()}`;
    const newNote = {
      id: newId,
      kind: 'note',
      pitch: 'C',
      octave: 4,
      accidental: '',
      notes: [{ pitch: 'C', octave: 4, accidental: '' }],
      duration: 1,
      type: 'quarter',
      dotted: false,
      measure_number: lastMeasure,
      part_id: 'P1',
      voice_id: '1',
    };
    const next = [...elements, newNote];
    setElements(next);
    setSelectedElementId(newId);
    const nextXml = buildMusicXmlFromElements(scoreTitle, next);
    setMusicXmlText(nextXml);
    persistCurrentWork(scoreTitle, next, nextXml);
    setStatusBanner('Додано нову ноту.');
  }

  function handleDeleteSelected() {
    if (!selectedElementId) return;
    const next = elements.filter((el) => el.id !== selectedElementId);
    setElements(next);
    setSelectedElementId(next[0]?.id || '');
    const nextXml = buildMusicXmlFromElements(scoreTitle, next);
    setMusicXmlText(nextXml);
    persistCurrentWork(scoreTitle, next, nextXml);
    setStatusBanner('Вибраний елемент видалено.');
  }

  function handleApplyElementProperties(e) {
    e.preventDefault();
    if (!selectedElement) return;

    const durNum = Number(propDuration) || 1;
    const next = elements.map((el) => {
      if (el.id !== selectedElement.id) return el;
      if (el.kind === 'rest') {
        return {
          ...el,
          duration: durNum,
          type: 'rest',
        };
      }

      const tones =
        Array.isArray(chordNotes) && chordNotes.length > 0
          ? chordNotes.map((t, idx) =>
              idx === 0
                ? {
                    pitch: propPitch,
                    octave: Number(propOctave) || 4,
                    accidental: propAccidental,
                  }
                : normalizeTone(t)
            )
          : [
              {
                pitch: propPitch,
                octave: Number(propOctave) || 4,
                accidental: propAccidental,
              },
            ];

      return {
        ...el,
        kind: tones.length > 1 ? 'chord' : 'note',
        pitch: tones[0].pitch,
        octave: tones[0].octave,
        accidental: tones[0].accidental,
        notes: tones,
        duration: durNum,
        type: durationToType(durNum),
      };
    });

    setElements(next);
    const nextXml = buildMusicXmlFromElements(scoreTitle, next);
    setMusicXmlText(nextXml);
    persistCurrentWork(scoreTitle, next, nextXml);
    setStatusBanner('Властивості елемента оновлено.');
  }

  function handleSaveArchive() {
    persistCurrentWork(scoreTitle, elements, musicXmlText);
    setStatusBanner(`Партитуру «${scoreTitle}» збережено в локальний архів.`);
  }

  async function handleSaveAndExport() {
    setBusy(true);
    setErrorBanner('');
    try {
      const nextXml = musicXmlText?.trim() || buildMusicXmlFromElements(scoreTitle, elements);
      setMusicXmlText(nextXml);
      persistCurrentWork(scoreTitle, elements, nextXml);

      if (scoreId) {
        const exp = await noteflowService.createExport(scoreId, {
          format: 'musicxml',
        });
        setExportJob(exp);
      }
      setStatusBanner('Зміни збережено та підготовлено до експорту.');
    } catch (err) {
      setErrorBanner(localizeSystemMessage(err?.message, 'Помилка збереження або експорту.'));
    } finally {
      setBusy(false);
    }
  }

  function handleDownloadMusicXml() {
    const xmlContent = musicXmlText?.trim() || buildMusicXmlFromElements(scoreTitle, elements);
    const blob = new Blob([xmlContent], { type: 'application/vnd.recordare.musicxml+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(scoreTitle || 'score').replace(/[^\w\-а-яА-ЯіїєґІЇЄҐ ]+/g, '_')}.musicxml`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-block">
          <span className="brand-title">NoteFlow Studio · VexFlow</span>
          <nav className="nav-pills">
            <button
              type="button"
              className={`nav-btn ${route === '/' ? 'active' : ''}`}
              onClick={() => navigateTo('/')}
            >
              Головна
            </button>
            <button
              type="button"
              className={`nav-btn ${route === '/create' ? 'active' : ''}`}
              onClick={() => navigateTo('/create')}
            >
              Створення й редактор
            </button>
            <button
              type="button"
              className={`nav-btn ${route === '/saved' ? 'active' : ''}`}
              onClick={() => navigateTo('/saved')}
            >
              Збережені ({savedScores.length})
            </button>
          </nav>
        </div>

        <div className="meta-pills">
          <span className="meta-pill">Ревізія: {revision}</span>
        </div>
      </header>

      <div className="action-toolbar">
        <button type="button" className="btn btn-secondary" onClick={handleAddNote} disabled={busy}>
          + Нота
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={handleDeleteSelected}
          disabled={busy || !selectedElementId}
        >
          Видалити
        </button>
        <button type="button" className="btn btn-teal" onClick={handleSaveArchive} disabled={busy}>
          Зберегти в архів
        </button>
        <button type="button" className="btn btn-primary" onClick={handleSaveAndExport} disabled={busy}>
          Зберегти й експортувати
        </button>
      </div>

      {errorBanner && (
        <div className="banner banner-error" role="alert">
          <span>{errorBanner}</span>
          <button type="button" className="banner-close" onClick={() => setErrorBanner('')}>
            ×
          </button>
        </div>
      )}

      {statusBanner && (
        <div className="banner banner-info">
          <span>{statusBanner}</span>
        </div>
      )}

      {route === '/saved' ? (
        <section className="card">
          <h2>Збережені партитури ({savedScores.length})</h2>
          {savedScores.length === 0 ? (
            <p className="muted-text">Локальний архів поки порожній.</p>
          ) : (
            <div className="saved-list">
              {savedScores.map((item) => (
                <div key={item.id} className="saved-item">
                  <div>
                    <strong>{item.title}</strong>
                    <div className="muted-text">
                      Елементів: {item.elements?.length || 0} · Ревізія: {item.revision || 1}
                    </div>
                  </div>
                  <div className="saved-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleOpenSavedScore(item)}
                    >
                      Відкрити
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleDeleteSavedItem(item.id)}
                    >
                      Видалити
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="grid-two">
            <div className="card">
              <h3>Проєкт</h3>
              <label className="field-label" htmlFor="project-select">
                Активний проєкт
              </label>
              <select
                id="project-select"
                className="input"
                value={activeProjectId}
                onChange={handleSelectProject}
              >
                <option value="">— Оберіть проєкт —</option>
                {projects.map((p) => {
                  const pid = String(p.id ?? p.project_id ?? '');
                  return (
                    <option key={pid} value={pid}>
                      {p.title || p.name || pid}
                    </option>
                  );
                })}
              </select>

              <form className="inline-form" onSubmit={handleCreateProject}>
                <input
                  type="text"
                  className="input"
                  value={newProjectTitle}
                  onChange={(e) => setNewProjectTitle(e.target.value)}
                  placeholder="Назва нового проєкту"
                />
                <button type="submit" className="btn btn-secondary" disabled={busy}>
                  Створити
                </button>
              </form>
            </div>

            <div className="card">
              <h3>Завантаження файлу (будь-який формат)</h3>
              <form className="inline-form" onSubmit={handleUploadFile}>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="input"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
                <button type="submit" className="btn btn-primary" disabled={busy || !selectedFile}>
                  Завантажити
                </button>
              </form>

              <div className="inline-form" style={{ marginTop: 12 }}>
                <select
                  className="input"
                  value={activeFileId}
                  onChange={(e) => setActiveFileId(e.target.value)}
                >
                  <option value="">— Оберіть файл проєкту —</option>
                  {files.map((f) => {
                    const fid = String(f.id ?? f.file_id ?? '');
                    return (
                      <option key={fid} value={fid}>
                        {f.original_filename || f.filename || f.name || fid}
                      </option>
                    );
                  })}
                </select>
                <button
                  type="button"
                  className="btn btn-teal"
                  disabled={busy || !activeFileId}
                  onClick={() => handleStartAndPollRecognition(activeFileId)}
                >
                  Розпізнати й імпортувати
                </button>
              </div>
            </div>
          </section>

          <section className="editor-layout">
            <div className="card staff-card">
              <div className="staff-header">
                <h3>Нотний стан (VexFlow)</h3>
                <div className="badges">
                  <span className="badge">Елементів: {elements.length}</span>
                  <span className="badge">
                    Розпізнавання: {formatRecognitionStatusUk(recognitionStatus)}
                  </span>
                </div>
              </div>
              <p className="muted-text">
                Клікніть по ноті, акорду або паузі на нотоносці чи у смужці під ним, щоб відредагувати їх праворуч.
              </p>

              <VexFlowStaff
                elements={elements}
                selectedElementId={selectedElementId}
                onSelectElement={(id) => setSelectedElementId(id)}
              />

              <div className="element-strip">
                {elements.map((el, idx) => {
                  const active = el.id === selectedElementId;
                  const label =
                    el.kind === 'rest'
                      ? `#${idx + 1} Пауза`
                      : `#${idx + 1} ${el.pitch || 'C'}${el.octave || 4}${formatAccidentalSymbol(el.accidental)}`;
                  return (
                    <button
                      key={el.id}
                      type="button"
                      className={`chip ${active ? 'chip-active' : ''}`}
                      onClick={() => setSelectedElementId(el.id)}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="card props-card">
              <div className="props-header">
                <h3>Властивості елемента</h3>
                <span className="tag">
                  {selectedElement?.kind === 'rest'
                    ? 'ПАУЗА'
                    : selectedElement?.kind === 'chord'
                      ? 'АКОРД'
                      : 'НОТА'}
                </span>
              </div>

              {selectedElement ? (
                <form onSubmit={handleApplyElementProperties} className="props-form">
                  <div className="muted-text">Обрано: {selectedElement.id}</div>

                  {selectedElement.kind !== 'rest' && (
                    <>
                      <label className="field-label">Висота (Pitch)</label>
                      <select
                        className="input"
                        value={propPitch}
                        onChange={(e) => setPropPitch(e.target.value)}
                      >
                        {PITCHES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>

                      <label className="field-label">Октава (Octave)</label>
                      <select
                        className="input"
                        value={propOctave}
                        onChange={(e) => setPropOctave(Number(e.target.value))}
                      >
                        {OCTAVES.map((oct) => (
                          <option key={oct} value={oct}>
                            {oct}
                          </option>
                        ))}
                      </select>

                      <label className="field-label">Знак альтерації</label>
                      <select
                        className="input"
                        value={propAccidental}
                        onChange={(e) => setPropAccidental(e.target.value)}
                      >
                        {ACCIDENTALS.map((acc) => (
                          <option key={acc.value} value={acc.value}>
                            {acc.label}
                          </option>
                        ))}
                      </select>
                    </>
                  )}

                  <label className="field-label">Тривалість</label>
                  <select
                    className="input"
                    value={propDuration}
                    onChange={(e) => setPropDuration(Number(e.target.value))}
                  >
                    {DURATIONS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>

                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    Застосувати зміни
                  </button>
                </form>
              ) : (
                <p className="muted-text">Оберіть елемент на нотоносці.</p>
              )}
            </div>
          </section>

          <section className="card">
            <div className="staff-header">
              <h3>MusicXML</h3>
              <div className="saved-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowXmlEditor((v) => !v)}
                >
                  {showXmlEditor ? 'Сховати XML' : 'Показати XML'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleDownloadMusicXml}>
                  Завантажити .musicxml
                </button>
              </div>
            </div>
            {exportJob && (
              <p className="muted-text">
                Статус експорту: {formatExportStatusUk(exportJob.status)}
              </p>
            )}
            {showXmlEditor && (
              <textarea
                className="xml-area"
                rows={10}
                value={musicXmlText}
                onChange={(e) => setMusicXmlText(e.target.value)}
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}