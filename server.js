// Tomorrow To-Do — zero-dependency Node.js server (UI + REST API + JSON file storage)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'tasks.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- storage ----------
function load() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return { tasks: [] };
  }
}
function save(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}
let db = load();

// ---------- helpers ----------
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const PRIORITIES = ['high', 'medium', 'low'];

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
  });
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function computeStats(today) {
  const tasks = db.tasks;
  const byDate = {};
  for (const t of tasks) {
    byDate[t.date] ??= { date: t.date, planned: 0, done: 0 };
    byDate[t.date].planned++;
    if (t.done) byDate[t.date].done++;
  }

  // last 7 days (oldest → newest), including today
  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(today, -i);
    last7.push(byDate[d] || { date: d, planned: 0, done: 0 });
  }

  // streak: consecutive days (ending today or yesterday) with at least 1 task done
  let streak = 0;
  let cursor = byDate[today]?.done ? today : addDays(today, -1);
  while (byDate[cursor]?.done) {
    streak++;
    cursor = addDays(cursor, -1);
  }

  const totalDone = tasks.filter((t) => t.done).length;
  const pastAndToday = tasks.filter((t) => t.date <= today);
  const rate = pastAndToday.length
    ? Math.round((pastAndToday.filter((t) => t.done).length / pastAndToday.length) * 100)
    : 0;

  const week = last7.reduce((a, d) => ({ planned: a.planned + d.planned, done: a.done + d.done }), { planned: 0, done: 0 });

  const recentDone = tasks
    .filter((t) => t.done)
    .sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''))
    .slice(0, 15);

  return {
    today: byDate[today] || { date: today, planned: 0, done: 0 },
    week,
    totalDone,
    completionRate: rate,
    streak,
    last7,
    recentDone,
  };
}

// ---------- API ----------
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api','tasks',id?]

  // GET /api/tasks?date=YYYY-MM-DD
  if (parts[1] === 'tasks' && !parts[2] && req.method === 'GET') {
    const date = url.searchParams.get('date');
    let list = db.tasks;
    if (date) list = list.filter((t) => t.date === date);
    const order = { high: 0, medium: 1, low: 2 };
    list = [...list].sort((a, b) => a.done - b.done || order[a.priority] - order[b.priority] || a.createdAt.localeCompare(b.createdAt));
    return send(res, 200, list);
  }

  // POST /api/tasks  { title, date, priority }
  if (parts[1] === 'tasks' && !parts[2] && req.method === 'POST') {
    const body = await readBody(req);
    const title = String(body.title || '').trim();
    if (!title) return send(res, 400, { error: 'Title is required' });
    if (!isDate(body.date)) return send(res, 400, { error: 'Valid date (YYYY-MM-DD) is required' });
    const task = {
      id: crypto.randomUUID(),
      title: title.slice(0, 200),
      date: body.date,
      priority: PRIORITIES.includes(body.priority) ? body.priority : 'medium',
      done: false,
      doneAt: null,
      createdAt: new Date().toISOString(),
    };
    db.tasks.push(task);
    save(db);
    return send(res, 201, task);
  }

  // POST /api/tasks/carry-over { from, to } — move unfinished tasks forward
  if (parts[1] === 'tasks' && parts[2] === 'carry-over' && req.method === 'POST') {
    const { from, to } = await readBody(req);
    if (!isDate(from) || !isDate(to)) return send(res, 400, { error: 'from and to dates required' });
    let moved = 0;
    for (const t of db.tasks) {
      if (t.date === from && !t.done) {
        t.date = to;
        moved++;
      }
    }
    save(db);
    return send(res, 200, { moved });
  }

  // PATCH /api/tasks/:id  { title?, done?, priority?, date? }
  if (parts[1] === 'tasks' && parts[2] && req.method === 'PATCH') {
    const task = db.tasks.find((t) => t.id === parts[2]);
    if (!task) return send(res, 404, { error: 'Not found' });
    const body = await readBody(req);
    if (typeof body.title === 'string' && body.title.trim()) task.title = body.title.trim().slice(0, 200);
    if (PRIORITIES.includes(body.priority)) task.priority = body.priority;
    if (isDate(body.date)) task.date = body.date;
    if (typeof body.done === 'boolean') {
      task.done = body.done;
      task.doneAt = body.done ? new Date().toISOString() : null;
    }
    save(db);
    return send(res, 200, task);
  }

  // DELETE /api/tasks/:id
  if (parts[1] === 'tasks' && parts[2] && req.method === 'DELETE') {
    const before = db.tasks.length;
    db.tasks = db.tasks.filter((t) => t.id !== parts[2]);
    if (db.tasks.length === before) return send(res, 404, { error: 'Not found' });
    save(db);
    return send(res, 204, {});
  }

  // GET /api/stats?today=YYYY-MM-DD
  if (parts[1] === 'stats' && req.method === 'GET') {
    const today = url.searchParams.get('today');
    return send(res, 200, computeStats(isDate(today) ? today : new Date().toISOString().slice(0, 10)));
  }

  send(res, 404, { error: 'Unknown endpoint' });
}

// ---------- static files ----------
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serveStatic(req, res, url) {
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'Forbidden' });
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    send(res, 400, { error: e.message });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Tomorrow To-Do running at http://localhost:${PORT}`));
}
module.exports = server;
