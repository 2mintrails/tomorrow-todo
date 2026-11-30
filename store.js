"use strict";
// Data layer: talks to the Cloudflare Worker (same pattern as the Expense Manager).
// Tasks are cached on the phone; changes made offline wait in a queue and are
// sent automatically once you're back online.
window.store = (() => {
  const SERVER = "https://tomorrow-todo.twominutetrails.workers.dev";
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  let cfg = LS.get("td.cfg", null);       // { pin }
  let tasks = LS.get("td.tasks", []);     // last known list (shown instantly, even offline)
  let queue = LS.get("td.queue", []);     // [{ id, op: "put" | "del", task? }] — latest change per task
  let cb = { onChange() {}, onStatus() {}, onLocked() {} };
  let flushing = null;

  const emit = () => { cb.onChange(tasks.slice()); cb.onStatus(statusText()); };
  const statusText = () => (queue.length ? `${queue.length} change${queue.length > 1 ? "s" : ""} waiting to sync` : navigator.onLine === false ? "Offline — showing saved tasks" : "Synced");

  async function api(path, opts = {}, pin = cfg && cfg.pin) {
    const res = await fetch(SERVER + path, {
      ...opts,
      headers: { "X-PIN": pin || "", ...(opts.body ? { "Content-Type": "application/json" } : {}) },
    });
    if (res.status === 401) throw Object.assign(new Error("Incorrect PIN"), { code: 401 });
    if (res.status === 429) throw Object.assign(new Error("Too many attempts. Try again later."), { code: 429 });
    if (res.status === 400) throw Object.assign(new Error("The server didn't accept that task"), { code: 400 });
    if (!res.ok) throw Object.assign(new Error("Server error (" + res.status + ")"), { code: res.status });
    return res.json();
  }

  function enqueue(item) {
    queue = queue.filter((q) => q.id !== item.id).concat([item]);
    LS.set("td.queue", queue);
  }
  function saveTasks() { LS.set("td.tasks", tasks); }

  async function flush() {
    if (!cfg || !queue.length) return;
    if (flushing) return flushing;
    flushing = (async () => {
      for (const q of queue.slice()) {
        try {
          if (q.op === "put") await api("/api/tasks/" + q.id, { method: "PUT", body: JSON.stringify(q.task) });
          else await api("/api/tasks/" + q.id, { method: "DELETE" });
        } catch (err) {
          if (err.code === 400) { /* bad task: drop it */ }
          else if (err.code === 401) { signOutLocal(); throw err; }
          else return; // offline or server trouble: try again later
        }
        queue = queue.filter((x) => x !== q);
        LS.set("td.queue", queue);
      }
    })().finally(() => { flushing = null; });
    return flushing;
  }

  async function refresh() {
    if (!cfg) return;
    try {
      await flush();
      const fresh = await api("/api/tasks");
      // keep anything still waiting to sync on top of what the server has
      const map = new Map(fresh.map((t) => [t.id, t]));
      for (const q of queue) q.op === "put" ? map.set(q.id, q.task) : map.delete(q.id);
      tasks = [...map.values()];
      saveTasks();
    } catch (err) {
      if (err.code === 401) { signOutLocal(); cb.onLocked("Please enter your PIN again"); return; }
    }
    emit();
  }

  function signOutLocal() { cfg = null; LS.set("td.cfg", null); }

  async function change(item, apply) {
    apply();
    saveTasks();
    enqueue(item);
    emit();
    try { await flush(); } catch (e) { if (e.code === 401) cb.onLocked("Please enter your PIN again"); }
    emit();
  }

  window.addEventListener("online", refresh);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });

  return {
    signedIn: () => !!cfg,
    start(callbacks) { cb = { ...cb, ...callbacks }; emit(); return refresh(); },
    async signIn(pin) {
      await api("/api/ping", {}, pin);          // throws on wrong PIN / lockout / offline
      cfg = { pin }; LS.set("td.cfg", cfg);
      await refresh();
    },
    async signOut() {
      try { await flush(); } catch (e) {}
      if (queue.length) throw new Error("Some changes haven't synced yet — connect to the internet first");
      signOutLocal(); tasks = []; saveTasks();
    },
    exportUrl: () => SERVER + "/api/export",
    async exportCsv() {
      const res = await fetch(SERVER + "/api/export", { headers: { "X-PIN": cfg.pin } });
      if (!res.ok) throw new Error("Couldn't download right now");
      return res.text();
    },
    add({ title, date, priority }) {
      const t = { id: crypto.randomUUID(), title: title.slice(0, 200), date, priority, done: false, doneAt: null, createdAt: new Date().toISOString() };
      return change({ id: t.id, op: "put", task: t }, () => tasks.push(t));
    },
    patch(id, changes) {
      const t = tasks.find((x) => x.id === id);
      if (!t) return Promise.resolve();
      const next = { ...t, ...changes };
      if ("done" in changes) next.doneAt = changes.done ? new Date().toISOString() : null;
      return change({ id, op: "put", task: next }, () => Object.assign(t, next));
    },
    remove(id) {
      return change({ id, op: "del" }, () => { tasks = tasks.filter((x) => x.id !== id); });
    },
    async carry(from, to) {
      for (const t of tasks.filter((x) => x.date === from && !x.done)) await this.patch(t.id, { date: to });
    },
  };
})();
