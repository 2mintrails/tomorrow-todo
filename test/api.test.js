const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data', 'tasks.json');
let backup = null;
let server, base;

before(async () => {
  if (fs.existsSync(DATA)) backup = fs.readFileSync(DATA);
  if (fs.existsSync(DATA)) fs.unlinkSync(DATA);
  delete require.cache[require.resolve('../server')];
  server = require('../server');
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(() => {
  server.close();
  if (backup) fs.writeFileSync(DATA, backup);
  else if (fs.existsSync(DATA)) fs.unlinkSync(DATA);
});

const req = async (p, method = 'GET', body) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, data: r.status === 204 ? null : await r.json() };
};

test('create, list, complete, carry over, stats, delete', async () => {
  const a = await req('/api/tasks', 'POST', { title: 'Gym', date: '2026-12-01', priority: 'high' });
  assert.strictEqual(a.status, 201);
  const b = await req('/api/tasks', 'POST', { title: 'Read', date: '2026-12-01' });
  assert.strictEqual(b.data.priority, 'medium');

  assert.strictEqual((await req('/api/tasks', 'POST', { title: '', date: '2026-12-01' })).status, 400);

  const done = await req(`/api/tasks/${a.data.id}`, 'PATCH', { done: true });
  assert.strictEqual(done.data.done, true);

  const stats = await req('/api/stats?today=2026-12-01');
  assert.deepStrictEqual(stats.data.today, { date: '2026-12-01', planned: 2, done: 1 });
  assert.strictEqual(stats.data.streak, 1);
  assert.strictEqual(stats.data.completionRate, 50);

  const moved = await req('/api/tasks/carry-over', 'POST', { from: '2026-12-01', to: '2026-12-02' });
  assert.strictEqual(moved.data.moved, 1);
  assert.strictEqual((await req('/api/tasks?date=2026-12-02')).data[0].title, 'Read');

  assert.strictEqual((await req(`/api/tasks/${b.data.id}`, 'DELETE')).status, 204);
  assert.strictEqual((await req('/api/tasks?date=2026-12-02')).data.length, 0);
});
