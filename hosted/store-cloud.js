// Data layer for the hosted build: tasks live in the artifact's per-user cloud
// store (data/users/<id>), falling back to this browser's storage when signed out.
window.store = (() => {
  let tasks = [], col = null, notify = () => {};
  const KEY = 'tomorrow-tasks';
  const saveLocal = () => { try { localStorage.setItem(KEY, JSON.stringify(tasks)); } catch {} };
  const loadLocal = () => { try { tasks = JSON.parse(localStorage.getItem(KEY)) || []; } catch { tasks = []; } };
  const localChange = () => { saveLocal(); notify(tasks.slice()); };
  const setSync = (m) => { const el = document.getElementById('sync'); if (el) el.textContent = m; };

  async function connect() {
    try {
      const db = window.claude && (await window.claude.use('db'));
      const user = window.claude && (await window.claude.use('user'));
      const uid = user && (await user.id());
      if (!db || !uid) return false;
      col = db.collection('data/users/' + uid);
      const timer = setTimeout(() => setSync("Can't reach cloud storage yet — retrying…"), 10000);
      col.onSnapshot((snap) => {
        tasks = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (!snap.metadata.fromCache) { clearTimeout(timer); setSync('Synced to your account — same list on phone and laptop.'); }
        notify(tasks.slice());
      }, () => { clearTimeout(timer); col = null; loadLocal(); notify(tasks.slice()); setSync('Cloud sync unavailable — saving in this browser.'); });
      return true;
    } catch { return false; }
  }

  return {
    async start(onChange) {
      notify = onChange; loadLocal(); notify(tasks.slice());
      const ok = await connect();
      return ok ? 'Connecting…' : 'Saved in this browser only (sign in to claude.ai to sync).';
    },
    async add({ title, date, priority }) {
      const t = { title: title.slice(0, 200), date, priority, done: false, doneAt: null, createdAt: new Date().toISOString() };
      if (col) return void (await col.add(t));
      tasks.push({ id: crypto.randomUUID(), ...t }); localChange();
    },
    async patch(id, changes) {
      if ('done' in changes) changes = { ...changes, doneAt: changes.done ? new Date().toISOString() : null };
      if (col) return void (await col.doc(id).update(changes));
      Object.assign(tasks.find((t) => t.id === id), changes); localChange();
    },
    async remove(id) {
      if (col) return void (await col.doc(id).delete());
      tasks = tasks.filter((t) => t.id !== id); localChange();
    },
    async carry(from, to) {
      for (const t of tasks.filter((t) => t.date === from && !t.done)) await this.patch(t.id, { date: to });
    },
  };
})();
