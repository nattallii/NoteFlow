import { apiRequest } from './client';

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

function extractMissingFieldDetails(err) {
  const detail = err?.data?.detail;
  if (!Array.isArray(detail) || detail.length === 0) return '';
  const fields = detail
    .map((item) => {
      const loc = Array.isArray(item?.loc) ? item.loc.slice(1).join('.') || item.loc.join('.') : '';
      const msg = item?.msg || '';
      return loc ? `${loc} (${msg})` : msg;
    })
    .filter(Boolean);
  return fields.length > 0 ? ` Поля сервера: ${fields.join(', ')}.` : '';
}

export const noteflowService = {
  // --- Проєкти та файли ---
  listProjects() {
    return apiRequest(`${API_PREFIX}/projects`);
  },

  createProject(payload) {
    return apiRequest(`${API_PREFIX}/projects`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getProject(projectId) {
    return apiRequest(`${API_PREFIX}/projects/${encodeURIComponent(projectId)}`);
  },

  listProjectFiles(projectId) {
    return apiRequest(`${API_PREFIX}/projects/${encodeURIComponent(projectId)}/files`);
  },

  async uploadProjectFile(projectId, file, extraMeta = {}) {
    if (!file) {
      throw new Error('Не обрано файл для завантаження.');
    }

    const candidateFieldNames = ['upload', 'file', 'upload_file', 'document', 'source_file'];
    let lastError = null;

    for (const fieldName of candidateFieldNames) {
      const formData = new FormData();
      formData.append(fieldName, file, file.name);

      if (extraMeta?.title) {
        formData.append('title', String(extraMeta.title));
      }

      try {
        return await apiRequest(
          `${API_PREFIX}/projects/${encodeURIComponent(projectId)}/files`,
          {
            method: 'POST',
            body: formData,
          }
        );
      } catch (err) {
        lastError = err;
        const status = err?.status ?? err?.response?.status;
        const msg = String(err?.message || '').toLowerCase();
        const isValidationError =
          status === 422 ||
          status === 400 ||
          msg.includes('field required') ||
          msg.includes('unprocessable');

        if (!isValidationError) {
          throw err;
        }
      }
    }

    const fieldHint = extractMissingFieldDetails(lastError);
    const baseMsg = lastError?.message || 'Сервер відхилив завантаження файлу (422).';
    const enrichedErr = new Error(`${baseMsg}${fieldHint}`);
    enrichedErr.status = lastError?.status;
    enrichedErr.data = lastError?.data;
    throw enrichedErr;
  },

  // --- Розпізнавання та імпорт ---
  async startRecognition(payload) {
    const body = {
      project_id: payload?.project_id,
      file_id: payload?.file_id,
    };

    try {
      const task = await apiRequest(`${API_PREFIX}/recognition`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      return {
        ...task,
        id: task?.id || task?.recognition_service_task_id,
      };
    } catch (err) {
      const status = err?.status ?? err?.response?.status;
      if (status === 404 && body.file_id) {
        const reqRecord = await apiRequest(
          `${API_PREFIX}/files/${encodeURIComponent(body.file_id)}/recognition`,
          {
            method: 'POST',
          }
        );
        return {
          ...reqRecord,
          id: reqRecord?.recognition_service_task_id || reqRecord?.id,
        };
      }
      throw err;
    }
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

  createExport(scoreId, payload) {
    return apiRequest(`${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/exports`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getExportStatus(scoreId, exportId) {
    return apiRequest(
      `${API_PREFIX}/scores/${encodeURIComponent(scoreId)}/exports/${encodeURIComponent(exportId)}`
    );
  },
};