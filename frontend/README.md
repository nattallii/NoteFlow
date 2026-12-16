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

The Local API requests use the Vite proxy and `/api/v1` routes. Set
`VITE_API_BASE_URL` when the frontend should call a different API base URL
directly.

Visitors can create a temporary guest session and upload, recognize, edit,
and export a score without authentication. Guest and access tokens are kept
as HttpOnly cookies; the frontend no longer stores authentication tokens in
localStorage. Registered users can access permanent projects and scores.

The root URL (`/`) is a presentation-only welcome page. The existing workspace
is available at `/#/create`, saved scores at `/#/saved`, and authentication at
`/#/login` and `/#/register`. Opening the welcome page does not initialize a
guest session or make API requests.

The editor keeps its editing toolbar and selected-element properties above the
notation. The score redraws as its container changes width and scrolls
horizontally when a system needs more room than the screen provides. Errors
remain visible in dismissible notifications; local archive saves use browser
storage.

Selecting a notehead or rest highlights its stable score ID without redrawing
the score; clicking empty notation space clears the selection. Changes are
applied only after the server confirms the edit and the notation is refreshed.

## Validation

```bash
npm test
npm run lint
npm run build
```
