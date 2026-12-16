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

Sign in or register to upload, recognize, edit, save, and export scores.
The access token is kept in an HttpOnly cookie and in memory during the
current session, not in localStorage. Uploads are owned by the account and do
not require or create a project. The saved scores page includes account-owned
scores and previously saved local archive entries.

Uploads accept PDF, PNG, JPG, and JPEG. The default limit is 20 MiB; if the
project service's `MAX_UPLOAD_SIZE_BYTES` is changed, set the frontend build
variable `VITE_MAX_UPLOAD_SIZE_BYTES` to the same byte value. The backend also
validates file signatures, content, and PDF page count.

The root URL (`/`) is a presentation-only welcome page. The existing workspace
is available at `/#/create`, saved scores at `/#/saved`, and authentication at
`/#/login` and `/#/register`. Opening the welcome page does not make API requests.

The editor keeps its editing toolbar and selected-element properties above the
notation. The score redraws as its container changes width and scrolls
horizontally when a system needs more room than the screen provides. Errors
remain visible in dismissible notifications. Saving an account score creates
a server-side version; older local archive entries remain available.

Selecting a notehead or rest highlights its stable score ID without redrawing
the score; clicking empty notation space clears the selection. Changes are
applied only after the server confirms the edit and the notation is refreshed.

## Validation

```bash
npm test
npm run lint
npm run build
```
