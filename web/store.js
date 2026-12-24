// Where the data lives. The page doesn't care which of these it gets:
//  server: Offcam's own backend. claude: a private space on claude.ai. memory: just looking around.
import * as ai from '../shared/ai.js';
import { clean, cleanProfile, COLLECTIONS, newId } from '../shared/model.js';

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const blank = () => ({ profile: cleanProfile({}), posts: [], tasks: [], deals: [], money: [], accounts: [], stats: {}, features: { ai: false } });
const put = (list, item) => { const i = list.findIndex((x) => x.id === item.id); if (i < 0) list.push(item); else list[i] = item; return item; };

const localAi = (ask, data) => ({
  capture: (a) => ai.capture(ask, a.text, data, today()), ideas: (a) => ai.ideas(ask, a.topic, data), plan: () => ai.planWeek(ask, data, today()),
  versions: (a) => ai.versions(ask, data.posts.find((p) => p.id === a.id), data), script: (a) => ai.script(ask, data.posts.find((p) => p.id === a.id), data), chase: (a) => ai.chase(ask, data.deals.find((d) => d.id === a.id), data, today()),
});
function mark(store, id, platform, url) {
  const p = store.data.posts.find((x) => x.id === id), results = { ...p.results, [platform]: { state: 'posted', url, at: Date.now() } };
  return store.save('posts', { ...p, results, stage: p.platforms.every((k) => results[k]?.state === 'posted') ? 'posted' : p.stage }, id);
}

export function memoryStore(data = blank(), ask = null) {
  const store = { mode: 'memory', data,
    save: async (c, v, id = newId()) => put(data[c], { id, ...clean(c, v) }), remove: async (c, id) => { data[c] = data[c].filter((x) => x.id !== id); },
    saveProfile: async (v) => (data.profile = cleanProfile(v)), ai: async (t, a) => { if (!ask) throw new Error('The AI isn’t available in this view.'); return localAi(ask, data)[t](a); }, mark: (id, k, u) => mark(store, id, k, u) };
  data.features = { ...data.features, ai: Boolean(ask) };
  return store;
}

async function serverStore() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const call = async (path, method = 'GET', body, headers = {}) => {
    let res; try { res = await fetch(`/api/${path}`, { method, headers: { 'x-offcam': '1', 'x-today': today(), 'x-tz': zone, ...(body && !(body instanceof Blob) ? { 'content-type': 'application/json' } : {}), ...headers }, body: body instanceof Blob ? body : body && JSON.stringify(body) }); }
    catch { throw new Error('Offcam’s server isn’t answering. Is it still running?'); }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j.error || 'That didn’t work. Try again.'), { status: res.status });
    return j;
  };
  const data = await call('state');
  const take = (s) => { const { errors, ...rest } = s; Object.assign(data, rest); return errors ?? {}; };
  return { mode: 'server', data, reload: async () => take(await call('state')),
    save: async (c, v, id) => put(data[c], await call(`docs/${c}${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', v)), remove: async (c, id) => { await call(`docs/${c}/${id}`, 'DELETE'); data[c] = data[c].filter((x) => x.id !== id); },
    saveProfile: async (v) => (data.profile = await call('profile', 'PUT', v)), ai: async (t, a) => (await call(`ai/${t}`, 'POST', a ?? {})).result,
    mark: async (id, platform, url) => put(data.posts, await call(`posts/${id}/mark`, 'POST', { platform, url })), send: async (id, platforms) => put(data.posts, await call(`posts/${id}/send`, 'POST', { platforms })),
    upload: (file) => call('media', 'POST', file, { 'content-type': file.type }), connect: async (k, v) => take(await call(`accounts/${k}`, 'POST', v)), disconnect: async (k) => take(await call(`accounts/${k}`, 'DELETE')),
    refresh: async () => take(await call('refresh', 'POST', {})), logout: () => call('logout', 'POST', {}) };
}
export const login = async (password) => { const r = await fetch('/api/login', { method: 'POST', headers: { 'x-offcam': '1', 'content-type': 'application/json' }, body: JSON.stringify({ password }) }); if (!r.ok) throw new Error((await r.json()).error); };

const AI_ERRORS = { rate_limited: 'You’ve reached Claude’s limit for now. Try again a little later.', not_granted: 'Offcam needs your permission to use Claude. Try again and allow it.' };
async function claudeStore(onchange) {
  const [db, user, sample] = await Promise.all(['db', 'user', 'sample'].map((n) => window.claude.use(n).catch(() => null)));
  const ask = sample && (async (prompt) => { try { const r = await sample(prompt, { cache: false }); if (r.truncated) throw new Error('The answer was cut short. Try something smaller.'); return r.text; } catch (e) { throw e.code ? new Error(AI_ERRORS[e.code] ?? 'Claude couldn’t answer just now. Try again.') : e; } });
  const id = db && user ? await user.id().catch(() => null) : null;
  if (!id) return memoryStore(blank(), ask);
  const data = blank(), box = db.collection(`data/users/${id}`); data.features = { ai: Boolean(ask) };
  await new Promise((ok, no) => {
    const late = setTimeout(() => no(new Error('Your saved work can’t be reached yet. Check the connection, then reload.')), 12_000);
    let first = true;
    box.onSnapshot((snap) => {
      for (const c of COLLECTIONS) data[c] = [];
      for (const d of snap.docs) { const { kind, ...v } = d.data(); if (kind === 'profile') data.profile = cleanProfile(v); else if (data[kind] && COLLECTIONS.includes(kind)) data[kind].push({ id: d.id, ...clean(kind, v) }); }
      if (first) { if (snap.metadata.fromCache && !snap.docs.length) return; first = false; clearTimeout(late); ok(); } else onchange();
    }, () => { clearTimeout(late); if (first) no(new Error('Your saved work couldn’t be opened. Reload to try again.')); });
  });
  const write = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e.code === 'quota_exceeded' ? 'Your space is full. Delete something first.' : 'That wasn’t saved. Check the connection and try again.'); } };
  const store = { mode: 'claude', data, save: (c, v, key = newId()) => write(async () => { const body = clean(c, v); await box.doc(key).set({ kind: c, ...body }); return put(data[c], { id: key, ...body }); }),
    remove: (c, key) => write(async () => { await box.doc(key).delete(); data[c] = data[c].filter((x) => x.id !== key); }), saveProfile: (v) => write(async () => { const p = cleanProfile(v); await box.doc('profile').set({ kind: 'profile', ...p }); return (data.profile = p); }),
    ai: async (t, a) => { if (!ask) throw new Error('Claude isn’t available in this view.'); return localAi(ask, data)[t](a); }, mark: (key, k, u) => mark(store, key, k, u) };
  return store;
}
export const openStore = (onchange) => (window.claude?.use ? claudeStore(onchange) : serverStore());

/** Downloads through claude.ai when the page is hosted there, and the ordinary way anywhere else. */
export async function saveFile(name, html) {
  const blob = new Blob([html], { type: 'text/html' });
  if (window.claude?.use) { const d = await window.claude.use('downloads').catch(() => null); if (!d) throw new Error('Saving files is switched off in this view.'); return d.save({ filename: name, data: blob }); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
