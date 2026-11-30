// UI shared by the Node build (public/) and the hosted single-file build.
// Expects window.store with: start(onChange) -> status text, add, patch, remove, carry.
{
const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return fmt(d); };
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return fmt(d); };
const todayStr = () => shift(0), tomorrowStr = () => shift(1), yesterdayStr = () => shift(-1);
const pretty = (s) => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const dayName = (s) => (s === todayStr() ? 'Today' : s === yesterdayStr() ? 'Yesterday' : new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long' }));
const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ORDER = { high: 0, medium: 1, low: 2 };
const LABEL = { high: 'High', medium: 'Medium', low: 'Low' };
const TICK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

let tasks = [];
let view = new Date().getHours() >= 18 ? 'tomorrow' : 'today';
let priority = 'medium';

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3000);
}
const run = (p) => p.catch((e) => toast('Could not save: ' + ((e && e.message) || e)));
const currentDate = () => (view === 'tomorrow' ? tomorrowStr() : todayStr());

function stats(today) {
  const by = {};
  for (const t of tasks) { by[t.date] ??= { date: t.date, planned: 0, done: 0 }; by[t.date].planned++; if (t.done) by[t.date].done++; }
  const last7 = []; for (let i = 6; i >= 0; i--) { const d = addDays(today, -i); last7.push(by[d] || { date: d, planned: 0, done: 0 }); }
  let streak = 0, c = by[today]?.done ? today : addDays(today, -1);
  while (by[c]?.done) { streak++; c = addDays(c, -1); }
  const past = tasks.filter((t) => t.date <= today);
  return {
    today: by[today] || { planned: 0, done: 0 },
    week: last7.reduce((a, d) => a + d.done, 0),
    rate: past.length ? Math.round((past.filter((t) => t.done).length / past.length) * 100) : 0,
    streak, last7,
    total: tasks.filter((t) => t.done).length,
    recent: tasks.filter((t) => t.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || '')).slice(0, 15),
  };
}

function renderList() {
  const date = currentDate(), tom = view === 'tomorrow';
  $('list-title').textContent = tom ? "Tomorrow's plan" : "Today's tasks";
  $('list-date').textContent = pretty(date);
  $('title').placeholder = tom ? 'What do you want to get done tomorrow?' : 'Add something for today…';
  $('save-btn').textContent = tom ? 'Add to tomorrow' : 'Add to today';

  const list = tasks.filter((t) => t.date === date)
    .sort((a, b) => a.done - b.done || ORDER[a.priority] - ORDER[b.priority] || a.createdAt.localeCompare(b.createdAt));
  const done = list.filter((t) => t.done).length;
  const pct = list.length ? Math.round((done / list.length) * 100) : 0;

  if (tom) {
    $('hero-num').textContent = list.length;
    $('hero-cap').textContent = list.length ? (list.length === 1 ? 'task planned' : 'tasks planned') : 'Nothing planned yet';
  } else {
    $('hero-num').innerHTML = `${done}<small> / ${list.length}</small>`;
    $('hero-cap').textContent = !list.length ? 'Nothing on today' : done === list.length ? 'All done — nice work' : `${list.length - done} left today`;
  }
  $('progress-card').classList.toggle('hidden', tom || !list.length);
  $('progress-text').textContent = `${done} of ${list.length} done`;
  $('progress-pct').textContent = `${pct}%`;
  $('progress-bar').style.width = pct + '%';

  $('tasks').innerHTML = list.map((t) => `
    <div class="entry ${t.done ? 'done' : ''}" data-id="${esc(t.id)}">
      <button class="check" type="button" aria-label="${t.done ? 'Mark not done' : 'Mark done'}">${t.done ? TICK : ''}</button>
      <div class="body">
        <span class="t">${esc(t.title)}</span>
        <span class="s"><i class="dot ${esc(t.priority)}"></i>${LABEL[t.priority] || ''}${t.done && t.doneAt ? ' · done ' + esc(timeOf(t.doneAt)) : ''}</span>
      </div>
      <button class="del" type="button" aria-label="Delete task">×</button>
    </div>`).join('');
  $('empty').classList.toggle('hidden', list.length > 0);
  $('empty').textContent = tom ? 'Add a few things before you sleep.' : 'Plan tomorrow tonight and it shows up here.';

  const from = tom ? todayStr() : yesterdayStr();
  const pending = tasks.filter((t) => t.date === from && !t.done);
  $('carry').classList.toggle('hidden', !pending.length);
  $('carry-text').textContent = `${pending.length} unfinished from ${tom ? 'today' : 'yesterday'}`;
  $('carry-btn').textContent = tom ? 'Move to tomorrow' : 'Move to today';
  $('carry-btn').onclick = () => run(store.carry(from, date));
}

function renderOverview() {
  const s = stats(todayStr());
  $('ov-date').textContent = pretty(todayStr());
  $('s-today').textContent = `${s.today.done} / ${s.today.planned}`;
  $('s-week').textContent = s.week;
  $('s-rate').textContent = s.rate + '%';
  $('s-streak').textContent = s.streak + (s.streak === 1 ? ' day' : ' days');
  $('s-total').textContent = s.total;
  $('chart').innerHTML = s.last7.slice().reverse().map((d) => {
    const pct = d.planned ? Math.round((d.done / d.planned) * 100) : 0;
    return `<div class="day">
      <div class="row"><span>${esc(dayName(d.date))}</span><span>${d.planned ? `${d.done} / ${d.planned}` : '—'}</span></div>
      <div class="bar thin good" aria-hidden="true"><i style="width:${pct}%"></i></div>
    </div>`;
  }).join('');
  $('achieved').innerHTML = s.recent.length
    ? s.recent.map((t) => `<div class="entry done"><span class="check">${TICK}</span><div class="body"><span class="t" style="text-decoration:none;color:var(--ink)">${esc(t.title)}</span><span class="s">${esc(pretty(t.date))}${t.doneAt ? ' · ' + esc(timeOf(t.doneAt)) : ''}</span></div></div>`).join('')
    : '<p class="empty">Tick off a task and it shows up here.</p>';
}

function render() {
  document.querySelectorAll('.tab').forEach((b) => (b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  const ov = view === 'overview';
  $('list-view').classList.toggle('hidden', ov);
  $('overview-view').classList.toggle('hidden', !ov);
  ov ? renderOverview() : renderList();
}

// events
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => { view = b.dataset.view; render(); window.scrollTo(0, 0); }));
document.querySelectorAll('.pill').forEach((b) => b.addEventListener('click', () => {
  priority = b.dataset.p;
  document.querySelectorAll('.pill').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
}));
$('add-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const title = $('title').value.trim();
  if (!title) { $('title').focus(); return; }
  run(store.add({ title, date: currentDate(), priority }));
  $('title').value = ''; $('title').focus();
});
$('tasks').addEventListener('click', (e) => {
  const row = e.target.closest('.entry'); if (!row) return;
  const id = row.dataset.id, t = tasks.find((x) => x.id === id);
  if (e.target.closest('.check') && t) run(store.patch(id, { done: !t.done }));
  else if (e.target.closest('.del')) run(store.remove(id));
});

// ---------- sign-in (PIN) ----------
function showLock(msg) {
  $('lock-view').classList.remove('hidden');
  $('list-view').classList.add('hidden');
  $('overview-view').classList.add('hidden');
  $('tabbar').classList.add('hidden');
  $('pin-err').textContent = msg || '';
  $('pin').value = '';
  setTimeout(() => $('pin').focus(), 50);
}
function showApp() {
  $('lock-view').classList.add('hidden');
  $('tabbar').classList.remove('hidden');
  render();
}
$('pin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = $('pin').value.trim();
  if (!pin) { $('pin-err').textContent = 'Enter your PIN'; return; }
  $('pin-btn').disabled = true; $('pin-btn').textContent = 'Checking…';
  try { await store.signIn(pin); showApp(); }
  catch (err) { $('pin').value = ''; $('pin-err').textContent = err.code === 401 ? 'Incorrect PIN' : err.code ? err.message : "Can't connect right now"; }
  finally { $('pin-btn').disabled = false; $('pin-btn').textContent = 'Unlock'; }
});
$('signout-btn').addEventListener('click', async () => {
  try { await store.signOut(); tasks = []; showLock(); } catch (err) { toast(err.message); }
});
$('export-btn').addEventListener('click', async () => {
  try {
    const csv = await store.exportCsv();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'tasks.csv'; document.body.appendChild(a); a.click(); a.remove();
  } catch (err) { toast(err.message || "Couldn't download right now"); }
});
if (typeof APP_VERSION !== 'undefined') $('version').textContent = 'Version ' + APP_VERSION;

// ---------- updates: phones keep an old copy of the app; reload when GitHub has a newer one ----------
async function checkForUpdate() {
  try {
    const res = await fetch('./index.html?check=' + Date.now(), { cache: 'no-store' });
    const m = (await res.text()).match(/const APP_VERSION = "([^"]+)"/);
    if (m && typeof APP_VERSION !== 'undefined' && m[1] !== APP_VERSION) location.replace('./?v=' + encodeURIComponent(m[1]));
  } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });

// ---------- start ----------
store.start({
  onChange(next) { tasks = next; if (store.signedIn()) render(); },
  onStatus(msg) { $('sync').textContent = msg; },
  onLocked(msg) { showLock(msg); },
});
if (store.signedIn()) showApp(); else showLock();
checkForUpdate();
}
