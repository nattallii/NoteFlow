import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { noteflowService } from './api/noteflowService';
import { clearToken, getToken, setToken } from './api/client';
import VexFlowStaff from './components/VexFlowStaff';
import ScoreRenderer from './ScoreRenderer';
import { durationFromDivisions, durationToType, getSelectedTone, normalizeElement, notePropertyChanges } from './editorElements';
import { findNextAvailablePosition } from './noteInsertion.js';
import WelcomePage from './WelcomePage';
import { MAX_UPLOAD_SIZE_BYTES, validateUpload } from './uploadValidation';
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

  localStorage.setItem(SAVED_SCORES_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

function persistSavedScoreTitle(id, title) {
  const updated = getSavedScores().map((item) =>
    item.id === id ? { ...item, title, updatedAt: new Date().toISOString() } : item
  );
  localStorage.setItem(SAVED_SCORES_STORAGE_KEY, JSON.stringify(updated));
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

const PITCHES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const OCTAVES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const ACCIDENTALS = [
  { label: 'Без знака', value: '' },
  { label: 'Дієз (#)', value: 'sharp' },
  { label: 'Бемоль (b)', value: 'flat' },
  { label: 'Бекар', value: 'natural' },
  { label: 'Подвійний дієз (x)', value: 'double-sharp' },
  { label: 'Подвійний бемоль (bb)', value: 'double-flat' },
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
  if (['/create', '/saved', '/login', '/register'].includes(hash)) return hash;
  return '/';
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

function formatUpdatedDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('uk-UA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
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
    return 'Не заповнено обов’язкове поле запиту на сервері. Перевірте обраний файл.';
  }
  if (low.includes('active recognition task already exists')) {
    return 'Для цього файлу вже запущено активне завдання розпізнавання. Зачекайте його завершення.';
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

function getApiErrorMessage(error, fallback) {
  console.error('NoteFlow request failed:', error);
  const detail = error?.data?.detail;
  if (typeof detail === 'string') return localizeSystemMessage(detail, fallback);
  if (Array.isArray(detail)) {
    return detail.map((item) => {
      const field = Array.isArray(item?.loc) ? item.loc.slice(-1)[0] : '';
      return field ? `${field}: ${localizeSystemMessage(item.msg, 'Недійсне значення')}` : localizeSystemMessage(item.msg, 'Неприпустимий запит');
    }).join('; ');
  }
  return localizeSystemMessage(error?.message, fallback);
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
              result.push({
                ...normalizeElement(item, idx, mNum, partId),
                clef: measure.clef,
                key_signature: measure.key_signature,
                time_signature: measure.time_signature,
              });
            });
          }
        }
      }
      return result;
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
      let divisions = 1;
      const usedIds = new Set();

      measureList.forEach((measureNode, mIdx) => {
        const mNum = Number(measureNode.getAttribute('number')) || mIdx + 1;
        const measureDivisions = Number(measureNode.querySelector('attributes > divisions')?.textContent);
        if (measureDivisions > 0) divisions = measureDivisions;
        const noteNodes = Array.from(measureNode.querySelectorAll('note'));

        noteNodes.forEach((noteNode, nIdx) => {
          const restNode = noteNode.querySelector('rest');
          const sourceId = noteNode.getAttribute('id');
          let id = sourceId || `m${mNum}-n${nIdx + 1}-${pIdx}`;
          if (usedIds.has(id)) {
            id = `${id}-duplicate-${nIdx + 1}`;
            while (usedIds.has(id)) id = `${id}-x`;
          }
          usedIds.add(id);
          const graceNode = noteNode.querySelector('grace');
          const isGrace = Boolean(graceNode);
          const slash = isGrace && graceNode.getAttribute('slash') === 'yes';
          const durationText = noteNode.querySelector('duration')?.textContent;
          const typeText = noteNode.querySelector('type')?.textContent;
          const dots = noteNode.querySelectorAll('dot').length;
          const dotted = dots > 0;
          const duration = isGrace ? 0 : (
            durationText ? durationFromDivisions(durationText, divisions) : 0
          );
          const tieNode = noteNode.querySelector('tie');
          const tie = tieNode?.getAttribute('type') || null;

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
              dots,
              tie,
              grace: false,
              slash: false,
              source_id: sourceId,
              measure_number: mNum,
              part_id: partId,
              voice_id: noteNode.querySelector('voice')?.textContent || '1',
            });
            return;
          }

          const step = (noteNode.querySelector('pitch > step')?.textContent || 'C').toUpperCase();
          const octaveText = noteNode.querySelector('pitch > octave')?.textContent;
          const octave = octaveText == null ? 4 : Number(octaveText);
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
          } else if (alterText === '2') {
            accidental = 'double-sharp';
          } else if (alterText === '-2') {
            accidental = 'double-flat';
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
                      octave: Number(prev.octave ?? 4),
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
            dots,
            tie,
            grace: isGrace,
            slash,
            source_id: sourceId,
            measure_number: mNum,
            part_id: partId,
            voice_id: noteNode.querySelector('voice')?.textContent || '1',
          });
        });
      });
    });

    return elements;
  } catch (error) {
    console.error('Could not parse local MusicXML:', error);
    return null;
  }
}

function buildMusicXmlFromElements(title, elements) {
  const safeTitle = (title || 'Партитура').replace(/[<>&"]/g, '');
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
          const dotXml = Array.from({ length: Math.max(0, Number(el.dots) || (el.dotted ? 1 : 0)) })
            .map(() => '\n        <dot/>')
            .join('');
          const tieXml = el.tie
            ? `\n        <tie type="${el.tie}"/>`
            : '';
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

            if (el.grace) {
              const graceSlash = el.slash ? ' slash="yes"' : '';
              return `      <note${idAttr}>${chordXml}
        <grace${graceSlash}/>
        <pitch>
          <step>${step}</step>${alterXml}
          <octave>${octave}</octave>
        </pitch>
        <type>${noteType === 'rest' ? 'eighth' : noteType}</type>${accXml}${dotXml}${tieXml}
      </note>`;
            }

            return `      <note${idAttr}>${chordXml}
        <pitch>
          <step>${step}</step>${alterXml}
          <octave>${octave}</octave>
        </pitch>
        <duration>${xmlDuration}</duration>
        <type>${noteType === 'rest' ? 'quarter' : noteType}</type>${accXml}${dotXml}${tieXml}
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
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authUsername, setAuthUsername] = useState('');
  const [isAuthenticated, setIsAuthenticated] = useState(() => Boolean(getToken()));
  const [guestSession, setGuestSession] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [recognitionId, setRecognitionId] = useState('');
  const [serverScores, setServerScores] = useState([]);

  const [recognitionStatus, setRecognitionStatus] = useState('idle');
  const [scoreId, setScoreId] = useState('');
  const [activeArchiveId, setActiveArchiveId] = useState('');
  const [scoreTitle, setScoreTitle] = useState('Партитура без назви');
  const [revision, setRevision] = useState(1);

  const [savedScores, setSavedScores] = useState(() => getSavedScores());
  const visibleSavedScores = isAuthenticated
    ? savedScores.filter((item) => !item.scoreId || serverScores.some((score) => score.id === item.scoreId))
    : [];
  const savedScoreCount = serverScores.length + visibleSavedScores.filter((item) => !item.scoreId).length;

  const [elements, setElements] = useState([]);
  const [scoreNotation, setScoreNotation] = useState(null);
  const [selectedElementId, setSelectedElementId] = useState('');
  const [keySignature, setKeySignature] = useState('C');
  const [timeSignature, setTimeSignature] = useState('4/4');
  const [activeClef, setActiveClef] = useState('treble');

  const [propPitch, setPropPitch] = useState('C');
  const [propOctave, setPropOctave] = useState(4);
  const [propAccidental, setPropAccidental] = useState('');
  const [propDuration, setPropDuration] = useState(1);
  const [showAddNoteForm, setShowAddNoteForm] = useState(false);
  const [addPitch, setAddPitch] = useState('C');
  const [addOctave, setAddOctave] = useState(4);
  const [addAccidental, setAddAccidental] = useState('');
  const [addDuration, setAddDuration] = useState(1);
  const [addMeasureNumber, setAddMeasureNumber] = useState(1);
  const [addPartId, setAddPartId] = useState('P1');
  const [addVoiceId, setAddVoiceId] = useState('1');
  const [addPosition, setAddPosition] = useState(0);

  const [musicXmlText, setMusicXmlText] = useState('');
  const [showXmlEditor, setShowXmlEditor] = useState(false);

  const [exportJob, setExportJob] = useState(null);
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const [statusBanner, setStatusBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [busy, setBusy] = useState(false);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [renamingId, setRenamingId] = useState('');
  const [deletingId, setDeletingId] = useState('');

  const revisionRef = useRef(1);
  const mutationInFlightRef = useRef(false);
  const historyScoreIdRef = useRef('');
  const scoreLoadRef = useRef(0);

  function resetHistoryForScore(nextScoreId) {
    if (historyScoreIdRef.current === nextScoreId) return;
    historyScoreIdRef.current = nextScoreId;
    setUndoStack([]);
    setRedoStack([]);
  }

  useEffect(() => {
    const onHashChange = () => {
      setRoute(readRouteFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (!statusBanner) return undefined;
    const timer = window.setTimeout(() => setStatusBanner(''), 5000);
    return () => window.clearTimeout(timer);
  }, [statusBanner]);

  function navigateTo(nextRoute) {
    const normalized =
      ['/create', '/saved', '/login', '/register'].includes(nextRoute) ? nextRoute : '/';
    window.history.pushState(null, '', `#${normalized}`);
    setRoute(normalized);
  }

  async function ensureGuestSession() {
    if (isAuthenticated || guestSession) return guestSession;
    const session = await noteflowService.createGuestSession();
    setGuestSession(session);
    return session;
  }

  function persistCurrentWork(customTitle = scoreTitle, customElements = elements, customXml = musicXmlText) {
    const xmlToSave = customXml?.trim() || buildMusicXmlFromElements(customTitle, customElements);
    const idToUse = activeArchiveId || `score-${Date.now()}`;
    const updated = saveScoreRecord({
      id: idToUse,
      title: customTitle,
      elements: customElements,
      musicXml: xmlToSave,
      scoreId,
      revision,
    });
    setActiveArchiveId(idToUse);
    setSavedScores(updated);
    return updated;
  }

  const setPropertyValues = useCallback((element, id) => {
    setPropDuration(Number(element.duration) || 1);
    if (element.kind !== 'rest') {
      const tone = getSelectedTone(element, id);
      setPropPitch(tone?.pitch || element.pitch || 'C');
      setPropOctave(Number(tone?.octave ?? element.octave ?? 4));
      setPropAccidental(tone?.accidental ?? element.accidental ?? '');
    }
  }, []);

  async function handleOpenSavedScore(item) {
    if (mutationInFlightRef.current) return;
    scoreLoadRef.current += 1;
    resetHistoryForScore(item.scoreId || '');
    setActiveArchiveId(item.id);
    setScoreId(item.scoreId || '');
    setScoreTitle(item.title || 'Збережена партитура');
    revisionRef.current = Number(item.revision) || 1;
    setRevision(revisionRef.current);
    setErrorBanner('');
    navigateTo('/create');

    if (item.scoreId) {
      try {
        await loadScoreState(item.scoreId);
        setStatusBanner(`Відкрито актуальну партитуру «${item.title}» із сервера.`);
      } catch (error) {
        setErrorBanner(getApiErrorMessage(error, 'Не вдалося завантажити партитуру.'));
      }
      return;
    }

    const nextElements =
      Array.isArray(item.elements) && item.elements.length > 0
        ? item.elements
        : parseMusicXmlToElements(item.musicXml) || [];
    const nextXml = item.musicXml || buildMusicXmlFromElements(item.title, nextElements);

    setScoreNotation(null);
    setElements(nextElements);
    const firstId = nextElements[0]?.tone_ids?.[0] || nextElements[0]?.id || '';
    setSelectedElementId(firstId);
    if (nextElements[0]) setPropertyValues(nextElements[0], firstId);
    setMusicXmlText(nextXml);
    setStatusBanner(`Відкрито збережену партитуру «${item.title}» для редагування.`);
  }

  function handleDeleteSavedItem(id) {
    const updated = deleteSavedScore(id);
    setSavedScores(updated);
    if (activeArchiveId === id) {
      setActiveArchiveId('');
    }
    setStatusBanner('Запис видалено зі збережених.');
  }

  function openRenameDialog(score) {
    setRenameTarget(score);
    setRenameValue(score.title || '');
    setRenameError('');
  }

  function cancelRenameDialog() {
    if (renamingId) return;
    setRenameTarget(null);
    setRenameValue('');
    setRenameError('');
  }

  async function handleRenameScore(event) {
    event.preventDefault();
    const nextTitle = renameValue.trim();
    if (!nextTitle) {
      setRenameError('Введіть назву партитури.');
      return;
    }
    if (nextTitle.length > 255) {
      setRenameError('Назва може містити не більше 255 символів.');
      return;
    }
    if (!renameTarget?.id) return;

    setRenamingId(renameTarget.id);
    setRenameError('');
    try {
      if (renameTarget.local) {
        const updated = persistSavedScoreTitle(renameTarget.id, nextTitle);
        setSavedScores(updated);
        if (activeArchiveId === renameTarget.id) setScoreTitle(nextTitle);
        setRenameTarget(null);
        setRenameValue('');
        setStatusBanner(`Партитуру перейменовано на «${nextTitle}».`);
        return;
      }

      const updated = await noteflowService.updateScore(renameTarget.id, { title: nextTitle });
      setServerScores((current) =>
        current.map((score) => score.id === updated.id ? updated : score)
      );
      if (scoreId === updated.id) setScoreTitle(updated.title);
      setSavedScores((current) => {
        const nextSavedScores = current.map((item) =>
          item.scoreId === updated.id
            ? { ...item, title: updated.title, updatedAt: new Date().toISOString() }
            : item
        );
        localStorage.setItem(SAVED_SCORES_STORAGE_KEY, JSON.stringify(nextSavedScores));
        return nextSavedScores;
      });
      setRenameTarget(null);
      setRenameValue('');
      setStatusBanner(`Партитуру перейменовано на «${updated.title}».`);
    } catch (error) {
      setRenameError(getApiErrorMessage(error, 'Не вдалося перейменувати партитуру.'));
    } finally {
      setRenamingId('');
    }
  }

  function openDeleteDialog(score) {
    setDeleteTarget(score);
  }

  function cancelDeleteDialog() {
    if (deletingId) return;
    setDeleteTarget(null);
  }

  async function handleConfirmDelete() {
    if (!deleteTarget?.id || deletingId) return;
    setDeletingId(deleteTarget.id);
    try {
      await noteflowService.deleteScore(deleteTarget.id);
      setServerScores((current) => current.filter((score) => score.id !== deleteTarget.id));
      setSavedScores((current) =>
        current.filter((item) => item.scoreId !== deleteTarget.id)
      );
      if (scoreId === deleteTarget.id) {
        setScoreId('');
        setActiveArchiveId('');
      }
      setStatusBanner(`Партитуру «${deleteTarget.title}» видалено.`);
      setDeleteTarget(null);
    } catch (error) {
      setErrorBanner(getApiErrorMessage(error, 'Не вдалося видалити партитуру.'));
      setDeleteTarget(null);
    } finally {
      setDeletingId('');
    }
  }

  const selectedElement = useMemo(
    () => elements.find((el) => (
      el.id === selectedElementId || el.tone_ids?.includes(selectedElementId)
    )) || null,
    [elements, selectedElementId]
  );
  const addPartOptions = useMemo(() => {
    if (Array.isArray(scoreNotation?.parts) && scoreNotation.parts.length > 0) {
      return scoreNotation.parts.map((part) => ({ id: String(part.id), name: part.name || part.id }));
    }
    return [...new Set(elements.map((element) => element.part_id))]
      .map((id) => ({ id, name: id }));
  }, [elements, scoreNotation]);
  const addMeasureOptions = useMemo(() => {
    const part = scoreNotation?.parts?.find((item) => String(item.id) === addPartId);
    if (Array.isArray(part?.measures) && part.measures.length > 0) {
      return part.measures.map((measure) => Number(measure.number));
    }
    return [...new Set(elements
      .filter((element) => element.part_id === addPartId)
      .map((element) => Number(element.measure_number) || 1))]
      .sort((left, right) => left - right);
  }, [addPartId, elements, scoreNotation]);
  const addVoiceOptions = useMemo(() => {
    const voices = elements
      .filter((element) => (
        element.part_id === addPartId &&
        Number(element.measure_number) === Number(addMeasureNumber)
      ))
      .map((element) => String(element.voice_id || '1'));
    return [...new Set(voices.length > 0 ? voices : ['1'])];
  }, [addMeasureNumber, addPartId, elements]);

  const selectElement = useCallback((id) => {
    if (mutationInFlightRef.current) return;
    const element = elements.find((item) => (
      item.id === id || item.tone_ids?.includes(id)
    ));
    const selectedId = element?.kind === 'chord' && element.id === id
      ? element.tone_ids?.[0] || id
      : id;
    setSelectedElementId(element ? selectedId : '');
    if (element) setPropertyValues(element, selectedId);
  }, [elements, setPropertyValues]);

  async function handleLogin() {
    if (!authEmail.trim() || !authPassword) {
      setErrorBanner('Введіть email і пароль для входу.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail.trim())) {
      setErrorBanner('Введіть коректний email.');
      return;
    }
    setBusy(true);
    setErrorBanner('');
    try {
      const tokens = await noteflowService.login({
        email: authEmail,
        password: authPassword,
      });
      setToken(tokens.access_token);
      setIsAuthenticated(true);
      setGuestSession(null);
      if (scoreId) {
        try {
          await noteflowService.claimGuestScore(scoreId);
          await noteflowService.createVersion(scoreId, {
            expected_revision: revisionRef.current,
            description: `Збережено після реєстрації, ревізія ${revisionRef.current}`,
          });
          await noteflowService.createVersion(scoreId, {
            expected_revision: revisionRef.current,
            description: `Збережено після входу, ревізія ${revisionRef.current}`,
          });
        } catch (error) {
          setErrorBanner(getApiErrorMessage(error, 'Не вдалося перенести поточну партитуру до акаунта.'));
        }
      }
      setStatusBanner(scoreId ? 'Вхід виконано. Поточну партитуру запропоновано зберегти в акаунті.' : 'Вхід виконано.');
      navigateTo('/create');
    } catch (err) {
      setErrorBanner(localizeSystemMessage(err?.message, 'Не вдалося увійти.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister() {
    if (!authUsername.trim() || !authEmail.trim() || !authPassword) {
      setErrorBanner('Введіть ім’я, email і пароль для реєстрації.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail.trim())) {
      setErrorBanner('Введіть коректний email.');
      return;
    }
    setBusy(true);
    setErrorBanner('');
    try {
      const tokens = await noteflowService.register({
        username: authUsername,
        email: authEmail,
        password: authPassword,
      });
      setToken(tokens.access_token);
      setIsAuthenticated(true);
      setGuestSession(null);
      if (scoreId) {
        try {
          await noteflowService.claimGuestScore(scoreId);
        } catch (error) {
          setErrorBanner(getApiErrorMessage(error, 'Не вдалося перенести поточну партитуру до акаунта.'));
        }
      }
      setStatusBanner(scoreId ? 'Акаунт створено. Поточну партитуру збережено в акаунті.' : 'Акаунт створено, вхід виконано.');
      navigateTo('/create');
    } catch (err) {
      setErrorBanner(localizeSystemMessage(err?.message, 'Не вдалося зареєструватися.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await noteflowService.logout();
    } catch (error) {
      setErrorBanner(getApiErrorMessage(error, 'Не вдалося завершити сеанс на сервері.'));
      return;
    }
    clearToken();
    setIsAuthenticated(false);
    setServerScores([]);
    setScoreId('');
    setActiveArchiveId('');
    setElements([]);
    setScoreNotation(null);
    setMusicXmlText('');
    setSelectedElementId('');
    setSelectedFile(null);
    setFileError('');
    setRecognitionId('');
    setRecognitionStatus('idle');
    setStatusBanner('Вихід виконано.');
  }

  useEffect(() => {
    if (route !== '/create' && route !== '/saved') return undefined;
    let mounted = true;
    (async () => {
      try {
        const account = await noteflowService.getCurrentAccount();
        if (!mounted) return;
        setIsAuthenticated(Boolean(account.authenticated));
        if (account.authenticated) {
          const list = await noteflowService.listScores();
          if (mounted) setServerScores(list);
        } else {
          setServerScores([]);
          if (account.kind === 'guest') {
            setGuestSession({
              guest_session_id: account.guest_session_id,
              token_type: 'guest',
            });
          } else {
            await ensureGuestSession();
          }
        }
      } catch (err) {
        if (!mounted) return;
        setErrorBanner(getApiErrorMessage(err, 'Не вдалося перевірити обліковий запис або завантажити партитури.'));
      }
    })();
    return () => {
      mounted = false;
    };
  }, [route]);

  async function loadScoreState(targetScoreId, preferredSelectionId = '') {
    const id = targetScoreId || scoreId;
    if (!id) return false;
    const loadId = ++scoreLoadRef.current;
    resetHistoryForScore(id);

    let notation;
    let content;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      [notation, content] = await Promise.all([
        noteflowService.getScoreNotation(id),
        noteflowService.getScoreContent(id),
      ]);
      if (Number(notation.revision) === Number(content.revision)) break;
    }
    if (Number(notation?.revision) !== Number(content?.revision)) {
      throw new Error('Партитуру змінено під час завантаження. Спробуйте ще раз.');
    }
    if (loadId !== scoreLoadRef.current) return false;

    const parsedElements = extractElementsFromNotation(notation);
    if (!Array.isArray(parsedElements)) {
      throw new Error('Служба нотного запису не повернула підтримувані музичні елементи.');
    }

    const nextTitle = notation.title || scoreTitle;
    const nextXml = extractXmlFromPayload(content);
    if (!nextXml) {
      throw new Error('Служба вмісту партитури не повернула MusicXML.');
    }
    setScoreNotation(notation);
    revisionRef.current = Number(content.revision);
    setRevision(revisionRef.current);
    setScoreTitle(nextTitle);
    setMusicXmlText(nextXml);
    setKeySignature(notation.key_signature || 'C');
    setTimeSignature(notation.time_signature || '4/4');
    const firstClef = notation.parts?.[0]?.measures?.[0]?.clef;
    setActiveClef(firstClef === 'F' ? 'bass' : firstClef === 'C' ? 'alto' : 'treble');
    setElements(parsedElements);
    const preferredElement = parsedElements.find((element) => (
      element.id === preferredSelectionId ||
      element.tone_ids?.includes(preferredSelectionId)
    ));
    const selectedId = preferredSelectionId
      ? (preferredElement ? preferredSelectionId : '')
      : parsedElements[0]?.tone_ids?.[0] || parsedElements[0]?.id || '';
    const selectedItem = parsedElements.find((element) => (
      element.id === selectedId || element.tone_ids?.includes(selectedId)
    ));
    setSelectedElementId(selectedId);
    if (selectedItem) setPropertyValues(selectedItem, selectedId);
    const addPart = notation.parts?.find((part) => String(part.id) === addPartId)
      || notation.parts?.[0];
    const addMeasure = addPart?.measures?.find(
      (measure) => Number(measure.number) === Number(addMeasureNumber)
    ) || addPart?.measures?.[0];
    const measureVoices = [...new Set(
      (addMeasure?.elements || []).map((element) => String(element.voice_id || '1'))
    )];
    const nextVoiceId = measureVoices.includes(addVoiceId)
      ? addVoiceId
      : measureVoices[0] || '1';
    const nextPartId = String(addPart?.id || '');
    const nextMeasureNumber = Number(addMeasure?.number) || 1;
    setAddPartId(nextPartId);
    setAddMeasureNumber(nextMeasureNumber);
    setAddVoiceId(nextVoiceId);
    setAddPosition(findNextAvailablePosition(
      notation,
      nextPartId,
      nextMeasureNumber,
      nextVoiceId,
      addDuration,
    ));
    return notation;
  }

  async function createHistoryCheckpoint(description) {
    return noteflowService.createVersion(scoreId, {
      expected_revision: revisionRef.current,
      description: `${description} at revision ${revisionRef.current}`,
    });
  }

  function recordHistoryCheckpoint(checkpoint) {
    setUndoStack((history) => [...history, checkpoint]);
    setRedoStack([]);
  }

  async function handleHistoryRestore(direction) {
    const sourceStack = direction === 'undo' ? undoStack : redoStack;
    if (!scoreId || sourceStack.length === 0 || mutationInFlightRef.current) return;

    mutationInFlightRef.current = true;
    setBusy(true);
    setErrorBanner('');
    try {
      const current = await createHistoryCheckpoint(
        direction === 'undo' ? 'Перед скасуванням дії' : 'Перед повторенням дії'
      );
      const target = sourceStack[sourceStack.length - 1];
      await noteflowService.restoreVersion(scoreId, target.id, {
        expected_revision: revisionRef.current,
      });
      if (direction === 'undo') {
        setUndoStack((history) => history.slice(0, -1));
        setRedoStack((history) => [...history, current]);
      } else {
        setRedoStack((history) => history.slice(0, -1));
        setUndoStack((history) => [...history, current]);
      }
      await loadScoreState(scoreId, selectedElementId);
      setStatusBanner(direction === 'undo' ? 'Останню зміну скасовано.' : 'Зміну повторено.');
    } catch (error) {
      if (error?.status === 409) {
        await reloadAfterRevisionConflict(scoreId, selectedElementId);
      }
      setErrorBanner(getApiErrorMessage(error, 'Не вдалося відновити ревізію.'));
    } finally {
      mutationInFlightRef.current = false;
      setBusy(false);
    }
  }

  async function reloadAfterRevisionConflict(targetScoreId, preferredSelectionId = '') {
    try {
      await loadScoreState(targetScoreId, preferredSelectionId);
      return true;
    } catch (error) {
      setErrorBanner(getApiErrorMessage(error, 'Не вдалося оновити актуальний стан партитури.'));
      return false;
    }
  }

  async function handleStartAndPollRecognition(event) {
    event.preventDefault();
    const validationError = validateUpload(selectedFile);
    setFileError(validationError);
    if (!selectedFile || validationError) return;
    if (!isAuthenticated) await ensureGuestSession();
    setBusy(true);
    setErrorBanner('');
    setRecognitionStatus('processing');

    try {
      let started;
      if (recognitionId) {
        started = await noteflowService.getRecognition(recognitionId);
      } else {
        setStatusBanner('Завантаження файлу...');
        let uploaded;
        try {
          uploaded = await noteflowService.uploadFile(selectedFile);
        } catch (error) {
          if ([400, 413, 415].includes(error?.status)) {
            setFileError(getApiErrorMessage(error, 'Недопустимий файл.'));
          }
          throw error;
        }
        if (!uploaded?.id) throw new Error('Сервер не повернув ID файлу.');
        started = await noteflowService.startRecognition({ file_id: uploaded.id });
      }
      const recId = String(started?.id ?? started?.recognition_id ?? started?.job_id ?? '');
      if (!recId) throw new Error('Сервер не повернув ID розпізнавання.');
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
          setRecognitionStatus(currentStatus);
          setStatusBanner(
            `Статус розпізнавання: ${formatRecognitionStatusUk(latest?.status || currentStatus)}`
          );
        }
      }

      if (['failed', 'error'].includes(currentStatus)) {
        setRecognitionId('');
        setRecognitionStatus('failed');
        setErrorBanner(latest?.error_message || latest?.error || latest?.detail || 'Розпізнавання завершилось помилкою.');
        return;
      }

      if (!['completed', 'done', 'succeeded'].includes(currentStatus)) {
        setRecognitionStatus('pending');
        setErrorBanner(
          'Розпізнавання ще не завершено. Натисніть «Розпізнати», щоб перевірити статус знову.'
        );
        return;
      }

      setRecognitionStatus('completed');
      const imported = await noteflowService.importScore({ recognition_id: recId });
      const importedScoreId = extractScoreIdFromPayload(imported);
      if (!importedScoreId) {
        throw new Error('Імпорт партитури не повернув ідентифікатор партитури сервера.');
      }
      setScoreId(importedScoreId);
      setActiveArchiveId('');
      await loadScoreState(importedScoreId);
      setRecognitionId('');
      setStatusBanner('Розпізнану партитуру завантажено з backend для редагування.');
    } catch (err) {
      setRecognitionStatus('failed');
      if (err?.status === 404 || err?.status === 403) setRecognitionId('');
      setErrorBanner(
        getApiErrorMessage(err, 'Помилка розпізнавання або імпорту партитури.')
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAddNote(event) {
    event.preventDefault();
    if (!scoreId) {
      setErrorBanner('Спочатку розпізнайте та імпортуйте партитуру перед редагуванням.');
      return;
    }
    if (mutationInFlightRef.current) return;
    if (!Number.isFinite(Number(addPosition)) || Number(addPosition) < 0) {
      setErrorBanner('Вкажіть коректну позицію ноти в межах такту.');
      return;
    }
    mutationInFlightRef.current = true;
    setBusy(true);
    setErrorBanner('');
    try {
      const historyCheckpoint = await createHistoryCheckpoint('Перед додаванням ноти');
      const response = await noteflowService.addNote(scoreId, {
        expected_revision: revisionRef.current,
        measure_number: Number(addMeasureNumber),
        part_id: addPartId,
        voice_id: addVoiceId || undefined,
        position: Number(addPosition),
        pitch: addPitch,
        octave: Number(addOctave),
        accidental: addAccidental || null,
        quarter_length: Number(addDuration),
      });
      revisionRef.current = Number(response.revision);
      setRevision(revisionRef.current);
      setMusicXmlText(response.musicxml);
      recordHistoryCheckpoint(historyCheckpoint);
      await loadScoreState(scoreId, response.element_id);
      setShowAddNoteForm(false);
      setStatusBanner('Нову ноту додано та збережено в поточній ревізії.');
    } catch (err) {
      if (err?.status === 409) {
        if (await reloadAfterRevisionConflict(scoreId, selectedElementId)) {
          setErrorBanner('Партитуру змінили в іншому запиті. Дані оновлено; перевірте позицію та повторіть додавання.');
        }
      } else {
        setErrorBanner(getApiErrorMessage(err, 'Не вдалося додати ноту.'));
      }
    } finally {
      mutationInFlightRef.current = false;
      setBusy(false);
    }
  }

  async function handleAddRest() {
    if (!scoreId) {
      setErrorBanner('Спочатку розпізнайте та імпортуйте партитуру перед редагуванням.');
      return;
    }
    if (mutationInFlightRef.current) return;
    mutationInFlightRef.current = true;
    setBusy(true);
    setErrorBanner('');
    try {
      const historyCheckpoint = await createHistoryCheckpoint('Перед додаванням паузи');
      const measureNumber = elements.length > 0
        ? Math.max(...elements.map((e) => Number(e.measure_number) || 1))
        : 1;
      const partId = elements.find((e) => e.part_id)?.part_id || 'P1';
      const response = await noteflowService.addRest(scoreId, {
        expected_revision: revisionRef.current,
        measure_number: measureNumber,
        part_id: partId,
        quarter_length: 1,
      });
      revisionRef.current = Number(response.revision);
      setRevision(revisionRef.current);
      setMusicXmlText(response.musicxml);
      recordHistoryCheckpoint(historyCheckpoint);
      await loadScoreState(scoreId, response.element_id);
      setStatusBanner('Нову паузу додано та збережено в поточній ревізії.');
    } catch (err) {
      if (err?.status === 409) {
        if (await reloadAfterRevisionConflict(scoreId, selectedElementId)) {
          setErrorBanner('Партитуру змінили в іншому запиті. Дані оновлено; повторіть додавання паузи.');
        }
      } else {
        setErrorBanner(getApiErrorMessage(err, 'Не вдалося додати паузу.'));
      }
    } finally {
      mutationInFlightRef.current = false;
      setBusy(false);
    }
  }

  async function handleDeleteSelected() {
    if (!selectedElementId || !scoreId) return;
    if (mutationInFlightRef.current) return;
    mutationInFlightRef.current = true;
    setBusy(true);
    setErrorBanner('');
    try {
      const historyCheckpoint = await createHistoryCheckpoint('Перед видаленням елемента');
      const response =
        selectedElement?.kind === 'rest'
          ? await noteflowService.deleteRest(scoreId, selectedElementId, revisionRef.current)
          : await noteflowService.deleteNote(scoreId, selectedElementId, revisionRef.current);
      revisionRef.current = Number(response.revision);
      setRevision(revisionRef.current);
      setMusicXmlText(response.musicxml);
      recordHistoryCheckpoint(historyCheckpoint);
      await loadScoreState(scoreId);
      setStatusBanner('Вибраний елемент видалено та збережено.');
    } catch (err) {
      if (err?.status === 409) {
        if (await reloadAfterRevisionConflict(scoreId, selectedElementId)) {
          setErrorBanner('Партитуру змінили в іншому запиті. Дані оновлено; перевірте вибір і повторіть видалення.');
        }
      } else {
        setErrorBanner(getApiErrorMessage(err, 'Не вдалося видалити елемент.'));
      }
    } finally {
      mutationInFlightRef.current = false;
      setBusy(false);
    }
  }

  async function handleApplyElementProperties(e) {
    e.preventDefault();
    if (!selectedElement || !scoreId) return;
    if (mutationInFlightRef.current) return;
    const changes = selectedElement.kind === 'rest'
      ? (Number(propDuration) === selectedElement.duration ? {} : { quarter_length: Number(propDuration) })
      : notePropertyChanges(selectedElement, selectedElementId, {
          pitch: propPitch, octave: propOctave, accidental: propAccidental, duration: propDuration,
        });
    if (Object.keys(changes).length === 0) return;
    mutationInFlightRef.current = true;
    setBusy(true);
    setErrorBanner('');
    try {
      const historyCheckpoint = await createHistoryCheckpoint('Перед оновленням елемента');
      const response = selectedElement.kind === 'rest'
        ? await noteflowService.updateRest(scoreId, selectedElementId, {
            expected_revision: revisionRef.current,
            ...changes,
          })
        : await noteflowService.updateNote(scoreId, selectedElementId, {
            expected_revision: revisionRef.current,
            ...changes,
          });
      revisionRef.current = Number(response.revision);
      setRevision(revisionRef.current);
      setMusicXmlText(response.musicxml);
      recordHistoryCheckpoint(historyCheckpoint);
      await loadScoreState(scoreId, selectedElementId);
      setStatusBanner('Властивості елемента оновлено та збережено.');
    } catch (err) {
      if (err?.status === 409) {
        if (await reloadAfterRevisionConflict(scoreId, selectedElementId)) {
          setErrorBanner('Партитуру змінили в іншому запиті. Дані оновлено; перевірте ноту і повторіть зміну.');
        }
      } else {
        setErrorBanner(getApiErrorMessage(err, 'Не вдалося оновити елемент.'));
      }
    } finally {
      mutationInFlightRef.current = false;
      setBusy(false);
    }
  }

  function handleSaveArchive() {
    if (!isAuthenticated) {
      setErrorBanner('Партитура тимчасова в гостьовій сесії. Увійдіть або зареєструйтесь, щоб зберегти її назавжди.');
      navigateTo('/login');
      return;
    }
    try {
      persistCurrentWork(scoreTitle, elements, musicXmlText);
      setErrorBanner('');
      setStatusBanner(`Партитуру «${scoreTitle}» збережено.`);
    } catch (error) {
      setErrorBanner(getApiErrorMessage(error, 'Не вдалося зберегти партитуру.'));
    }
  }

  async function handleSaveServerScore() {
    if (!isAuthenticated || !scoreId) {
      setErrorBanner('Партитура тимчасова в гостьовій сесії. Увійдіть або зареєструйтесь, щоб зберегти її назавжди.');
      navigateTo('/login');
      return;
    }
    setBusy(true);
    try {
      await noteflowService.createVersion(scoreId, {
        expected_revision: revisionRef.current,
        description: `Збережено NoteFlow, ревізія ${revisionRef.current}`,
      });
      setServerScores(await noteflowService.listScores());
      setErrorBanner('');
      setStatusBanner(`Партитуру «${scoreTitle}» збережено.`);
    } catch (error) {
      setErrorBanner(getApiErrorMessage(error, 'Не вдалося зберегти партитуру.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveAndExport() {
    setBusy(true);
    setErrorBanner('');
    try {
      if (!scoreId) {
        throw new Error('Спочатку розпізнайте та імпортуйте партитуру.');
      }
      const version = await noteflowService.createVersion(scoreId, {
        expected_revision: revision,
        description: `Збережено NoteFlow, ревізія ${revision}`,
      });
      const exp = await noteflowService.createExport(scoreId, { format: 'musicxml' });
      setExportJob(exp);
      await loadScoreState(scoreId, selectedElementId);
      setStatusBanner(`Створено версію ${version.version_number} та експорт MusicXML.`);
    } catch (err) {
      setErrorBanner(localizeSystemMessage(err?.message, 'Помилка збереження або експорту.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateExport(format) {
    if (!scoreId) {
      setErrorBanner('Спочатку розпізнайте та імпортуйте партитуру.');
      return;
    }
    setBusy(true);
    setErrorBanner('');
    try {
      let exp = await noteflowService.createExport(scoreId, { format });
      setExportJob(exp);
      for (let attempt = 0; exp.status === 'processing' || exp.status === 'pending'; attempt += 1) {
        if (attempt >= 60) {
          throw new Error('Експорт не завершився вчасно. Перевірте статус і спробуйте ще раз.');
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
        exp = await noteflowService.getExportStatus(exp.id);
        setExportJob(exp);
      }
      if (exp.status === 'failed') {
        throw new Error(exp.error_message || `Експорт у форматі ${format} завершився помилкою.`);
      }
      if (exp.status !== 'completed' || !exp.id) {
        throw new Error(`Неочікуваний статус експорту: ${exp.status}`);
      }
      await noteflowService.downloadExport(exp.id, format);
      setStatusBanner(`Експорт ${format.toUpperCase()} створено.`);
    } catch (err) {
      setErrorBanner(getApiErrorMessage(err, `Не вдалося експортувати ${format}.`));
    } finally {
      setBusy(false);
    }
  }

  if (route === '/') {
    return <WelcomePage onNavigate={navigateTo} isAuthenticated={isAuthenticated} />;
  }

  if (route === '/login' || route === '/register') {
    const isRegisterRoute = route === '/register';
    const submitAuth = (event) => {
      event.preventDefault();
      if (isRegisterRoute) handleRegister();
      else handleLogin();
    };

    return (
      <main className="auth-page" lang="uk">
        <section className="auth-card" aria-labelledby="auth-heading">
          <button type="button" className="auth-brand" onClick={() => navigateTo('/')}>
            <span aria-hidden="true">♫</span> NoteFlow
          </button>
          <p className="auth-eyebrow">{isRegisterRoute ? 'ВАШ МУЗИЧНИЙ РОБОЧИЙ ПРОСТІР' : 'З ПОВЕРНЕННЯМ'}</p>
          <h1 id="auth-heading">{isRegisterRoute ? 'Створіть обліковий запис' : 'Увійдіть до NoteFlow'}</h1>
          <p className="auth-intro">
            {isRegisterRoute ? 'Зберігайте партитури й продовжуйте з того місця, де зупинились.' : 'Продовжуйте працювати над партитурами.'}
          </p>
          <form className="auth-form" onSubmit={submitAuth}>
            {isRegisterRoute && (
              <label>
                Ім’я
                <input
                  className="input"
                  type="text"
                  autoComplete="name"
                  value={authUsername}
                  onChange={(event) => setAuthUsername(event.target.value)}
                  required
                />
              </label>
            )}
            <label>
              Ел. пошта
              <input
                className="input"
                type="email"
                autoComplete="email"
                value={authEmail}
                onChange={(event) => setAuthEmail(event.target.value)}
                required
              />
            </label>
            <label>
              Пароль
              <input
                className="input"
                type="password"
                autoComplete={isRegisterRoute ? 'new-password' : 'current-password'}
                value={authPassword}
                onChange={(event) => setAuthPassword(event.target.value)}
                required
              />
            </label>
            {errorBanner && <p className="auth-error" role="alert">{errorBanner}</p>}
            <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
              {busy ? 'Зачекайте…' : isRegisterRoute ? 'Створити обліковий запис' : 'Увійти'}
            </button>
          </form>
          <p className="auth-switch">
            {isRegisterRoute ? 'Вже маєте обліковий запис?' : 'Вперше у NoteFlow?'}{' '}
            <button type="button" onClick={() => navigateTo(isRegisterRoute ? '/login' : '/register')}>
              {isRegisterRoute ? 'Увійти' : 'Зареєструватися'}
            </button>
          </p>
          <button type="button" className="auth-back" onClick={() => navigateTo('/')}>← Назад до NoteFlow</button>
        </section>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-block">
          <button type="button" className="brand-title" onClick={() => navigateTo('/')}>
            <span className="brand-mark" aria-hidden="true">♫</span>
            <span>NoteFlow</span>
          </button>
          <nav className="nav-pills" aria-label="Основна навігація">
            <button
              type="button"
              className="nav-btn"
              onClick={() => navigateTo('/')}
            >
              Головна
            </button>
            <button
              type="button"
              className={`nav-btn ${route === '/create' ? 'active' : ''}`}
              onClick={() => navigateTo('/create')}
            >
              Редактор
            </button>
            <button
              type="button"
              className={`nav-btn ${route === '/saved' ? 'active' : ''}`}
              onClick={() => navigateTo('/saved')}
            >
              Збережені ({savedScoreCount})
            </button>
          </nav>
        </div>

        <div className="meta-pills">
          
          {isAuthenticated ? (
            <button type="button" className="btn btn-secondary account-action" onClick={handleLogout} disabled={busy}>
              Вийти
            </button>
          ) : (
            <div className="account-actions">
              <button type="button" className="btn btn-secondary" onClick={() => navigateTo('/login')}>Увійти</button>
              <button type="button" className="btn btn-primary" onClick={() => navigateTo('/register')}>Реєстрація</button>
            </div>
          )}
        </div>
      </header>

      {errorBanner && (
        <div className="toast toast-error" role="alert">
          <span>{errorBanner}</span>
          <button type="button" className="toast-close" aria-label="Закрити повідомлення" onClick={() => setErrorBanner('')}>
            ×
          </button>
        </div>
      )}

      {statusBanner && !errorBanner && (
        <div className="toast" role="status">
          <span>{statusBanner}</span>
        </div>
      )}

      {route === '/saved' ? (
        <section className="card saved-scores-card">
          <div className="saved-scores-heading">
            <h2>Збережені партитури</h2>
            {serverScores.length > 0 && (
              <span className="muted-text">{serverScores.length} партитур</span>
            )}
          </div>
          {!isAuthenticated ? (
            <p className="muted-text">Увійдіть, щоб переглянути збережені партитури.</p>
          ) : visibleSavedScores.length === 0 && serverScores.length === 0 ? (
            <div className="saved-empty-state">
              <span className="saved-empty-icon" aria-hidden="true">♫</span>
              <strong>Поки немає збережених партитур</strong>
              <p className="muted-text">Розпізнайте партитуру або збережіть поточну версію в редакторі.</p>
              <button type="button" className="btn btn-primary" onClick={() => navigateTo('/create')}>
                Перейти до редактора
              </button>
            </div>
          ) : (
            <div className="saved-list">
              {serverScores.filter((score) => !visibleSavedScores.some((item) => item.scoreId === score.id)).map((score) => (
                <div key={score.id} className="saved-item">
                  <div className="saved-item-main">
                    <strong>{score.title}</strong>
                    <div className="saved-item-meta">
                      {formatUpdatedDate(score.updated_at) && (
                        <span>Оновлено: {formatUpdatedDate(score.updated_at)}</span>
                      )}
                      <span>Ревізія: {score.draft_revision}</span>
                    </div>
                  </div>
                  <div className="saved-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      title="Відкрити партитуру в редакторі"
                      disabled={Boolean(deletingId) || Boolean(renamingId)}
                      onClick={() => handleOpenSavedScore({
                        id: `server-${score.id}`, scoreId: score.id, title: score.title, revision: score.draft_revision,
                      })}
                    >
                      Відкрити
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      title="Перейменувати партитуру"
                      disabled={Boolean(deletingId) || Boolean(renamingId)}
                      onClick={() => openRenameDialog(score)}
                    >
                      Перейменувати
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      title="Видалити партитуру"
                      disabled={Boolean(deletingId) || Boolean(renamingId)}
                      onClick={() => openDeleteDialog({ id: score.id, title: score.title })}
                    >
                      Видалити
                    </button>
                  </div>
                </div>
              ))}
              {visibleSavedScores.map((item) => (
                <div key={item.id} className="saved-item">
                  <div className="saved-item-main">
                    <strong>{item.title}</strong>
                    <div className="saved-item-meta">
                      {item.updatedAt && formatUpdatedDate(item.updatedAt) && (
                        <span>Оновлено: {formatUpdatedDate(item.updatedAt)}</span>
                      )}
                      {item.elements?.length > 0 && (
                        <span>Елементів: {item.elements.length}</span>
                      )}
                      <span>Ревізія: {item.revision || 1}</span>
                    </div>
                  </div>
                  <div className="saved-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      title="Відкрити партитуру в редакторі"
                      disabled={Boolean(deletingId) || Boolean(renamingId)}
                      onClick={() => handleOpenSavedScore(item)}
                    >
                      Відкрити
                    </button>
                    {item.scoreId ? (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        title="Перейменувати партитуру"
                        disabled={Boolean(deletingId) || Boolean(renamingId)}
                        onClick={() => openRenameDialog({
                          id: item.scoreId,
                          title: item.title,
                        })}
                      >
                        Перейменувати
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        title="Перейменувати партитуру"
                        disabled={Boolean(deletingId) || Boolean(renamingId)}
                        onClick={() => openRenameDialog({
                          id: item.id,
                          title: item.title,
                          local: true,
                        })}
                      >
                        Перейменувати
                      </button>
                    )}
                    {item.scoreId ? (
                      <button
                        type="button"
                        className="btn btn-danger"
                        title="Видалити партитуру"
                        disabled={Boolean(deletingId) || Boolean(renamingId)}
                        onClick={() => openDeleteDialog({
                          id: item.scoreId,
                          title: item.title,
                        })}
                      >
                        Видалити
                      </button>
                    ) : (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleDeleteSavedItem(item.id)}
                    >
                      Видалити
                    </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {renameTarget && (
            <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
              if (event.target === event.currentTarget) cancelRenameDialog();
            }}>
              <form className="score-dialog" role="dialog" aria-modal="true" aria-labelledby="rename-title" onSubmit={handleRenameScore}>
                <h3 id="rename-title">Перейменувати партитуру</h3>
                <label className="field-label" htmlFor="score-name">Назва партитури</label>
                <input
                  id="score-name"
                  className="input"
                  value={renameValue}
                  maxLength={255}
                  autoFocus
                  onChange={(event) => setRenameValue(event.target.value)}
                />
                {renameError && <p className="dialog-error" role="alert">{renameError}</p>}
                <div className="dialog-actions">
                  <button type="button" className="btn btn-secondary" disabled={Boolean(renamingId)} onClick={cancelRenameDialog}>
                    Скасувати
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={Boolean(renamingId)}>
                    {renamingId ? 'Збереження...' : 'Зберегти'}
                  </button>
                </div>
              </form>
            </div>
          )}
          {deleteTarget && (
            <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
              if (event.target === event.currentTarget) cancelDeleteDialog();
            }}>
              <div className="score-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-title">
                <h3 id="delete-title">Видалити партитуру?</h3>
                <p>
                  Ви впевнені, що хочете видалити <strong>{deleteTarget.title}</strong>?
                  Усі її версії та пов’язані експортні записи буде видалено.
                </p>
                <div className="dialog-actions">
                  <button type="button" className="btn btn-secondary" disabled={Boolean(deletingId)} onClick={cancelDeleteDialog}>
                    Скасувати
                  </button>
                  <button type="button" className="btn btn-danger" disabled={Boolean(deletingId)} onClick={handleConfirmDelete}>
                    {deletingId ? 'Видалення...' : 'Видалити'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="card upload-section">
            <form className="file-upload" onSubmit={handleStartAndPollRecognition}>
              <label className="field-label" htmlFor="score-file">Оберіть файл з нотами (PDF, PNG, JPG або JPEG; до {MAX_UPLOAD_SIZE_BYTES / 1024 / 1024} МБ)</label>
              <div className="file-upload-controls">
                <input
                  id="score-file"
                  type="file"
                  className="input"
                  accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                  disabled={busy}
                  aria-describedby="file-status"
                  onChange={(event) => {
                    const file = event.target.files?.[0] || null;
                    setSelectedFile(file);
                    setFileError(validateUpload(file));
                    setRecognitionId('');
                  }}
                />
                <button type="submit" className="btn btn-primary" disabled={busy || !selectedFile || Boolean(fileError)}>
                  Розпізнати
                </button>
              </div>
              <p id="file-status" className={fileError ? 'file-error' : 'selected-file-name'} role={fileError ? 'alert' : undefined}>
                {fileError || selectedFile?.name || 'Файл не вибрано'}
              </p>
              {!isAuthenticated && <p className="muted-text">Гостьова сесія тимчасова. Розпізнавання доступне без реєстрації.</p>}
            </form>
          </section>

          <section className="card score-info">
            <div className="staff-header">
              <div>
                <span className="section-eyebrow">НОТНИЙ РЕДАКТОР</span>
                <h3>{scoreTitle || 'Нова партитура'}</h3>
              </div>
              <div className="badges">
                <span className="badge">{elements.length} елементів</span>
                <span className={`badge recognition-badge recognition-${recognitionStatus}`}>
                  {formatRecognitionStatusUk(recognitionStatus)}
                </span>
              </div>
            </div>
          </section>

          <div className="action-toolbar">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowAddNoteForm((visible) => !visible)}
              disabled={busy || !scoreId}
              aria-expanded={showAddNoteForm}
              title="Додати ноту"
            >
              <span aria-hidden="true">＋</span> Нота
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleAddRest} disabled={busy || !scoreId}>
              <span aria-hidden="true">𝄽</span> Пауза
            </button>
            <span className="toolbar-divider" aria-hidden="true" />
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => handleHistoryRestore('undo')}
              disabled={busy || undoStack.length === 0}
              aria-label="Скасувати останню зміну"
              title="Скасувати останню зміну"
            >
              ↶
            </button>
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => handleHistoryRestore('redo')}
              disabled={busy || redoStack.length === 0}
              aria-label="Повторити зміну"
              title="Повторити зміну"
            >
              ↷
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleDeleteSelected}
              disabled={busy || !selectedElementId || !scoreId}
              title="Видалити вибраний елемент"
            >
              <span aria-hidden="true">⌫</span> Видалити
            </button>
            <span className="toolbar-spacer" />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={scoreId ? handleSaveServerScore : handleSaveArchive}
              disabled={busy || elements.length === 0}
              title="Зберегти партитуру"
            >
              <span aria-hidden="true">▣</span> Зберегти
            </button>
            <details className="export-menu">
              <summary className="btn btn-secondary" aria-label="Експорт партитури" title="Експорт партитури">
                <span aria-hidden="true">⇩</span> Експорт
              </summary>
              <div className="export-menu-items">
                <button type="button" onClick={() => handleCreateExport('musicxml')} disabled={busy || !scoreId}>
                  MusicXML
                </button>
                <button type="button" onClick={() => handleCreateExport('midi')} disabled={busy || !scoreId}>
                  MIDI
                </button>
                <button type="button" onClick={() => handleCreateExport('pdf')} disabled={busy || !scoreId}>
                  PDF
                </button>
                <button type="button" onClick={handleSaveAndExport} disabled={busy || !scoreId}>
                  Створити ревізію та експорт MusicXML
                </button>
              </div>
            </details>
          </div>

          <section className={`editor-layout ${selectedElement || showAddNoteForm ? 'has-properties' : ''}`}>
            <div className={`card props-card ${selectedElement || showAddNoteForm ? '' : 'is-empty'}`}>
              <div className="props-header">
                <h3>{showAddNoteForm && !selectedElement ? 'Додати ноту' : 'Властивості'}</h3>
                {selectedElement && (
                  <span className="tag">
                    {selectedElement.kind === 'rest'
                      ? 'ПАУЗА'
                      : selectedElement.kind === 'chord'
                        ? 'АКОРД'
                        : 'НОТА'}
                  </span>
                )}
              </div>

              {selectedElement ? (
                <form onSubmit={handleApplyElementProperties} className="props-form">
                  <div className="muted-text">Обрано: {selectedElementId}</div>

                  {selectedElement.kind !== 'rest' && (
                    <>
                      <div className="property-field">
                        <label className="field-label" htmlFor="property-pitch">Висота</label>
                        <select
                          id="property-pitch"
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
                      </div>

                      <div className="property-field">
                        <label className="field-label" htmlFor="property-octave">Октава</label>
                        <select
                          id="property-octave"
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
                      </div>

                      <div className="property-field">
                        <label className="field-label" htmlFor="property-accidental">Альтерація</label>
                        <select
                          id="property-accidental"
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
                      </div>
                    </>
                  )}

                  {selectedElement.grace ? (
                    <p className="muted-text">
                      Форшлаг ({selectedElement.type}); без ритмічної тривалості
                    </p>
                  ) : (
                    <div className="property-field">
                      <label className="field-label" htmlFor="property-duration">Тривалість</label>
                      <select
                        id="property-duration"
                        className="input"
                        value={propDuration}
                        onChange={(e) => setPropDuration(Number(e.target.value))}
                      >
                        {!DURATIONS.some((duration) => duration.value === propDuration) && (
                          <option value={propDuration}>{propDuration}</option>
                        )}
                        {DURATIONS.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <button type="submit" className="btn btn-primary" disabled={busy || !scoreId}>
                    {busy ? 'Збереження…' : 'Застосувати зміни'}
                  </button>
                </form>
              ) : (
                showAddNoteForm ? null : <p className="muted-text">Виберіть ноту на аркуші, щоб змінити її.</p>
              )}

              {showAddNoteForm && (
                <form onSubmit={handleAddNote} className="props-form add-note-form">
                  <h4>Додати ноту в партитуру</h4>
                  <div className="property-field">
                    <label className="field-label" htmlFor="add-note-part">Партія</label>
                    <select
                      id="add-note-part"
                      className="input"
                      value={addPartId}
                      onChange={(event) => {
                        setAddPartId(event.target.value);
                        const part = scoreNotation?.parts?.find(
                          (item) => String(item.id) === event.target.value
                        );
                        setAddMeasureNumber(Number(part?.measures?.[0]?.number) || 1);
                        setAddVoiceId('1');
                        setAddPosition(findNextAvailablePosition(
                          scoreNotation,
                          event.target.value,
                          Number(part?.measures?.[0]?.number) || 1,
                          '1',
                          addDuration,
                        ));
                      }}
                      required
                    >
                      {addPartOptions.map((part) => (
                        <option key={part.id} value={part.id}>{part.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="property-field">
                    <label className="field-label" htmlFor="add-note-measure">Тактовий номер</label>
                    <select
                      id="add-note-measure"
                      className="input"
                      value={addMeasureNumber}
                      onChange={(event) => {
                        const measureNumber = Number(event.target.value);
                        setAddMeasureNumber(measureNumber);
                        setAddPosition(findNextAvailablePosition(
                          scoreNotation,
                          addPartId,
                          measureNumber,
                          addVoiceId,
                          addDuration,
                        ));
                      }}
                      required
                    >
                      {addMeasureOptions.map((measureNumber) => (
                        <option key={measureNumber} value={measureNumber}>{measureNumber}</option>
                      ))}
                    </select>
                  </div>

                  <div className="property-field">
                    <label className="field-label" htmlFor="add-note-voice">Голос</label>
                    <select
                      id="add-note-voice"
                      className="input"
                      value={addVoiceId}
                      onChange={(event) => {
                        setAddVoiceId(event.target.value);
                        setAddPosition(findNextAvailablePosition(
                          scoreNotation,
                          addPartId,
                          addMeasureNumber,
                          event.target.value,
                          addDuration,
                        ));
                      }}
                    >
                      {addVoiceOptions.map((voiceId) => (
                        <option key={voiceId} value={voiceId}>{voiceId}</option>
                      ))}
                    </select>
                  </div>

                  <div className="property-field">
                    <label className="field-label" htmlFor="add-note-position">
                      Позиція в такті (чверті)
                    </label>
                    <input
                      id="add-note-position"
                      className="input"
                      type="number"
                      min="0"
                      step="0.125"
                      value={addPosition}
                      onChange={(event) => setAddPosition(event.target.value)}
                      required
                    />
                  </div>

                  <div className="property-field">
                    <label className="field-label" htmlFor="add-note-pitch">Нота</label>
                    <select
                      id="add-note-pitch"
                      className="input"
                      value={addPitch}
                      onChange={(event) => setAddPitch(event.target.value)}
                    >
                      {PITCHES.map((pitch) => <option key={pitch} value={pitch}>{pitch}</option>)}
                    </select>
                  </div>

                  <div className="property-field">
                    <label className="field-label" htmlFor="add-note-octave">Октава</label>
                    <select
                      id="add-note-octave"
                      className="input"
                      value={addOctave}
                      onChange={(event) => setAddOctave(Number(event.target.value))}
                    >
                      {OCTAVES.map((octave) => (
                        <option key={octave} value={octave}>{octave}</option>
                      ))}
                    </select>
                  </div>

                  <div className="property-field">
                    <label className="field-label" htmlFor="add-note-accidental">Альтерація</label>
                    <select
                      id="add-note-accidental"
                      className="input"
                      value={addAccidental}
                      onChange={(event) => setAddAccidental(event.target.value)}
                    >
                      {ACCIDENTALS.map((accidental) => (
                        <option key={accidental.value} value={accidental.value}>
                          {accidental.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="property-field">
                    <label className="field-label" htmlFor="add-note-duration">Тривалість</label>
                    <select
                      id="add-note-duration"
                      className="input"
                      value={addDuration}
                      onChange={(event) => setAddDuration(Number(event.target.value))}
                    >
                      {DURATIONS.map((duration) => (
                        <option key={duration.value} value={duration.value}>
                          {duration.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    Додати й зберегти ноту
                  </button>
                </form>
              )}
            </div>

            <div className="card staff-card">
              {scoreNotation ? (
                <ScoreRenderer
                  notation={scoreNotation}
                  selectedElementId={selectedElementId}
                  onSelectElement={selectElement}
                />
              ) : (
                <VexFlowStaff
                  elements={elements}
                  selectedElementId={selectedElementId}
                  onSelectElement={selectElement}
                  clef={activeClef}
                  timeSignature={timeSignature}
                  keySignature={keySignature}
                />
              )}

              {elements.length > 0 && (
                <details className="element-navigation">
                  <summary>
                    Перейти до елемента
                    <span>{elements.length} у партитурі</span>
                  </summary>
                  <label className="field-label" htmlFor="element-select">Елемент партитури</label>
                  <select
                    id="element-select"
                    className="input"
                    value={selectedElement?.id || ''}
                    onChange={(event) => selectElement(event.target.value)}
                  >
                    <option value="">— Виберіть елемент —</option>
                    {elements.map((element, index) => {
                      const label = element.kind === 'rest'
                        ? `Такт ${element.measure_number} · ${index + 1}. Пауза`
                        : element.kind === 'chord'
                          ? `Такт ${element.measure_number} · ${index + 1}. Акорд (${element.notes.map((tone) => (
                              `${tone.pitch}${tone.octave}${formatAccidentalSymbol(tone.accidental)}`
                            )).join(' ')})`
                          : `Такт ${element.measure_number} · ${index + 1}. ${element.pitch || 'C'}${element.octave ?? 4}${formatAccidentalSymbol(element.accidental)}`;
                      return <option key={element.id} value={element.id}>{label}</option>;
                    })}
                  </select>
                </details>
              )}
            </div>

          </section>

          <section className="xml-card">
            {exportJob && (
              <p className="export-status" role="status">
                Статус експорту {exportJob.format ? `${exportJob.format.toUpperCase()} · ` : ''}
                {formatExportStatusUk(exportJob.status)}
              </p>
            )}
            <details
              open={showXmlEditor}
              onToggle={(event) => setShowXmlEditor(event.currentTarget.open)}
            >
              <summary>Переглянути MusicXML</summary>
              <textarea
                className="xml-area"
                rows={10}
                value={musicXmlText}
                onChange={(event) => setMusicXmlText(event.target.value)}
                aria-label="Вихідний код MusicXML"
              />
            </details>
          </section>
        </>
      )}
    </div>
  );
}