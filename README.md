# Lifeora

A calm personal dashboard to manage your tasks, goals, habits, schedule, and everyday reflection in one place.

## Features

- **Today** — greeting hero with a daily progress ring, key stats, a prioritised task list, and a simple day schedule.
- **Goals** — track goals with progress bars, categories and quick increment/decrement controls.
- **Habits** — daily habit cards with a seven-day week strip, one-tap check-ins, and streaks.
- **Reflect** — a mood-aware journal for quick daily reflections.
- Everything is saved through the `/api/state` API (persisted server-side to `data/lifeora.json`) and mirrored to `localStorage` as an offline fallback.

## Stack

Zero-dependency Node.js (ESM) server + vanilla JS single-page client.

- `server.js` — HTTP server on `0.0.0.0:$PORT`, serves `dist/`, exposes `GET /api/health`, `GET /api/state`, `PUT /api/state` with input normalisation and atomic file writes.
- `public/` — client source (`index.html`, `styles.css`, `app.js`, `favicon.svg`).
- `scripts/build.mjs` — copies `public/` into `dist/` and writes `build-info.json`.

## Run locally

```bash
npm run build
npm start       # http://localhost:3000
npm test        # smoke test (API, persistence, static assets)
```

`npm start` runs the build automatically via `prestart`. Set `PORT` to change the listen port and `DATA_FILE` to relocate the persisted JSON.

## API

| Method | Path          | Description                                   |
| ------ | ------------- | --------------------------------------------- |
| GET    | `/api/health` | `{ "ok": true, "app": "lifeora" }`            |
| GET    | `/api/state`  | Returns `{ state, savedAt }`                  |
| PUT    | `/api/state`  | Accepts `{ state }` (or a bare state object), normalises and persists it |
