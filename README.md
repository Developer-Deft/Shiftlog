# Shiftlog

Shiftlog is a local incident handoff board for on-call engineers. When a shift ends, the next engineer can see which service is affected, who owns the incident and what was tried most recently.

![Incident board with fictional service incidents](board.png)

## Run locally

Use Node.js 24 with npm and an internet connection for initial setup.

```sh
npm ci
npm run build
npm start
```

Open http://127.0.0.1:3000. The first launch downloads a real MongoDB server through mongodb-memory-server-core. Allow several GB of free space for the archive, binary and data. The app uses WiredTiger in .data and keeps records between starts. Stop with Ctrl+C. Set MONGOMS_DOWNLOAD_DIR to change the binary cache location, or set MONGODB_URI in the server environment to use an existing MongoDB instance. The database name is shiftlog. Never commit credentials. PORT defaults to 3000.

## Try a handoff

1. Click **New incident**. Enter “Checkout timeout”, service “Payments”, owner “Asha”, severity P1 and a note describing the current symptoms.
2. Open the row, select **Monitoring**, and record the rollback and what to watch. Save and refresh.
3. Filter to Monitoring and search for Payments. Reopen the incident to see both notes. Mark it **Resolved** with the recovery evidence. A recurrence can be logged by returning to Investigating.

## End-of-shift summary

Select **Preview handoff** to fetch all unresolved incidents, even when the board is filtered. The summary lists P1 before P2 and P3 and includes the latest note, service, owner, status and local update time. Review it before choosing **Copy summary**. Nothing is sent automatically. Reopen the preview to pick up changes made since it was generated.

## How it works

React in main.jsx owns the board, search and editor. Vite builds static assets into dist. Node in server.js connects to MongoDB before starting Express. The same Express server serves both the UI and JSON API, so no separate frontend port is required.

| Method and URL | Result |
| --- | --- |
| GET /api/incidents | 200 with incidents ordered by latest update |
| POST /api/incidents | 201 with the new investigating incident |
| PATCH /api/incidents/:id | 200 with updated status, revision and history |

POST accepts title (100 characters), service and owner (40 each), severity (P1 critical, P2 major, P3 minor) and note (500). PATCH accepts status, note and the current integer revision. Both validate required text on the server. Bad input returns 400, missing records 404, stale edits 409, oversized bodies 413 and unexpected storage failures 500.

The history lives inside its incident document. A single MongoDB operation checks the revision, changes status, increments the revision and appends a dated note. If two tabs submit revision zero, only one wins. Copy the unsaved note, close the dialog, refresh and review the new history before retrying.

## Tests

Run `npm test` for API and database checks with a temporary MongoDB instance. The tests never use MONGODB_URI. For the optional browser test, build first and set BROWSER_PATH to a Chromium or Edge executable. For example, in PowerShell:

```powershell
$env:BROWSER_PATH = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
npm test
```

The browser test regenerates board.png from fictional data. It covers creation, updates, reload, filtering, search and mobile width. API checks include malformed fields, missing records, concurrent edits and stored history.

## Scope and limitations

Designed for local evaluation with sample data. There is no login, access control, live synchronization or pagination. Use Refresh to see changes from another tab. Owner and severity are fixed at creation. History grows with each update. Keep the server private and avoid real operational data.

## Future Improvements

- Require users to sign in before accessing the incident board or API.
- Define separate permissions for engineers and team leads.
- Record who made each status change or added a handoff note.
- Show incident updates in real time so teammates can see changes without refreshing the board.

## AI development experience

Codex assisted with implementation, dependency review, and automated testing.

### Code0 activity 1 — Tracing incident creation

I asked Code0 to trace the form submission from `main.jsx` through Express in `app.js` to MongoDB. Its explanation helped me distinguish the request that saves an incident from the request that reloads the board.

I created a sample incident and checked the browser’s Network panel. `POST /api/incidents` returned `201 Created`. I also saw `GET /api/incidents` return `200 OK` and the board show one incident under Investigating. These observations matched the expected API behavior.

Code0 also suggested adding tests because it had missed the existing suite. The project already has valid and invalid creation cases in `test.js`, so this review required no code changes.

### Code0 activity 2 — Checking the shift handoff

I asked Code0 how the handoff chooses incidents and which note it displays. It correctly explained the priority order and latest-note selection, but flagged the way the preview ignores board filters as a bug. I kept that behavior because a filtered view could hide an urgent issue from the incoming engineer.

I moved a P2 email delay to Monitoring and added a new note. The preview listed the P1 login issue first, followed by the P2 with its latest note. After I resolved the P2, I copied the summary again. The open count dropped from two to one, and only the P1 remained.

### Code0 activity 3 — Reproducing a conflicting edit

Code0 explained how the PATCH route checks both the incident ID and its revision before saving. I opened the same incident in two tabs, saved a Monitoring update in one, then tried to save an Investigating note from the older view. The second tab showed the HTTP 409 conflict message.

Code0 predicted that the editor would close and discard my draft. In the browser, the dialog stayed open with my note intact, and I could retry. The saved incident remained in Monitoring. Its history contained two identical Monitoring notes at different times and no copy of the rejected note. The revision check prevents stale writes, but it does not deduplicate notes submitted against current revisions.

### Code0 activity 4 — Testing a whitespace-only update

Code0 proposed a regression test for a handoff note containing only spaces. Its draft tried to read the result through a GET route for a single incident, but Shiftlog only exposes a list endpoint for reads. The revised test uses the existing incident in the isolated test database and compares the full MongoDB document before and after the request.

The test attempted to move an incident from Investigating to Monitoring with a note containing spaces, a tab and a newline. The API returned HTTP 400. The stored document stayed identical, including status, revision, timestamp and history. No change to the validation code was needed.
