// Tomorrow To-Do server (Cloudflare Worker + one SQLite-backed Durable Object).
// Same setup as the Expense Manager: the Worker checks the PIN and CORS, and
// passes requests to the Store, which keeps all tasks in its own private SQLite database.
import { DurableObject } from "cloudflare:workers";

const PRIORITIES = ["high", "medium", "low"];
const MAX_FAILS = 5;               // wrong PINs allowed before a lockout
const LOCK_MS = 15 * 60 * 1000;    // first lockout; each further one doubles, up to 24 h
const LOCK_MAX_MS = 24 * 3600 * 1000;

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, date TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium', done INTEGER NOT NULL DEFAULT 0,
      done_at TEXT, created_at TEXT NOT NULL, updated_at INTEGER NOT NULL)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS tasks_date ON tasks (date)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`);
  }

  meta(k, fallback) {
    const row = this.sql.exec(`SELECT v FROM meta WHERE k = ?`, k).toArray()[0];
    return row ? row.v : fallback;
  }
  setMeta(k, v) {
    this.sql.exec(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, k, String(v));
  }

  // Returns "ok", "wrong" or "locked". `match` is computed by the Worker.
  recordPin(match, now) {
    const lockUntil = Number(this.meta("lockUntil", 0));
    if (lockUntil > now) return "locked";
    if (match) { this.setMeta("fails", 0); this.setMeta("locks", 0); return "ok"; }
    const fails = Number(this.meta("fails", 0)) + 1;
    if (fails >= MAX_FAILS) {
      const locks = Number(this.meta("locks", 0));
      this.setMeta("fails", 0); this.setMeta("locks", locks + 1);
      this.setMeta("lockUntil", now + Math.min(LOCK_MAX_MS, LOCK_MS * 2 ** locks));
      return "locked";
    }
    this.setMeta("fails", fails);
    return "wrong";
  }

  listTasks(from, to) {
    return this.sql.exec(`SELECT id, title, date, priority, done, done_at, created_at FROM tasks
      WHERE date >= ? AND date <= ? ORDER BY date, created_at`, from, to).toArray().map(toTask);
  }
  // Create or replace by id, so a save sent twice (e.g. after being offline) is harmless.
  putTask(t) {
    this.sql.exec(`INSERT INTO tasks (id, title, date, priority, done, done_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET title = excluded.title, date = excluded.date, priority = excluded.priority,
        done = excluded.done, done_at = excluded.done_at, updated_at = excluded.updated_at`,
      t.id, t.title, t.date, t.priority, t.done ? 1 : 0, t.doneAt, t.createdAt, Date.now());
    return toTask(this.sql.exec(`SELECT id, title, date, priority, done, done_at, created_at FROM tasks WHERE id = ?`, t.id).one());
  }
  deleteTask(id) {
    this.sql.exec(`DELETE FROM tasks WHERE id = ?`, id);
    return true;
  }
  allTasks() {
    return this.sql.exec(`SELECT id, title, date, priority, done, done_at, created_at FROM tasks ORDER BY date, created_at`).toArray().map(toTask);
  }
}

// ---------- helpers ----------
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isIso = (s) => typeof s === "string" && s.length <= 40 && !Number.isNaN(Date.parse(s));
function toTask(r) {
  return { id: r.id, title: r.title, date: r.date, priority: r.priority, done: !!r.done, doneAt: r.done_at, createdAt: r.created_at };
}
function cleanText(s, max) {
  return String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
}
function validTask(id, body) {
  const title = cleanText(body && body.title, 200);
  if (!title || !isDate(body.date)) return null;
  return {
    id,
    title,
    date: body.date,
    priority: PRIORITIES.includes(body.priority) ? body.priority : "medium",
    done: body.done === true,
    doneAt: body.done === true && isIso(body.doneAt) ? body.doneAt : null,
    createdAt: isIso(body.createdAt) ? body.createdAt : new Date().toISOString(),
  };
}
function cors(env, origin) {
  const allowed = (env.ALLOWED_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : allowed[0] || "null",
    "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-PIN",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json" } });
}
async function pinMatches(given, real) {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(given))),
    crypto.subtle.digest("SHA-256", enc.encode(String(real))),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}
function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// ---------- the Worker ----------
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = cors(env, request.headers.get("Origin") || "");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (!url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404, headers);
    if (!env.APP_PIN) return json({ error: "server has no PIN set" }, 500, headers);

    const store = env.STORE.get(env.STORE.idFromName("me"));
    const pinState = await store.recordPin(await pinMatches(request.headers.get("X-PIN") || "", env.APP_PIN), Date.now());
    if (pinState === "locked") return json({ error: "locked", message: "Too many attempts. Try again later." }, 429, headers);
    if (pinState !== "ok") return json({ error: "wrong pin" }, 401, headers);

    const path = url.pathname;
    try {
      if (path === "/api/ping" && request.method === "GET") return json({ ok: true }, 200, headers);

      // GET /api/tasks?from=YYYY-MM-DD&to=YYYY-MM-DD (defaults: everything)
      if (path === "/api/tasks" && request.method === "GET") {
        const from = url.searchParams.get("from") || "0000-01-01";
        const to = url.searchParams.get("to") || "9999-12-31";
        if (!isDate(from) || !isDate(to)) return json({ error: "bad range" }, 400, headers);
        return json(await store.listTasks(from, to), 200, headers);
      }

      const one = path.match(/^\/api\/tasks\/([A-Za-z0-9-]{1,64})$/);
      if (one && request.method === "PUT") {
        const t = validTask(one[1], await request.json().catch(() => null));
        if (!t) return json({ error: "bad task" }, 400, headers);
        return json(await store.putTask(t), 200, headers);
      }
      if (one && request.method === "DELETE") {
        await store.deleteTask(one[1]);
        return json({ ok: true }, 200, headers);
      }

      if (path === "/api/export" && request.method === "GET") {
        const rows = await store.allTasks();
        const lines = ["date,task,priority,done,done_at"];
        for (const r of rows) lines.push([r.date, r.title, r.priority, r.done ? "yes" : "no", r.doneAt || ""].map(csvCell).join(","));
        return new Response(lines.join("\n") + "\n", {
          status: 200,
          headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="tasks.csv"' },
        });
      }
      return json({ error: "not found" }, 404, headers);
    } catch (err) {
      return json({ error: "server error" }, 500, headers);
    }
  },
};
