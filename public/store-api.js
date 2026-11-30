// Data layer for the Node build: talks to the REST API in server.js.
// The UI (ui.js) only uses this interface: start(onChange), add, patch, remove, carry.
window.store = (() => {
  let tasks = [];
  let notify = () => {};
  const call = async (path, opts = {}) => {
    const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body && JSON.stringify(opts.body) });
    if (res.status === 204) return null;
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  };
  const refresh = async () => { tasks = await call('/api/tasks'); notify(tasks); };
  return {
    async start(onChange) { notify = onChange; await refresh(); return 'Saved on this server.'; },
    async add(t) { await call('/api/tasks', { method: 'POST', body: t }); await refresh(); },
    async patch(id, changes) { await call(`/api/tasks/${id}`, { method: 'PATCH', body: changes }); await refresh(); },
    async remove(id) { await call(`/api/tasks/${id}`, { method: 'DELETE' }); await refresh(); },
    async carry(from, to) { await call('/api/tasks/carry-over', { method: 'POST', body: { from, to } }); await refresh(); },
  };
})();
