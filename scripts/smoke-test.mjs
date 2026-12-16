import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = mkdtempSync(path.join(tmpdir(), 'lifeora-test-'));
const PORT = 3900 + Math.floor(Math.random() * 500);
const baseUrl = `http://127.0.0.1:${PORT}`;

const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_FILE: path.join(dataDir, 'state.json') },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let output = '';
child.stdout.on('data', (d) => { output += d; });
child.stderr.on('data', (d) => { output += d; });

async function waitForServer() {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Server did not start in time. Output:\n${output}`);
}

try {
  await waitForServer();

  // 1. Health endpoint
  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.app, 'lifeora');

  // 2. Initial state is seeded and readable
  const initial = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.ok(Array.isArray(initial.state.tasks) && initial.state.tasks.length > 0, 'seeded tasks present');
  assert.ok(Array.isArray(initial.state.goals), 'goals array present');

  // 3. Save a new state and confirm it round-trips
  const nextState = {
    tasks: [{ id: 't1', title: 'Walk the dog', done: false, priority: 'high', createdAt: new Date().toISOString() }],
    events: [{ id: 'e1', title: 'Team sync', time: '09:30', createdAt: new Date().toISOString() }],
    goals: [{ id: 'g1', title: 'Read 12 books', category: 'Learning', current: 3, target: 12, unit: 'books', createdAt: new Date().toISOString() }],
    habits: [{ id: 'h1', name: 'Stretch', emoji: '🧘', color: 'moss', history: { '2026-01-01': true }, createdAt: new Date().toISOString() }],
    journal: [{ id: 'j1', mood: 'calm', text: 'A quiet morning.', date: '2026-01-01', createdAt: new Date().toISOString() }],
  };
  const put = await fetch(`${baseUrl}/api/state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ state: nextState }),
  });
  assert.equal(put.status, 200);
  const saved = await put.json();
  assert.equal(saved.state.tasks[0].title, 'Walk the dog');

  const reread = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.equal(reread.state.goals[0].current, 3);
  assert.equal(reread.state.journal[0].mood, 'calm');
  assert.equal(reread.state.habits[0].history['2026-01-01'], true);

  // 4. Invalid payloads are rejected cleanly
  const bad = await fetch(`${baseUrl}/api/state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: '{not json',
  });
  assert.equal(bad.status, 400);

  // 5. The page shell and static assets are served
  const pageRes = await fetch(`${baseUrl}/`);
  assert.equal(pageRes.status, 200);
  const html = await pageRes.text();
  assert.ok(html.includes('Lifeora'), 'page contains brand text');
  assert.ok(html.includes('view-today') && html.includes('view-goals'), 'page has dashboard views');

  for (const asset of ['/styles.css', '/app.js', '/favicon.svg']) {
    const res = await fetch(`${baseUrl}${asset}`);
    assert.equal(res.status, 200, `${asset} should be served`);
  }

  // 6. Path traversal is blocked
  const traversal = await fetch(`${baseUrl}/..%2f..%2fpackage.json`);
  assert.ok([403, 404].includes(traversal.status), `traversal should be blocked, got ${traversal.status}`);

  console.log('Lifeora smoke test passed: API persistence, validation, static shell and asset serving.');
} finally {
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 250));
  if (!child.killed) child.kill('SIGKILL');
  rmSync(dataDir, { recursive: true, force: true });
}
