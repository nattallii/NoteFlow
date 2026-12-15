import { useEffect, useMemo, useRef, useState } from 'react';
import { noteflowService } from './api/noteflowService';
import { clearToken, getToken, setToken, setGuestToken } from './api/client';
import VexFlowStaff from './components/VexFlowStaff';
import ScoreRenderer from './ScoreRenderer';
import { durationToType, getSelectedTone, normalizeElement } from './editorElements';
import { findNextAvailablePosition } from './noteInsertion.js';
import WelcomePage from './WelcomePage';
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

function getApiErrorMessage(error, fallback) {
  const detail = error?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((item) => {
      const field = Array.isArray(item?.loc) ? item.loc.slice(-1)[0] : '';
      return field ? `${field}: ${item.msg || 'invalid value'}` : item.msg || 'Invalid request';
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
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authUsername, setAuthUsername] = useState('');
  const [isAuthenticated, setIsAuthenticated] = useState(() => Boolean(getToken()));
  const [guestSessionId, setGuestSessionId] = useState('');

  const [projects, setProjects] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState('');
  const [newProjectTitle, setNewProjectTitle] = useState('Новий проєкт партитури');
  const [files, setFiles] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [activeFileId, setActiveFileId] = useState('');

  const [recognitionStatus, setRecognitionStatus] = useState('idle');
  const [scoreId, setScoreId] = useState('');
  const [activeArchiveId, setActiveArchiveId] = useState('');
  const [scoreTitle, setScoreTitle] = useState('Партитура без назви');
  const [revision, setRevision] = useState(1);

  const [savedScores, setSavedScores] = useState(() => getSavedScores());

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
  const [showXmlEditor, setShowXmlEditor] = useState(true);

  const [exportJob, setExportJob] = useState(null);
  const [statusBanner, setStatusBanner] = useState('Готово до роботи. Завантажте файл або редагуйте ноти.');
  const [errorBanner, setErrorBanner] = useState('');
  const [busy, setBusy] = useState(false);

  const fileInputRef = useRef(null);
  const revisionRef = useRef(1);
  const mutationInFlightRef = useRef(false);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(readRouteFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  function navigateTo(nextRoute) {
    const normalized =
      ['/create', '/saved', '/login', '/register'].includes(nextRoute) ? nextRoute : '/';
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

  async function handleOpenSavedScore(item) {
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
    setSelectedElementId(nextElements[0]?.tone_ids?.[0] || nextElements[0]?.id || '');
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

  function selectElement(id) {
    if (mutationInFlightRef.current) return;
    setSelectedElementId(id);
    const element = elements.find((item) => (
      item.id === id || item.tone_ids?.includes(id)
    ));
    if (!element) return;
    setPropDuration(Number(element.duration) || 1);
    if (element.kind !== 'rest') {
      const tone = getSelectedTone(element, id);
      setPropPitch(tone?.pitch || element.pitch || 'C');
      setPropOctave(Number(tone?.octave ?? element.octave ?? 4));
      setPropAccidental(tone?.accidental || element.accidental || '');
    }
  }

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
      const list = await noteflowService.listProjects();
      setProjects(Array.isArray(list) ? list : []);
      setStatusBanner('Вхід виконано.');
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
      setStatusBanner('Акаунт створено, вхід виконано.');
      const list = await noteflowService.listProjects();
      setProjects(Array.isArray(list) ? list : []);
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
    } catch {
      // Clear the local mode state even if logout request fails.
    }
    clearToken();
    setIsAuthenticated(false);
    setProjects([]);
    setFiles([]);
    setActiveProjectId('');
    setStatusBanner('Вихід виконано.');
  }

  useEffect(() => {
    if (route !== '/create' && route !== '/saved') return undefined;
    let mounted = true;
    (async () => {
      try {
        try {
          const account = await noteflowService.getCurrentAccount();
          if (!mounted) return;
          if (account.authenticated) {
            setIsAuthenticated(true);
          } else {
            setIsAuthenticated(false);
            if (account.guest_session_id) {
              setGuestSessionId(account.guest_session_id);
              setStatusBanner('Guest session restored.');
              return;
            }
            const guest = await noteflowService.createGuestSession();
            if (!mounted) return;
            setGuestToken(guest.guest_token);
            setGuestSessionId(guest.guest_session_id);
            setStatusBanner('Guest mode ready. Upload and convert without an account.');
            return;
          }
        } catch (err) {
          if (err?.status !== 401) throw err;
          if (!mounted) return;
          setIsAuthenticated(false);
          const guest = await noteflowService.createGuestSession();
          setGuestToken(guest.guest_token);
          setGuestSessionId(guest.guest_session_id);
          setStatusBanner('Guest mode ready. Upload and convert without an account.');
          return;
        }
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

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
      if (!isAuthenticated) {
        if (!guestSessionId) {
          const guest = await noteflowService.createGuestSession();
          setGuestToken(guest.guest_token);
          setGuestSessionId(guest.guest_session_id);
        }
        const uploaded = await noteflowService.uploadGuestFile(selectedFile);
        const fileId = String(uploaded?.id ?? uploaded?.file_id ?? '');
        if (fileId) setActiveFileId(fileId);
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        setStatusBanner(`Guest file uploaded: ${selectedFile.name}`);
        setBusy(false);
        return;
      }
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

  async function loadScoreState(targetScoreId, preferredSelectionId = '') {
    const id = targetScoreId || scoreId;
    if (!id) return false;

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
      throw new Error('The score changed while it was loading. Please retry.');
    }

    const parsedElements = extractElementsFromNotation(notation);
    if (!Array.isArray(parsedElements)) {
      throw new Error('The score notation endpoint returned no supported musical elements.');
    }

    const nextTitle = notation.title || scoreTitle;
    const nextXml = extractXmlFromPayload(content);
    if (!nextXml) {
      throw new Error('The score content endpoint returned no MusicXML.');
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
    const selectedId = parsedElements.length === 0
      ? ''
      : preferredElement && preferredSelectionId
        ? preferredSelectionId
        : parsedElements[0].tone_ids?.[0] || parsedElements[0].id;
    const selectedItem = parsedElements.find((element) => (
      element.id === selectedId || element.tone_ids?.includes(selectedId)
    ));
    setSelectedElementId(selectedId);
    if (selectedItem) {
      setPropDuration(Number(selectedItem.duration) || 1);
      if (selectedItem.kind !== 'rest') {
        const tone = getSelectedTone(selectedItem, selectedId);
        setPropPitch(tone?.pitch || selectedItem.pitch || 'C');
        setPropOctave(Number(tone?.octave ?? selectedItem.octave ?? 4));
        setPropAccidental(tone?.accidental || selectedItem.accidental || '');
      }
    }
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

  async function reloadAfterRevisionConflict(targetScoreId, preferredSelectionId = '') {
    try {
      await loadScoreState(targetScoreId, preferredSelectionId);
      return true;
    } catch (error) {
      setErrorBanner(getApiErrorMessage(error, 'Could not refresh the latest score state.'));
      return false;
    }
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
      const imported = await noteflowService.importScore({ recognition_id: recId });
      const importedScoreId = extractScoreIdFromPayload(imported);
      if (!importedScoreId) {
        throw new Error('Score import did not return a backend score ID.');
      }
      setScoreId(importedScoreId);
      setActiveArchiveId('');
      await loadScoreState(importedScoreId);
      setStatusBanner('Розпізнану партитуру завантажено з backend для редагування.');
    } catch (err) {
      setRecognitionStatus('failed');
      setErrorBanner(
        localizeSystemMessage(err?.message, 'Помилка розпізнавання або імпорту партитури.')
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
      const response =
        selectedElement?.kind === 'rest'
          ? await noteflowService.deleteRest(scoreId, selectedElementId, revisionRef.current)
          : await noteflowService.deleteNote(scoreId, selectedElementId, revisionRef.current);
      revisionRef.current = Number(response.revision);
      setRevision(revisionRef.current);
      setMusicXmlText(response.musicxml);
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
    mutationInFlightRef.current = true;
    setBusy(true);
    setErrorBanner('');
    try {
      const durNum = Number(propDuration) || 1;
      const response = selectedElement.kind === 'rest'
        ? await noteflowService.updateRest(scoreId, selectedElementId, {
            expected_revision: revisionRef.current,
            quarter_length: durNum,
          })
        : await noteflowService.updateNote(scoreId, selectedElementId, {
            expected_revision: revisionRef.current,
            pitch: propPitch,
            octave: Number(propOctave),
            accidental: propAccidental || null,
            quarter_length: durNum,
          });
      revisionRef.current = Number(response.revision);
      setRevision(revisionRef.current);
      setMusicXmlText(response.musicxml);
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
    persistCurrentWork(scoreTitle, elements, musicXmlText);
    setStatusBanner(`Партитуру «${scoreTitle}» збережено в локальний архів.`);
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
        description: `Saved by NoteFlow at revision ${revision}`,
      });
      const exp = await noteflowService.createExport(scoreId, { format: 'musicxml' });
      setExportJob(exp);
      await loadScoreState(scoreId);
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
          throw new Error('Export did not finish in time. Check its status and try again.');
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
        exp = await noteflowService.getExportStatus(exp.id);
        setExportJob(exp);
      }
      if (exp.status === 'failed') {
        throw new Error(exp.error_message || `The ${format} export failed.`);
      }
      if (exp.status !== 'completed' || !exp.id) {
        throw new Error(`Unexpected export status: ${exp.status}`);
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
      <main className="auth-page" lang="en">
        <section className="auth-card" aria-labelledby="auth-heading">
          <button type="button" className="auth-brand" onClick={() => navigateTo('/')}>
            <span aria-hidden="true">♫</span> NoteFlow
          </button>
          <p className="auth-eyebrow">{isRegisterRoute ? 'YOUR MUSIC WORKSPACE' : 'WELCOME BACK'}</p>
          <h1 id="auth-heading">{isRegisterRoute ? 'Create your account' : 'Log in to NoteFlow'}</h1>
          <p className="auth-intro">
            {isRegisterRoute ? 'Save projects and pick up where your music left off.' : 'Continue working on your music projects.'}
          </p>
          <form className="auth-form" onSubmit={submitAuth}>
            {isRegisterRoute && (
              <label>
                Name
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
              Email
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
              Password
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
              {busy ? 'Please wait…' : isRegisterRoute ? 'Create account' : 'Log in'}
            </button>
          </form>
          <p className="auth-switch">
            {isRegisterRoute ? 'Already have an account?' : 'New to NoteFlow?'}{' '}
            <button type="button" onClick={() => navigateTo(isRegisterRoute ? '/login' : '/register')}>
              {isRegisterRoute ? 'Log in' : 'Sign up'}
            </button>
          </p>
          <button type="button" className="auth-back" onClick={() => navigateTo('/')}>← Back to NoteFlow</button>
        </section>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-block">
          <span className="brand-title">NoteFlow Studio · VexFlow</span>
          <nav className="nav-pills">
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
          {isAuthenticated ? (
            <button type="button" className="btn btn-secondary" onClick={handleLogout}>Вийти</button>
          ) : (
            <>
              <input
                className="input"
                type="text"
                placeholder="Ім'я"
                value={authUsername}
                onChange={(e) => setAuthUsername(e.target.value)}
              />
              <input
                className="input"
                type="email"
                placeholder="Email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
              />
              <input
                className="input"
                type="password"
                placeholder="Пароль"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
              />
              <button type="button" className="btn btn-secondary" onClick={handleLogin} disabled={busy}>Увійти</button>
              <button type="button" className="btn btn-primary" onClick={handleRegister} disabled={busy}>Реєстрація</button>
            </>
          )}
        </div>
      </header>

      <div className="action-toolbar">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setShowAddNoteForm((visible) => !visible)}
          disabled={busy || !scoreId}
        >
          + Нота
        </button>
        <button type="button" className="btn btn-secondary" onClick={handleAddRest} disabled={busy || !scoreId}>
          + Пауза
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

              <div className="element-strip">
                {elements.map((el, idx) => {
                  const active = el.id === selectedElementId ||
                    el.tone_ids?.includes(selectedElementId);
                  const selectionId = el.kind === 'chord'
                    ? el.tone_ids?.[0] || el.id
                    : el.id;
                  const label =
                    el.kind === 'rest'
                      ? `#${idx + 1} Пауза`
                      : el.kind === 'chord'
                        ? `#${idx + 1} Акорд (${el.notes.map((tone) => (
                            `${tone.pitch}${tone.octave}${formatAccidentalSymbol(tone.accidental)}`
                          )).join(' ')})`
                        : `#${idx + 1} ${el.pitch || 'C'}${el.octave ?? 4}${formatAccidentalSymbol(el.accidental)}`;
                  return (
                    <button
                      key={el.id}
                      type="button"
                      className={`chip ${active ? 'chip-active' : ''}`}
                      onClick={() => selectElement(selectionId)}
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

              {showAddNoteForm && (
                <form onSubmit={handleAddNote} className="props-form add-note-form">
                  <h4>Додати ноту в партитуру</h4>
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

                  <label className="field-label" htmlFor="add-note-pitch">Нота</label>
                  <select
                    id="add-note-pitch"
                    className="input"
                    value={addPitch}
                    onChange={(event) => setAddPitch(event.target.value)}
                  >
                    {PITCHES.map((pitch) => <option key={pitch} value={pitch}>{pitch}</option>)}
                  </select>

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

                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    Додати й зберегти ноту
                  </button>
                </form>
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
                <button type="button" className="btn btn-secondary" onClick={() => handleCreateExport('musicxml')} disabled={busy || !scoreId}>
                  MusicXML
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => handleCreateExport('midi')} disabled={busy || !scoreId}>
                  MIDI
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => handleCreateExport('pdf')} disabled={busy || !scoreId}>
                  PDF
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