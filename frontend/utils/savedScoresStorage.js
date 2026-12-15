const STORAGE_KEY = 'noteflow_saved_scores_v1';

export function getSavedScores() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveScoreRecord(record) {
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
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ігноруємо помилки квоти сховища
  }

  return updated;
}

export function deleteSavedScore(id) {
  const updated = getSavedScores().filter((item) => item.id !== String(id));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ігноруємо помилки квоти сховища
  }
  return updated;
}