import { apiRequest, downloadApiFile, getToken } from './client';

const API_PREFIX = '/api/v1';

function buildQueryString(params = {}) {
  const entries = Object.entries(params).filter(
    ([, value]) => value !== undefined && value !== null && value !== ''
  );
  if (entries.length === 0) return '';
  const search = new URLSearchParams();
  for (const [key, value] of entries) {
    search.set(key, String(value));
  }
  return `?${search.toString()}`;
}

export const noteflowService = {
  createGuestSession() {
    return apiRequest(`${API_PREFIX}/auth/guest/session`, { method: 'POST' });
  },
  getCurrentAccount() {
    return apiRequest(`${API_PREFIX}/auth/me`);
  },
  logout() {
    return apiRequest(`${API_PREFIX}/auth/logout`, { method: 'POST' });
  },
  register(payload) {
    return apiRequest(`${API_PREFIX}/auth/register`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  login(payload) {
    return apiRequest(`${API_PREFIX}/auth/login`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  refresh(refreshToken) {
    return apiRequest(`${API_PREFIX}/auth/refresh`, {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
  },
  async uploadFile(file) {
    if (!file) throw new Error('Не обрано файл для завантаження.');
    const formData = new FormData();
    formData.append('upload', file, file.name);
    const endpoint = getToken() ? `${API_PREFIX}/files` : `${API_PREFIX}/guest/files`;
    return apiRequest(endpoint, {
      method: 'POST',
      body: formData,
    });
  },

  // --- Розпізнавання та імпорт ---
  async startRecognition(payload) {
    return apiRequest(`${API_PREFIX}/recognition`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getRecognition(recognitionId) {
    return apiRequest(`${API_PREFIX}/recognition/${encodeURIComponent(recognitionId)}`);
  },

  getRecognitionResult(recognitionId) {
    return apiRequest(`${API_PREFIX}/recognition/${encodeURIComponent(recognitionId)}/result`);
  },

  retryRecognition(recognitionId) {
    return apiRequest(`${API_PREFIX}/recognition/${encodeURIComponent(recognitionId)}/retry`, {
      method: 'POST',
    });
  },

  importScore(payload) {
    return apiRequest(`${API_PREFIX}/scores/import`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listScores() {
    return apiRequest(`${API_PREFIX}/scores`);
  },
  updateScore(scoreId, payload) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  claimGuestScore(scoreId) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/claim`, {
      method: 'POST',
    });
  },
  deleteScore(scoreId) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}`, {
      method: 'DELETE',
    });
  },

  // --- Партитура та редагування елементів ---
  getScoreNotation(scoreId) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/notation`);
  },

  getScoreContent(scoreId) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/content`);
  },

  addNote(scoreId, payload) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/notes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateNote(scoreId, noteId, payload) {
    return apiRequest(
      `${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/notes/${encodeURIComponent(noteId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },

  deleteNote(scoreId, noteId, expectedRevision) {
    const query = buildQueryString({ expected_revision: expectedRevision });
    return apiRequest(
      `${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/notes/${encodeURIComponent(noteId)}${query}`,
      {
        method: 'DELETE',
      }
    );
  },
  addRest(scoreId, payload) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/rests`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateRest(scoreId, restId, payload) {
    return apiRequest(
      `${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/rests/${encodeURIComponent(restId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },

  deleteRest(scoreId, restId, expectedRevision) {
    const query = buildQueryString({ expected_revision: expectedRevision });
    return apiRequest(
      `${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/rests/${encodeURIComponent(restId)}${query}`,
      {
        method: 'DELETE',
      }
    );
  },

  // --- Версії та експорт ---
  createVersion(scoreId, payload) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/versions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listVersions(scoreId) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/versions`);
  },
  getVersion(scoreId, versionId) {
    return apiRequest(
      `${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/versions/${encodeURIComponent(versionId)}`
    );
  },
  restoreVersion(scoreId, versionId, payload) {
    return apiRequest(
      `${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  createExport(scoreId, payload) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/exports`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getExportStatus(exportId) {
    return apiRequest(
      `${API_PREFIX}/exports/${encodeURIComponent(exportId)}`
    );
  },
  downloadExport(exportId, format) {
    return downloadApiFile(
      `${API_PREFIX}/exports/${encodeURIComponent(exportId)}/download`,
      `noteflow-export-${exportId}.${format === 'midi' ? 'mid' : format}`
    );
  },
};