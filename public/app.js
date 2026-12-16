/* Lifeora client — vanilla JS single-page dashboard */

const state = { tasks: [], events: [], goals: [], habits: [], journal: [] };

let activeView = 'today';
let selectedMood = 'calm';
let selectedEmoji = '🌿';
let journalDraft = '';
let saveTimer = null;
let saving = false;
let pendingSave = false;
let retryDelay = 3000;
let toastTimer = null;

const MOODS = [
  { id: 'calm', emoji: '🌿', label: 'Calm', hint: 'Grounded and steady.' },
  { id: 'joyful', emoji: '☀️', label: 'Joyful', hint: 'Bright and light today.' },
  { id: 'focused', emoji: '🎯', label: 'Focused', hint: 'Clear on what matters.' },
  { id: 'grateful', emoji: '💛', label: 'Grateful', hint: 'Noticing the good.' },
  { id: 'tired', emoji: '🌙', label: 'Tired', hint: 'Running low — be gentle with yourself.' },
  { id: 'stressed', emoji: '🌧️', label: 'Stressed', hint: 'A lot on your mind. Take one thing at a time.' },
];

const HABIT_EMOJIS = ['🌿', '💧', '🏃', '📖', '🧘', '🎨', '🌅', '✍️', '🥗', '😴'];
const HABIT_COLORS = ['moss', 'gold', 'clay', 'lav', 'forest'];
const GOAL_CATEGORIES = ['Personal', 'Health', 'Career', 'Learning', 'Creative'];

const QUOTES = [
  'Small steps, taken daily, become the shape of a life.',
  'You do not need more time; you need a little more attention.',
  'Begin where you are. The rest is momentum.',
  'A calm day is often built the night before.',
  'What you repeat, you become.',
  'Progress is quiet. Keep showing up anyway.',
  'Rest is part of the work, not a reward for it.',
];

const ICONS = {
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"></path><path d="M10 11v6M14 11v6"></path><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"></path><path d="M9 7V4h6v3"></path></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>',
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"></path></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"></path></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"></path></svg>',
};

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function dateKey(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function fmtTime(time) {
  if (!time) return 'Anytime';
  const [h, m] = time.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m || 0, 0, 0);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function fmtNum(value) {
  const n = Number(value) || 0;
  return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

function quoteForToday() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now - start) / 86400000);
  return QUOTES[dayOfYear % QUOTES.length];
}

function lastSevenDays() {
  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push({
      key: dateKey(d),
      label: d.toLocaleDateString(undefined, { weekday: 'narrow' }),
      isToday: i === 0,
    });
  }
  return days;
}

function streakOf(habit) {
  let streak = 0;
  const d = new Date();
  if (!habit.history[dateKey(d)]) d.setDate(d.getDate() - 1);
  while (habit.history[dateKey(d)]) {
    streak += 1;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

function goalStep(goal) {
  return goal.target > 50 ? Math.max(1, Math.round(goal.target / 20)) : 1;
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

function setSync(status) {
  const badge = document.getElementById('sync-badge');
  const text = document.getElementById('sync-text');
  if (!badge || !text) return;
  badge.dataset.state = status;
  text.textContent =
    status === 'saved' ? 'All changes saved' : status === 'saving' ? 'Saving…' : 'Offline — stored on this device';
}

function queueSave() {
  try {
    localStorage.setItem('lifeora-state', JSON.stringify(state));
  } catch {
    /* storage may be unavailable; server persistence still applies */
  }
  setSync('saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(pushState, 450);
}

async function pushState() {
  if (saving) {
    pendingSave = true;
    return;
  }
  saving = true;
  pendingSave = false;
  try {
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    retryDelay = 3000;
    setSync('saved');
  } catch {
    setSync('offline');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(pushState, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30000);
  } finally {
    saving = false;
    if (pendingSave) {
      pendingSave = false;
      saveTimer = setTimeout(pushState, 400);
    }
  }
}

function commit() {
  renderActive();
  queueSave();
}

function toast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2400);
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function renderSidebar() {
  const today = dateKey();
  const counts = {
    today: state.tasks.filter((t) => !t.done).length,
    goals: state.goals.length,
    habits: state.habits.length
      ? `${state.habits.filter((h) => h.history[today]).length}/${state.habits.length}`
      : '0',
    reflect: state.journal.length,
  };
  document.querySelectorAll('.nav-item').forEach((btn) => {
    const view = btn.dataset.view;
    btn.setAttribute('aria-current', view === activeView ? 'page' : 'false');
    const badge = btn.querySelector('.nav-count');
    if (badge) badge.textContent = counts[view] ?? '0';
  });
  const quoteEl = document.getElementById('sidebar-quote');
  if (quoteEl) quoteEl.textContent = quoteForToday();
}

function taskTemplate(task) {
  return `<li class="task ${task.done ? 'is-done' : ''}">
    <button type="button" class="check" data-action="task-toggle" data-id="${esc(task.id)}" aria-pressed="${task.done}" aria-label="${task.done ? 'Mark as not done' : 'Mark as done'}: ${esc(task.title)}">${task.done ? ICONS.check : ''}</button>
    <span class="task-title">${esc(task.title)}</span>
    <span class="chip chip-${esc(task.priority)}">${esc(task.priority)}</span>
    <button type="button" class="icon-btn" data-action="task-delete" data-id="${esc(task.id)}" aria-label="Delete task: ${esc(task.title)}">${ICONS.trash}</button>
  </li>`;
}

function eventTemplate(ev) {
  return `<li class="slot">
    <span class="slot-time">${esc(fmtTime(ev.time))}</span>
    <span class="slot-title">${esc(ev.title)}</span>
    <button type="button" class="icon-btn" data-action="event-delete" data-id="${esc(ev.id)}" aria-label="Remove event: ${esc(ev.title)}">${ICONS.trash}</button>
  </li>`;
}

function renderToday() {
  const el = document.getElementById('view-today');
  if (!el) return;
  const now = new Date();
  const key = dateKey(now);
  const dateLabel = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const hour = now.getHours();
  const greeting = hour < 5 ? 'Still up?' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const doneTasks = state.tasks.filter((t) => t.done).length;
  const totalTasks = state.tasks.length;
  const remaining = totalTasks - doneTasks;
  const pct = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0;
  const habitsDone = state.habits.filter((h) => h.history[key]).length;
  const avgGoal = state.goals.length
    ? Math.round(state.goals.reduce((sum, g) => sum + Math.min(100, (g.current / g.target) * 100), 0) / state.goals.length)
    : 0;

  const parts = [];
  if (remaining > 0) parts.push(`${remaining} task${remaining === 1 ? '' : 's'} to finish`);
  const habitsLeft = state.habits.length - habitsDone;
  if (habitsLeft > 0 && state.habits.length) parts.push(`${habitsLeft} habit${habitsLeft === 1 ? '' : 's'} still open`);
  let lede;
  if (parts.length) lede = `Here's your day at a glance — ${parts.join(' and ')}.`;
  else if (totalTasks || state.habits.length) lede = 'Everything on your list is done. Enjoy the rest of your day.';
  else lede = 'A blank page for today. Add a task, set a goal, or start a habit to begin.';

  const rank = { high: 0, medium: 1, low: 2 };
  const tasks = [...state.tasks].sort(
    (a, b) => Number(a.done) - Number(b.done) || rank[a.priority] - rank[b.priority] || (a.createdAt < b.createdAt ? -1 : 1),
  );
  const events = [...state.events].sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));

  const radius = 52;
  const circ = 2 * Math.PI * radius;

  el.innerHTML = `
    <section class="hero">
      <div>
        <p class="eyebrow">${esc(dateLabel)}</p>
        <h1>${greeting}.</h1>
        <p class="lede">${esc(lede)}</p>
        <button type="button" class="hero-cta" data-action="focus-task">Add a task ${ICONS.arrow}</button>
      </div>
      <div class="hero-ring" role="img" aria-label="${pct}% of today's tasks complete">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle class="ring-track" cx="60" cy="60" r="52"></circle>
          <circle class="ring-fill" cx="60" cy="60" r="52" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${(circ * (1 - pct / 100)).toFixed(2)}"></circle>
        </svg>
        <div class="ring-label"><strong>${pct}%</strong><span>of today done</span></div>
      </div>
    </section>

    <div class="stats">
      <div class="stat">
        <p class="stat-head"><span class="stat-dot" style="background:#7fa88c"></span>Tasks done</p>
        <strong>${doneTasks}/${totalTasks}</strong>
        <small>${totalTasks ? "of today's list" : 'nothing added yet'}</small>
      </div>
      <div class="stat">
        <p class="stat-head"><span class="stat-dot" style="background:#e2b33c"></span>Habits kept</p>
        <strong>${habitsDone}/${state.habits.length}</strong>
        <small>${state.habits.length ? 'marked today' : 'no habits yet'}</small>
      </div>
      <div class="stat">
        <p class="stat-head"><span class="stat-dot" style="background:#dd6f4c"></span>Goal momentum</p>
        <strong>${avgGoal}%</strong>
        <small>${state.goals.length ? 'average across goals' : 'no goals yet'}</small>
      </div>
      <div class="stat">
        <p class="stat-head"><span class="stat-dot" style="background:#8582cf"></span>Reflections</p>
        <strong>${state.journal.length}</strong>
        <small>moments captured</small>
      </div>
    </div>

    <div class="today-grid">
      <section class="panel" aria-labelledby="focus-title">
        <div class="panel-head">
          <h2 id="focus-title">Today's focus</h2>
          <span class="count-pill">${remaining ? `${remaining} left` : `${totalTasks} total`}</span>
        </div>
        <form class="add-form" data-form="task" autocomplete="off">
          <input class="input" name="title" placeholder="Add a task for today…" maxlength="160" required aria-label="New task">
          <select class="input" name="priority" aria-label="Priority">
            <option value="low">Low</option>
            <option value="medium" selected>Medium</option>
            <option value="high">High</option>
          </select>
          <button class="btn" type="submit">Add</button>
        </form>
        ${
          tasks.length
            ? `<ul class="task-list">${tasks.map(taskTemplate).join('')}</ul>`
            : `<div class="empty"><span class="emoji" aria-hidden="true">☀️</span><p><strong>Nothing on your list yet.</strong><br>Add the first thing you'd like to get done today.</p></div>`
        }
      </section>

      <section class="panel" aria-labelledby="schedule-title">
        <div class="panel-head">
          <h2 id="schedule-title">Schedule</h2>
          <span class="count-pill">${events.length} item${events.length === 1 ? '' : 's'}</span>
        </div>
        <form class="add-form" data-form="event" autocomplete="off">
          <input class="input" type="time" name="time" aria-label="Event time">
          <input class="input" name="title" placeholder="Add an event…" maxlength="160" required aria-label="New event">
          <button class="btn" type="submit">Add</button>
        </form>
        ${
          events.length
            ? `<ul class="schedule">${events.map(eventTemplate).join('')}</ul>`
            : `<div class="empty"><span class="emoji" aria-hidden="true">🗓️</span><p><strong>Open calendar.</strong><br>Add meetings, errands, or blocks of focus.</p></div>`
        }
      </section>
    </div>
  `;
}

function goalTemplate(goal) {
  const pct = Math.max(0, Math.min(100, Math.round((goal.current / goal.target) * 100)));
  const step = goalStep(goal);
  return `<article class="goal-card" data-cat="${esc(goal.category)}">
    <div class="goal-top">
      <span class="cat-chip cat-${esc(goal.category.toLowerCase())}">${esc(goal.category)}</span>
      <button type="button" class="icon-btn" data-action="goal-delete" data-id="${esc(goal.id)}" aria-label="Delete goal: ${esc(goal.title)}">${ICONS.trash}</button>
    </div>
    <h3 class="goal-title">${esc(goal.title)}</h3>
    <div class="goal-nums">
      <strong>${fmtNum(goal.current)}</strong>
      <span>/ ${fmtNum(goal.target)}${goal.unit ? ` ${esc(goal.unit)}` : ''}</span>
      <span class="goal-pct">${pct}%</span>
    </div>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(goal.title)} progress"><span style="width:${pct}%"></span></div>
    <div class="goal-actions">
      <button type="button" class="btn-soft" data-action="goal-dec" data-id="${esc(goal.id)}" aria-label="Decrease progress by ${fmtNum(step)}">${ICONS.minus} ${fmtNum(step)}</button>
      <button type="button" class="btn-soft primary" data-action="goal-inc" data-id="${esc(goal.id)}" aria-label="Increase progress by ${fmtNum(step)}">${ICONS.plus} ${fmtNum(step)}</button>
    </div>
  </article>`;
}

function renderGoals() {
  const el = document.getElementById('view-goals');
  if (!el) return;
  el.innerHTML = `
    <div class="view-head">
      <p class="eyebrow">What matters</p>
      <h2>Goals</h2>
      <p class="sub">The bigger things you're slowly moving toward. Nudge one forward today.</p>
    </div>
    <form class="add-form goal-form" data-form="goal" autocomplete="off">
      <input class="input grow" name="title" placeholder="Goal name — e.g. Read 12 books this year" maxlength="120" required aria-label="Goal name">
      <input class="input input-sm" name="unit" placeholder="Unit (books, hours…)" maxlength="24" aria-label="Unit">
      <input class="input input-num" name="target" type="number" min="1" step="any" placeholder="Target" required aria-label="Target amount">
      <select class="input" name="category" aria-label="Category">
        ${GOAL_CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join('')}
      </select>
      <button class="btn" type="submit">Add goal</button>
    </form>
    ${
      state.goals.length
        ? `<div class="card-grid">${state.goals.map(goalTemplate).join('')}</div>`
        : `<div class="empty"><span class="emoji" aria-hidden="true">🧭</span><p><strong>No goals yet.</strong><br>Add something you'd like to move toward — small and specific works best.</p></div>`
    }
  `;
}

function habitTemplate(habit, days) {
  const key = dateKey();
  const isDone = Boolean(habit.history[key]);
  const streak = streakOf(habit);
  const streakText =
    streak >= 2 ? `${streak}-day streak — keep it going` : streak === 1 ? '1-day streak — nice start' : 'No streak yet — mark today';
  const dots = days
    .map((d) => {
      const done = Boolean(habit.history[d.key]);
      const inner = `<span class="day-name">${esc(d.label)}</span><span class="dot">${done ? ICONS.check : ''}</span>`;
      if (d.isToday) {
        return `<button type="button" class="day is-today ${done ? 'is-done' : ''}" data-action="habit-toggle" data-id="${esc(habit.id)}" aria-pressed="${done}" aria-label="${done ? 'Unmark' : 'Mark'} ${esc(habit.name)} for today">${inner}</button>`;
      }
      return `<div class="day ${done ? 'is-done' : ''}" aria-label="${esc(d.key)} ${done ? 'done' : 'not done'}">${inner}</div>`;
    })
    .join('');
  return `<article class="habit-card" data-color="${esc(habit.color)}">
    <div class="habit-head">
      <div class="habit-emoji" aria-hidden="true">${esc(habit.emoji)}</div>
      <div class="habit-info">
        <h3>${esc(habit.name)}</h3>
        <p>${esc(streakText)}</p>
      </div>
      <button type="button" class="icon-btn" data-action="habit-delete" data-id="${esc(habit.id)}" aria-label="Delete habit: ${esc(habit.name)}">${ICONS.trash}</button>
    </div>
    <div class="week">${dots}</div>
    <button type="button" class="habit-cta ${isDone ? 'is-done' : ''}" data-action="habit-toggle" data-id="${esc(habit.id)}" aria-pressed="${isDone}">${isDone ? `${ICONS.check} Kept today` : 'Mark today'}</button>
  </article>`;
}

function renderHabits() {
  const el = document.getElementById('view-habits');
  if (!el) return;
  const days = lastSevenDays();
  const key = dateKey();
  const doneCount = state.habits.filter((h) => h.history[key]).length;
  el.innerHTML = `
    <div class="view-head">
      <p class="eyebrow">Small and steady</p>
      <h2>Habits</h2>
      <p class="sub">${
        state.habits.length
          ? `${doneCount} of ${state.habits.length} kept today. Tap today's dot or the button to mark a habit.`
          : 'Tiny routines, repeated. Add one or two to start.'
      }</p>
    </div>
    <form class="add-form habit-form" data-form="habit" autocomplete="off">
      <select class="input" name="emoji" aria-label="Habit icon">
        ${HABIT_EMOJIS.map((e) => `<option value="${e}" ${e === selectedEmoji ? 'selected' : ''}>${e}</option>`).join('')}
      </select>
      <input class="input grow" name="name" placeholder="Add a habit — e.g. Stretch for 5 minutes" maxlength="80" required aria-label="Habit name">
      <button class="btn" type="submit">Add habit</button>
    </form>
    ${
      state.habits.length
        ? `<div class="card-grid">${state.habits.map((h) => habitTemplate(h, days)).join('')}</div>`
        : `<div class="empty"><span class="emoji" aria-hidden="true">🌱</span><p><strong>No habits yet.</strong><br>Pick one small thing you can repeat most days.</p></div>`
    }
  `;
}

function entryTemplate(entry) {
  const mood = MOODS.find((m) => m.id === entry.mood) || MOODS[0];
  const created = new Date(entry.createdAt);
  const when = Number.isNaN(created.getTime())
    ? entry.date
    : `${created.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${created.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  return `<article class="entry">
    <div class="entry-mood" aria-hidden="true">${mood.emoji}</div>
    <div>
      <p class="entry-meta"><strong>${esc(mood.label)}</strong> · ${esc(when)}</p>
      <p class="entry-text">${esc(entry.text)}</p>
    </div>
    <button type="button" class="icon-btn" data-action="journal-delete" data-id="${esc(entry.id)}" aria-label="Delete reflection">${ICONS.trash}</button>
  </article>`;
}

function renderReflect() {
  const el = document.getElementById('view-reflect');
  if (!el) return;
  const activeMood = MOODS.find((m) => m.id === selectedMood) || MOODS[0];
  const entries = [...state.journal].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  el.innerHTML = `
    <div class="view-head">
      <p class="eyebrow">Look back</p>
      <h2>Reflect</h2>
      <p class="sub">A few honest lines a day. Notice how you feel, what went well, and what you'd like to carry forward.</p>
    </div>
    <form class="composer" data-form="journal" autocomplete="off">
      <p class="field-label">How are you feeling?</p>
      <div class="moods" role="group" aria-label="Mood">
        ${MOODS.map(
          (m) =>
            `<button type="button" class="mood ${m.id === selectedMood ? 'is-active' : ''}" data-action="mood" data-mood="${m.id}" aria-pressed="${m.id === selectedMood}"><span>${m.emoji}</span><span>${esc(m.label)}</span></button>`,
        ).join('')}
      </div>
      <textarea class="input textarea" name="text" maxlength="4000" placeholder="What's on your mind today? What are you grateful for?" aria-label="Reflection">${esc(journalDraft)}</textarea>
      <div class="composer-foot">
        <span class="hint" id="mood-hint">${esc(activeMood.hint)}</span>
        <button class="btn" type="submit">Save reflection</button>
      </div>
    </form>
    <div class="entries">
      ${
        entries.length
          ? entries.map(entryTemplate).join('')
          : `<div class="empty"><span class="emoji" aria-hidden="true">🌙</span><p><strong>No reflections yet.</strong><br>Today is a good day to start — one sentence is enough.</p></div>`
      }
    </div>
  `;
}

function renderActive() {
  renderSidebar();
  if (activeView === 'today') renderToday();
  else if (activeView === 'goals') renderGoals();
  else if (activeView === 'habits') renderHabits();
  else renderReflect();
}

function renderAll() {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${activeView}`));
  renderSidebar();
  renderToday();
  renderGoals();
  renderHabits();
  renderReflect();
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

document.addEventListener('click', (event) => {
  const nav = event.target.closest('[data-view]');
  if (nav) {
    event.preventDefault();
    const view = nav.dataset.view;
    if (view && view !== activeView) {
      activeView = view;
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    return;
  }

  const moodEl = event.target.closest('[data-action="mood"]');
  if (moodEl) {
    selectedMood = moodEl.dataset.mood;
    document.querySelectorAll('.mood').forEach((m) => {
      const active = m.dataset.mood === selectedMood;
      m.classList.toggle('is-active', active);
      m.setAttribute('aria-pressed', String(active));
    });
    const hint = document.getElementById('mood-hint');
    const data = MOODS.find((m) => m.id === selectedMood);
    if (hint && data) hint.textContent = data.hint;
    return;
  }

  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  const id = actionEl.dataset.id;

  switch (action) {
    case 'focus-task': {
      activeView = 'today';
      renderAll();
      requestAnimationFrame(() => {
        const input = document.querySelector('form[data-form="task"] input[name="title"]');
        if (input) {
          input.scrollIntoView({ block: 'center', behavior: 'smooth' });
          input.focus({ preventScroll: true });
        }
      });
      break;
    }
    case 'task-toggle': {
      const task = state.tasks.find((t) => t.id === id);
      if (!task) break;
      task.done = !task.done;
      commit();
      if (task.done) toast('Nice — one less thing.');
      break;
    }
    case 'task-delete': {
      state.tasks = state.tasks.filter((t) => t.id !== id);
      commit();
      toast('Task removed.');
      break;
    }
    case 'event-delete': {
      state.events = state.events.filter((e) => e.id !== id);
      commit();
      toast('Event removed.');
      break;
    }
    case 'goal-inc':
    case 'goal-dec': {
      const goal = state.goals.find((g) => g.id === id);
      if (!goal) break;
      const step = goalStep(goal);
      goal.current = Math.max(0, Math.min(goal.target, goal.current + (action === 'goal-inc' ? step : -step)));
      commit();
      break;
    }
    case 'goal-delete': {
      state.goals = state.goals.filter((g) => g.id !== id);
      commit();
      toast('Goal removed.');
      break;
    }
    case 'habit-toggle': {
      const habit = state.habits.find((h) => h.id === id);
      if (!habit) break;
      const key = dateKey();
      if (habit.history[key]) delete habit.history[key];
      else {
        habit.history[key] = true;
        toast(`${habit.emoji} ${habit.name} kept today.`);
      }
      commit();
      break;
    }
    case 'habit-delete': {
      state.habits = state.habits.filter((h) => h.id !== id);
      commit();
      toast('Habit removed.');
      break;
    }
    case 'journal-delete': {
      state.journal = state.journal.filter((j) => j.id !== id);
      commit();
      toast('Reflection removed.');
      break;
    }
    default:
      break;
  }
});

document.addEventListener('submit', (event) => {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  const data = new FormData(form);
  const kind = form.dataset.form;

  if (kind === 'task') {
    const title = String(data.get('title') || '').trim();
    if (!title) {
      toast('Give your task a name first.');
      return;
    }
    const priority = ['low', 'medium', 'high'].includes(data.get('priority')) ? data.get('priority') : 'medium';
    state.tasks.push({
      id: uid(),
      title: title.slice(0, 160),
      done: false,
      priority,
      createdAt: new Date().toISOString(),
    });
    commit();
    requestAnimationFrame(() => {
      const input = document.querySelector('form[data-form="task"] input[name="title"]');
      if (input) input.focus();
    });
    return;
  }

  if (kind === 'event') {
    const title = String(data.get('title') || '').trim();
    if (!title) {
      toast('Add a title for this event.');
      return;
    }
    const rawTime = String(data.get('time') || '');
    const time = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : '';
    state.events.push({
      id: uid(),
      title: title.slice(0, 160),
      time,
      createdAt: new Date().toISOString(),
    });
    commit();
    return;
  }

  if (kind === 'goal') {
    const title = String(data.get('title') || '').trim();
    const target = Number(data.get('target'));
    if (!title || !Number.isFinite(target) || target <= 0) {
      toast('Add a goal name and a positive target.');
      return;
    }
    const unit = String(data.get('unit') || '').trim().slice(0, 24);
    const category = GOAL_CATEGORIES.includes(data.get('category')) ? data.get('category') : 'Personal';
    state.goals.push({
      id: uid(),
      title: title.slice(0, 120),
      category,
      current: 0,
      target: Math.min(1e9, target),
      unit,
      createdAt: new Date().toISOString(),
    });
    commit();
    toast('Goal added — small steps count.');
    return;
  }

  if (kind === 'habit') {
    const name = String(data.get('name') || '').trim();
    if (!name) {
      toast('Name your habit first.');
      return;
    }
    const emoji = HABIT_EMOJIS.includes(String(data.get('emoji'))) ? String(data.get('emoji')) : '🌿';
    const color = HABIT_COLORS[state.habits.length % HABIT_COLORS.length];
    state.habits.push({
      id: uid(),
      name: name.slice(0, 80),
      emoji,
      color,
      history: {},
      createdAt: new Date().toISOString(),
    });
    commit();
    return;
  }

  if (kind === 'journal') {
    const text = String(data.get('text') || '').trim();
    if (!text) {
      toast('Write a line or two before saving.');
      return;
    }
    state.journal.push({
      id: uid(),
      mood: selectedMood,
      text: text.slice(0, 4000),
      date: dateKey(),
      createdAt: new Date().toISOString(),
    });
    journalDraft = '';
    commit();
    toast('Reflection saved.');
  }
});

document.addEventListener('input', (event) => {
  if (event.target.matches('textarea[name="text"]')) journalDraft = event.target.value;
  if (event.target.matches('form[data-form="habit"] select[name="emoji"]')) selectedEmoji = event.target.value;
});

window.addEventListener('offline', () => setSync('offline'));
window.addEventListener('online', () => {
  clearTimeout(saveTimer);
  pushState();
});

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

async function init() {
  try {
    const res = await fetch('/api/state');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.state) {
      for (const key of ['tasks', 'events', 'goals', 'habits', 'journal']) {
        if (Array.isArray(data.state[key])) state[key] = data.state[key];
      }
    }
    setSync('saved');
  } catch {
    try {
      const cached = JSON.parse(localStorage.getItem('lifeora-state') || 'null');
      if (cached) {
        for (const key of ['tasks', 'events', 'goals', 'habits', 'journal']) {
          if (Array.isArray(cached[key])) state[key] = cached[key];
        }
      }
    } catch {
      /* ignore corrupt cache */
    }
    setSync('offline');
  }
  renderAll();
}

init();
