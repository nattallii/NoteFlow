# NoteFlow Frontend

The React/Vite frontend uploads sheet-music images or PDFs, dispatches OMR
through the Music Project and Music Recognition Services, imports the
persisted MusicXML into the Editor & Export Service, and renders the Editor's
structured notation response with VexFlow. It displays processing failures
instead of substituting sample notation.

## Development

Install dependencies and run the frontend:

```bash
npm install
npm run dev
```

The local API defaults are Music Project `http://localhost:8002/api/v1`,
Music Recognition `http://localhost:8003/api/v1`, and Music Editor
`http://localhost:8004/api/v1`. Override these with Vite environment variables
when the services are hosted elsewhere:

- `VITE_MUSIC_PROJECT_API_URL`
- `VITE_MUSIC_RECOGNITION_API_URL`
- `VITE_MUSIC_EDITOR_API_URL`

Paste a valid Auth Service access token into the recognition form. The token is
kept in component state only and is sent to the services for the duration of
the workflow; it is not persisted in browser storage.

## Validation

```bash
npm test
npm run lint
npm run build
```
