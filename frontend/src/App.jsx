import { useState } from 'react'
import ScoreRenderer from './ScoreRenderer'
import { prepareNotation } from './scoreNotation'
import './App.css'

const MUSIC_PROJECT_API = import.meta.env.VITE_MUSIC_PROJECT_API_URL ?? 'http://localhost:8002/api/v1'
const MUSIC_RECOGNITION_API = import.meta.env.VITE_MUSIC_RECOGNITION_API_URL ?? 'http://localhost:8003/api/v1'
const MUSIC_EDITOR_API = import.meta.env.VITE_MUSIC_EDITOR_API_URL ?? 'http://localhost:8004/api/v1'
const POLL_INTERVAL_MS = 3000
const MAX_POLL_ATTEMPTS = 305

async function requestJson(url, token, options = {}) {
  const headers = new Headers(options.headers)
  headers.set('Authorization', `Bearer ${token}`)
  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  const response = await fetch(url, { ...options, headers })
  const body = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(body?.detail || `Request failed with status ${response.status}.`)
  }
  return body
}

function sleep(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds))
}

function fileTitle(filename) {
  return filename.replace(/\.[^.]+$/, '').trim() || 'Recognized sheet music'
}

function App() {
  const [tokenInput, setTokenInput] = useState('')
  const [file, setFile] = useState(null)
  const [working, setWorking] = useState(false)
  const [stage, setStage] = useState('')
  const [error, setError] = useState('')
  const [score, setScore] = useState(null)
  const [notation, setNotation] = useState(null)
  const [recognizedNoteCount, setRecognizedNoteCount] = useState(0)

  async function recognize(event) {
    event.preventDefault()
    if (!file) {
      setError('Choose a JPG, PNG, or PDF sheet-music file.')
      return
    }
    const token = tokenInput.trim().replace(/^Bearer\s+/i, '')
    if (!token) {
      setError('Enter an access token from the Auth Service.')
      return
    }

    setWorking(true)
    setError('')
    setScore(null)
    setNotation(null)
    setRecognizedNoteCount(0)

    let recognitionCompleted = false
    try {
      setStage('Creating a music project…')
      const project = await requestJson(`${MUSIC_PROJECT_API}/projects`, token, {
        method: 'POST',
        body: JSON.stringify({ title: fileTitle(file.name) }),
      })

      setStage('Uploading the original sheet music…')
      const upload = new FormData()
      upload.append('upload', file)
      const uploadedFile = await requestJson(
        `${MUSIC_PROJECT_API}/projects/${project.id}/files`,
        token,
        { method: 'POST', body: upload },
      )

      setStage('Submitting the image to the OMR service…')
      const recognitionRequest = await requestJson(
        `${MUSIC_PROJECT_API}/files/${uploadedFile.id}/recognition`,
        token,
        { method: 'POST' },
      )

      let completedRequest = recognitionRequest
      for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
        if (completedRequest.status === 'failed') {
          throw new Error(completedRequest.error_message || 'Optical music recognition failed.')
        }
        if (completedRequest.status === 'completed') break
        setStage(
          completedRequest.status === 'processing'
            ? 'Audiveris is recognizing the notation…'
            : 'Waiting for the OMR worker…',
        )
        await sleep(POLL_INTERVAL_MS)
        completedRequest = await requestJson(
          `${MUSIC_PROJECT_API}/recognition/${recognitionRequest.id}`,
          token,
        )
      }
      if (completedRequest.status !== 'completed') {
        throw new Error('Recognition is still running. Please retry checking the task shortly.')
      }
      recognitionCompleted = true

      const recognitionId = completedRequest.recognition_service_task_id
      if (!recognitionId) {
        throw new Error('Recognition completed without a linked recognition task.')
      }

      setStage('Verifying the persisted MusicXML result…')
      const result = await requestJson(
        `${MUSIC_RECOGNITION_API}/recognition/${recognitionId}/result`,
        token,
      )
      if (result.task_status !== 'completed' || !result.result?.id) {
        throw new Error('The completed recognition task has no persisted result.')
      }

      setStage('Importing MusicXML into the score editor…')
      const importedScore = await requestJson(`${MUSIC_EDITOR_API}/scores/import`, token, {
        method: 'POST',
        body: JSON.stringify({ recognition_id: recognitionId }),
      })

      setStage('Loading the imported score notation…')
      const [content, scoreNotation] = await Promise.all([
        requestJson(`${MUSIC_EDITOR_API}/scores/${importedScore.id}/content`, token),
        requestJson(`${MUSIC_EDITOR_API}/scores/${importedScore.id}/notation`, token),
      ])
      if (
        content.score_id !== importedScore.id
        || scoreNotation.score_id !== importedScore.id
        || content.revision !== scoreNotation.revision
        || content.revision !== importedScore.draft_revision
        || !content.musicxml?.trim()
      ) {
        throw new Error('The imported score content and notation are inconsistent.')
      }
      const preparedNotation = prepareNotation(scoreNotation)

      setScore(importedScore)
      setNotation(scoreNotation)
      setRecognizedNoteCount(preparedNotation.noteCount)
      setStage('Recognition and score import completed.')
    } catch (recognitionError) {
      setError(
        recognitionError instanceof Error
          ? recognitionError.message
          : 'Recognition failed. No demo notation was substituted.',
      )
      setStage(
        recognitionCompleted
          ? 'Recognition completed, but score import or display failed.'
          : 'Recognition failed.',
      )
    } finally {
      setWorking(false)
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="NoteFlow home">
          <span className="brand-mark" aria-hidden="true">N</span>
          <span>NoteFlow</span>
        </a>
        <span className="topbar-label">Sheet music recognition</span>
      </header>

      <section className="intro">
        <p className="eyebrow">FROM IMAGE TO SCORE</p>
        <h1>Bring your sheet music to life.</h1>
        <p className="intro-copy">
          Upload a scan or photo and NoteFlow will recognize the notation, import the
          resulting MusicXML, and render the actual score.
        </p>
      </section>

      <section className="workspace">
        <form className="upload-card" onSubmit={recognize}>
          <div className="card-heading">
            <span className="step-number">01</span>
            <div>
              <h2>Recognize a score</h2>
              <p>JPG, PNG, or PDF · maximum size set by the Music Project Service</p>
            </div>
          </div>

          <label className="field-label" htmlFor="access-token">Auth Service access token</label>
          <input
            id="access-token"
            className="text-input"
            type="password"
            autoComplete="off"
            value={tokenInput}
            onChange={(event) => setTokenInput(event.target.value)}
            placeholder="Paste your access token"
            required
          />
          <p className="field-help">Used only for these API requests; it is not saved.</p>

          <label className="file-picker" htmlFor="sheet-music-file">
            <span className="upload-icon" aria-hidden="true">↑</span>
            <span className="file-picker-title">
              {file ? file.name : 'Choose sheet music'}
            </span>
            <span className="file-picker-help">
              {file ? `${(file.size / 1024 / 1024).toFixed(2)} MB` : 'or drop a JPG, PNG, or PDF'}
            </span>
            <input
              id="sheet-music-file"
              type="file"
              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>

          <button className="primary-button" type="submit" disabled={working || !file}>
            {working ? 'Processing score…' : 'Recognize sheet music'}
          </button>
          {stage && (
            <p className={`status-message ${error ? 'status-failed' : ''}`} role="status">
              <span className="status-dot" aria-hidden="true" />
              {stage}
            </p>
          )}
          {error && <p className="error-message" role="alert">{error}</p>}
        </form>

        <aside className="pipeline-card" aria-label="Recognition workflow">
          <p className="eyebrow">THE PIPELINE</p>
          <ol className="pipeline-list">
            <li><span>1</span><div><strong>Upload</strong><small>Original image stored privately</small></div></li>
            <li><span>2</span><div><strong>Recognize</strong><small>Audiveris extracts musical notation</small></div></li>
            <li><span>3</span><div><strong>Import</strong><small>Validated MusicXML becomes a score</small></div></li>
            <li><span>4</span><div><strong>Render</strong><small>VexFlow draws the imported notes</small></div></li>
          </ol>
          <p className="pipeline-footnote">
            Failed recognition is shown as an error. NoteFlow never replaces a failed
            result with sample notes.
          </p>
        </aside>
      </section>

      {score && notation && (
        <section className="result-section">
          <div className="result-heading">
            <div>
              <p className="eyebrow">RECOGNIZED SCORE</p>
              <h2>{score.title}</h2>
              <p className="result-meta">
                Revision {score.draft_revision} · {recognizedNoteCount} notes and chords · {notation.parts.length} parts
              </p>
            </div>
            <span className="success-badge">Imported</span>
          </div>
          <ScoreRenderer notation={notation} />
        </section>
      )}

      <footer className="footer">
        <span>NoteFlow · Music recognition and score editing</span>
        <span>OMR results are preserved as MusicXML</span>
      </footer>
    </main>
  )
}

export default App
