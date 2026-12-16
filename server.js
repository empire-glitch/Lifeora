import http from 'node:http';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.HOST || '0.0.0.0';
const PORT = process.env.PORT !== undefined && process.env.PORT !== ''
  ? Number(process.env.PORT)
  : 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(ROOT, 'data', 'lifeora.json');
const DIST_DIR = path.join(ROOT, 'dist');
const PUBLIC_DIR = path.join(ROOT, 'public');
const STATIC_DIR = existsSync(path.join(DIST_DIR, 'index.html')) ? DIST_DIR : PUBLIC_DIR;
const MAX_BODY = 400 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

/* ------------------------------------------------------------------ */
/* State: defaults, validation and persistence                         */
/* ------------------------------------------------------------------ */

function dateKey(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clampStr = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const clampNum = (v, min, max, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const normId = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : crypto.randomUUID());
const normDate = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : dateKey());
const normISO = (v) => {
  if (typeof v === 'string') {
    const t = Date.parse(v);
    if (!Number.isNaN(t)) return new Date(t).toISOString();
  }
  return new Date().toISOString();
};

const PRIORITIES = new Set(['low', 'medium', 'high']);
const GOAL_CATEGORIES = new Set(['Personal', 'Health', 'Career', 'Learning', 'Creative']);
const MOODS = new Set(['calm', 'joyful', 'focused', 'grateful', 'tired', 'stressed']);
const HABIT_COLORS = new Set(['moss', 'gold', 'clay', 'lav', 'forest']);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeState(raw) {
  const src = isObj(raw) ? raw : {};
  const arr = (v) => (Array.isArray(v) ? v : []);

  const tasks = arr(src.tasks)
    .slice(0, 500)
    .map((t) => ({
      id: normId(t?.id),
      title: clampStr(t?.title, 160),
      done: Boolean(t?.done),
      priority: PRIORITIES.has(t?.priority) ? t.priority : 'medium',
      createdAt: normISO(t?.createdAt),
    }))
    .filter((t) => t.title);

  const events = arr(src.events)
    .slice(0, 200)
    .map((e) => ({
      id: normId(e?.id),
      title: clampStr(e?.title, 160),
      time: TIME_RE.test(e?.time || '') ? e.time : '',
      createdAt: normISO(e?.createdAt),
    }))
    .filter((e) => e.title);

  const goals = arr(src.goals)
    .slice(0, 200)
    .map((g) => ({
      id: normId(g?.id),
      title: clampStr(g?.title, 120),
      category: GOAL_CATEGORIES.has(g?.category) ? g.category : 'Personal',
      current: clampNum(g?.current, 0, 1e9, 0),
      target: clampNum(g?.target, 1, 1e9, 1) || 1,
      unit: clampStr(g?.unit, 24),
      createdAt: normISO(g?.createdAt),
    }))
    .filter((g) => g.title);

  const habits = arr(src.habits)
    .slice(0, 200)
    .map((h) => {
      const history = {};
      if (isObj(h?.history)) {
        let count = 0;
        for (const [k, v] of Object.entries(h.history)) {
          if (count >= 800) break;
          if (DATE_RE.test(k) && v) {
            history[k] = true;
            count += 1;
          }
        }
      }
      return {
        id: normId(h?.id),
        name: clampStr(h?.name, 80),
        emoji: clampStr(h?.emoji, 8) || '🌿',
        color: HABIT_COLORS.has(h?.color) ? h.color : 'moss',
        history,
        createdAt: normISO(h?.createdAt),
      };
    })
    .filter((h) => h.name);

  const journal = arr(src.journal)
    .slice(0, 1000)
    .map((j) => ({
      id: normId(j?.id),
      mood: MOODS.has(j?.mood) ? j.mood : 'calm',
      text: clampStr(j?.text, 4000),
      date: normDate(j?.date),
      createdAt: normISO(j?.createdAt),
    }))
    .filter((j) => j.text);

  return { tasks, events, goals, habits, journal };
}

function seedState() {
  const now = new Date().toISOString();
  const history = {
    [dateKey(-1)]: true,
    [dateKey(-2)]: true,
    [dateKey(-4)]: true,
  };
  return {
    tasks: [
      { id: crypto.randomUUID(), title: 'Plan the week ahead', done: false, priority: 'high', createdAt: now },
      { id: crypto.randomUUID(), title: 'Take a 20-minute walk', done: false, priority: 'medium', createdAt: now },
      { id: crypto.randomUUID(), title: 'Tidy the desk', done: true, priority: 'low', createdAt: now },
    ],
    events: [
      { id: crypto.randomUUID(), title: 'Morning coffee & review', time: '09:00', createdAt: now },
      { id: crypto.randomUUID(), title: 'Deep work block', time: '10:30', createdAt: now },
    ],
    goals: [
      { id: crypto.randomUUID(), title: 'Read 12 books this year', category: 'Learning', current: 4, target: 12, unit: 'books', createdAt: now },
      { id: crypto.randomUUID(), title: 'Move for 100 hours', category: 'Health', current: 26, target: 100, unit: 'hours', createdAt: now },
    ],
    habits: [
      { id: crypto.randomUUID(), name: 'Morning stretch', emoji: '🧘', color: 'moss', history, createdAt: now },
      { id: crypto.randomUUID(), name: 'Drink 2L of water', emoji: '💧', color: 'gold', history: {}, createdAt: now },
    ],
    journal: [
      {
        id: crypto.randomUUID(),
        mood: 'calm',
        text: 'Welcome to Lifeora. This is your quiet corner to plan the day, keep small promises to yourself, and notice what matters.',
        date: dateKey(),
        createdAt: now,
      },
    ],
  };
}

function loadState() {
  try {
    if (existsSync(DATA_FILE)) {
      const parsed = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
      if (isObj(parsed)) return normalizeState(parsed);
    }
  } catch (err) {
    console.warn('[lifeora] could not read data file, starting fresh:', err.message);
  }
  const seeded = seedState();
  writeStateSync(seeded);
  return seeded;
}

function writeStateSync(state) {
  try {
    mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = `${DATA_FILE}.tmp-${crypto.randomUUID()}`;
    writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    renameSync(tmp, DATA_FILE);
  } catch (err) {
    console.error('[lifeora] could not persist state:', err.message);
  }
}

let currentState = loadState();
let writeChain = Promise.resolve();

function persist(state) {
  writeChain = writeChain
    .then(async () => {
      const { mkdir, writeFile, rename } = await import('node:fs/promises');
      await mkdir(path.dirname(DATA_FILE), { recursive: true });
      const tmp = `${DATA_FILE}.tmp-${crypto.randomUUID()}`;
      await writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
      await rename(tmp, DATA_FILE);
    })
    .catch((err) => {
      console.error('[lifeora] save failed:', err.message);
    });
  return writeChain;
}

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                        */
/* ------------------------------------------------------------------ */

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        tooBig = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(tooBig ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveStatic(pathname, req, res) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(STATIC_DIR, `.${rel}`);
  if (!resolved.startsWith(STATIC_DIR + path.sep) && resolved !== STATIC_DIR) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let filePath = resolved;
  let stat = null;
  try {
    stat = statSync(filePath);
  } catch {
    stat = null;
  }
  if (stat?.isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    try {
      stat = statSync(filePath);
    } catch {
      stat = null;
    }
  }
  if (!stat && !path.extname(rel)) {
    // Single-page app fallback for extension-less routes.
    filePath = path.join(STATIC_DIR, 'index.html');
    try {
      stat = statSync(filePath);
    } catch {
      stat = null;
    }
  }
  if (!stat || !stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

/* ------------------------------------------------------------------ */
/* Server                                                              */
/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let pathname;
    try {
      pathname = decodeURI(url.pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request');
      return;
    }

    if (pathname === '/api/health' && req.method === 'GET') {
      sendJson(res, 200, { ok: true, app: 'lifeora' });
      return;
    }

    if (pathname === '/api/state') {
      if (req.method === 'GET') {
        sendJson(res, 200, { state: currentState, savedAt: new Date().toISOString() });
        return;
      }
      if (req.method === 'PUT') {
        const body = await readBody(req);
        if (body === null) {
          sendJson(res, 413, { error: 'Payload too large.' });
          return;
        }
        let parsed;
        try {
          parsed = JSON.parse(body);
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON.' });
          return;
        }
        const next = normalizeState(isObj(parsed) && 'state' in parsed ? parsed.state : parsed);
        currentState = next;
        await persist(next);
        sendJson(res, 200, { state: next, savedAt: new Date().toISOString() });
        return;
      }
      sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, PUT' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 404, { error: 'Not found.' });
      return;
    }

    serveStatic(pathname, req, res);
  } catch (err) {
    console.error('[lifeora] request error:', err);
    if (!res.headersSent) sendJson(res, 500, { error: 'Something went wrong.' });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  const addr = server.address();
  const shownHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`Lifeora listening on http://${shownHost}:${addr.port}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
