// ---------- date helpers (local time) ----------
const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => fmt(new Date());
const tomorrowStr = () => { const d = new Date(); d.setDate(d.getDate() + 1); return fmt(d); };
const yesterdayStr = () => { const d = new Date(); d.setDate(d.getDate() - 1); return fmt(d); };
const pretty = (s) => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = (s) => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short' });

// ---------- api ----------
const api = async (path, opts = {}) => {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body && JSON.stringify(opts.body) });
  if (res.status === 204) return null;
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
};

// ---------- state ----------
// Default to "tomorrow" in the evening (after 6pm), otherwise "today"
let view = new Date().getHours() >= 18 ? 'tomorrow' : 'today';
const $ = (id) => document.getElementById(id);
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function currentDate() {
  return view === 'tomorrow' ? tomorrowStr() : todayStr();
}

// ---------- render: task list ----------
async function renderList() {
  const date = currentDate();
  $('list-title').textContent = view === 'tomorrow' ? "Tomorrow's plan" : "Today's tasks";
  $('list-date').textContent = pretty(date);
  $('title').placeholder = view === 'tomorrow' ? 'What do you want to get done tomorrow?' : 'Add something for today…';

  const tasks = await api(`/api/tasks?date=${date}`);
  const done = tasks.filter((t) => t.done).length;
  $('progress').textContent = tasks.length ? `${done}/${tasks.length} done` : 'No tasks yet';

  $('tasks').innerHTML = tasks.map((t) => `
    <li class="task ${t.priority} ${t.done ? 'done' : ''}" data-id="${t.id}">
      <input type="checkbox" ${t.done ? 'checked' : ''} aria-label="Mark done" />
      <span class="t-title">${esc(t.title)}</span>
      <span class="t-badge">${t.priority}</span>
      <button class="t-del" title="Delete" aria-label="Delete">✕</button>
    </li>`).join('');

  $('empty').classList.toggle('hidden', tasks.length > 0);
  $('empty').textContent = view === 'tomorrow'
    ? 'Nothing planned yet. Add a few things before you sleep 🌙'
    : 'Nothing on today. Plan tomorrow tonight!';

  // Offer to carry unfinished tasks forward
  await renderCarry();
}

async function renderCarry() {
  // In "tomorrow" view: offer to move today's unfinished tasks to tomorrow.
  // In "today" view: offer to move yesterday's unfinished tasks to today.
  const from = view === 'tomorrow' ? todayStr() : yesterdayStr();
  const to = currentDate();
  const pending = (await api(`/api/tasks?date=${from}`)).filter((t) => !t.done);
  const box = $('carry');
  if (!pending.length) return box.classList.add('hidden');
  box.classList.remove('hidden');
  $('carry-text').textContent = `${pending.length} unfinished from ${view === 'tomorrow' ? 'today' : 'yesterday'}`;
  $('carry-btn').textContent = view === 'tomorrow' ? 'Move to tomorrow →' : 'Move to today →';
  $('carry-btn').onclick = async () => {
    await api('/api/tasks/carry-over', { method: 'POST', body: { from, to } });
    renderList();
  };
}

// ---------- render: overview ----------
async function renderOverview() {
  const s = await api(`/api/stats?today=${todayStr()}`);
  $('s-today').textContent = `${s.today.done}/${s.today.planned}`;
  $('s-week').textContent = s.week.done;
  $('s-rate').textContent = `${s.completionRate}%`;
  $('s-streak').textContent = s.streak;
  $('s-total').textContent = s.totalDone;

  const max = Math.max(1, ...s.last7.map((d) => d.planned));
  $('chart').innerHTML = s.last7.map((d) => `
    <div class="bar-wrap" title="${d.done} of ${d.planned} done">
      <div class="bar-val">${d.planned ? `${d.done}/${d.planned}` : ''}</div>
      <div class="bar-stack">
        <div class="bar-planned" style="height:${(d.planned / max) * 100}%"></div>
        <div class="bar-done" style="height:${(d.done / max) * 100}%"></div>
      </div>
      <div class="bar-lbl">${d.date === todayStr() ? 'Today' : shortDay(d.date)}</div>
    </div>`).join('');

  $('achieved').innerHTML = s.recentDone.length
    ? s.recentDone.map((t) => `<li><span>✅ ${esc(t.title)}</span><span>${pretty(t.date)}</span></li>`).join('')
    : '<li><span class="muted">Complete a task and it will show up here.</span></li>';
}

// ---------- events ----------
function render() {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  const isOverview = view === 'overview';
  $('list-view').classList.toggle('hidden', isOverview);
  $('overview-view').classList.toggle('hidden', !isOverview);
  (isOverview ? renderOverview() : renderList()).catch((e) => alert(e.message));
}

document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => { view = b.dataset.view; render(); }));

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = $('title').value.trim();
  if (!title) return;
  await api('/api/tasks', { method: 'POST', body: { title, date: currentDate(), priority: $('priority').value } });
  $('title').value = '';
  $('title').focus();
  renderList();
});

$('tasks').addEventListener('click', async (e) => {
  const li = e.target.closest('.task');
  if (!li) return;
  const id = li.dataset.id;
  if (e.target.matches('input[type="checkbox"]')) {
    await api(`/api/tasks/${id}`, { method: 'PATCH', body: { done: e.target.checked } });
    renderList();
  } else if (e.target.matches('.t-del')) {
    await api(`/api/tasks/${id}`, { method: 'DELETE' });
    renderList();
  }
});

render();
