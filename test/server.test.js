import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/index.js';
import { makeSocial } from '../server/social.js';
import { openStore } from '../server/db.js';
import { makeAsk } from '../server/llm.js';
import { localNow } from '../server/publish.js';

const up = async (server) => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); return `http://127.0.0.1:${server.address().port}`; };
/** Stand-ins for the real platforms, recording what they were sent. */
async function fakes(t) {
  const log = []; const mode = { ig: 'ok', tg: 'ok', polls: 0 };
  const s = createServer(async (q, r) => {
    const parts = []; for await (const c of q) parts.push(c); const raw = Buffer.concat(parts), u = new URL(q.url, 'http://x'), body = raw.toString('latin1'); log.push({ m: q.method, path: u.pathname, q: u.searchParams, body, len: raw.length, h: q.headers });
    const j = (o, c = 200, h = {}) => { r.writeHead(c, { 'content-type': 'application/json', ...h }); r.end(JSON.stringify(o)); };
    if (u.pathname.startsWith('/bot')) { if (u.pathname.endsWith('getChat')) return j({ ok: true, result: { id: -100, username: 'chan', title: 'C' } }); if (u.pathname.endsWith('Count')) return j({ ok: true, result: 42 }); if (mode.tg === 'drop') return r.destroy(); return j({ ok: true, result: { message_id: 7 } }); }
    if (u.pathname === '/token') return j({ access_token: 'AT', refresh_token: 'RT' });
    if (u.pathname.endsWith('/channels')) return j({ items: [{ id: 'UC', snippet: { title: 'Chan' }, statistics: { subscriberCount: '1200', videoCount: '5' }, contentDetails: { relatedPlaylists: { uploads: 'UU' } } }] });
    if (u.pathname.endsWith('/playlistItems')) return j({ items: [{ contentDetails: { videoId: 'v1' } }] });
    if (u.pathname === '/youtube/v3/videos') return j({ items: [{ id: 'v1', snippet: { title: 'Vid', publishedAt: '2026-12-01T00:00:00Z' }, statistics: { viewCount: '99' } }] });
    if (u.pathname === '/upload/youtube/v3/videos') return j({}, 200, { location: `${base}/put` });
    if (u.pathname === '/put') return j({ id: 'newvid' });
    if (u.pathname.endsWith('/me')) return j({ user_id: '17', username: 'meera', followers_count: 500, media_count: 9 });
    if (u.pathname.endsWith('/me/media')) return j({ data: [{ caption: 'Hi\nthere', permalink: 'https://www.instagram.com/p/a/', like_count: 3, comments_count: 1, timestamp: '2026-12-02T00:00:00+0000' }] });
    if (u.pathname.endsWith('/17/media')) return mode.ig === 'refuse' ? j({ error: { message: 'Only JPEG' } }, 400) : j({ id: 'box' });
    if (u.pathname.endsWith('/box')) return j({ status_code: mode.polls++ < 2 ? 'IN_PROGRESS' : 'FINISHED' });
    if (u.pathname.endsWith('/media_publish')) return j({ id: 'pub' });
    if (u.pathname.endsWith('/pub')) return j({ permalink: 'https://www.instagram.com/reel/z/' });
    j({ error: { message: 'unexpected ' + u.pathname } }, 404);
  });
  const base = await up(s); t.after(() => s.close());
  const env = { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'sec' };
  return { log, mode, env, social: makeSocial({ env, hosts: { ig: base, tg: base, yt: base, token: `${base}/token` }, wait: async () => {} }) };
}
async function setup(t, { env = {}, ask, dir = mkdtempSync(join(tmpdir(), 'oc-')) } = {}) {
  const f = await fakes(t), app = createApp({ env: { ...f.env, ...env }, dir, ask, social: f.social }), url = await up(app.server); t.after(() => app.server.close());
  const call = async (path, method = 'GET', body, headers = {}) => { const r = await fetch(`${url}/api/${path}`, { method, headers: { 'x-offcam': '1', 'x-today': '2026-12-24', ...headers }, body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body) }); return { status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie') }; };
  return { ...f, app, url, call, dir };
}
const TG = { token: '123:abcdefghijklmnopqrstuvwxyz', chat: '@chan' };

test('save, change, delete; nothing gets in without the Offcam header', async (t) => {
  const { call, url } = await setup(t);
  const { body: d } = await call('docs/deals', 'POST', { brand: 'K', fee: 5, evil: 1 }); assert.equal(d.evil, undefined);
  assert.equal((await call(`docs/deals/${d.id}`, 'PUT', { ...d, fee: 9 })).body.fee, 9); assert.equal((await call('state')).body.deals[0].fee, 9);
  assert.equal((await fetch(`${url}/api/docs/deals/${d.id}`, { method: 'DELETE' })).status, 403);
  await call(`docs/deals/${d.id}`, 'DELETE'); assert.equal((await call('state')).body.deals.length, 0);
  assert.equal((await call('docs/users', 'POST', {})).status, 404);
  for (const p of ['/server/index.js', '/data/offcam.db', '/web/..%2fpackage.json', '/shared/../package.json', '/media/../offcam.db']) assert.equal((await fetch(url + p)).status, 404, p);
});
test('password: locked, unlocked, tampered', async (t) => {
  const { call, url } = await setup(t, { env: { OFFCAM_PASSWORD: 'a long password' } });
  assert.equal((await call('state')).status, 401); assert.equal((await call('login', 'POST', { password: 'no' })).status, 401);
  const c = (await call('login', 'POST', { password: 'a long password' })).cookie; assert.match(c, /HttpOnly; SameSite=Lax/); const cookie = c.split(';')[0];
  assert.equal((await call('state', 'GET', undefined, { cookie })).status, 200); assert.equal((await call('state', 'GET', undefined, { cookie: cookie.replace(/=\d/, '=9') })).status, 401);
  assert.equal((await fetch(`${url}/connect/youtube`, { redirect: 'manual' })).status, 401);
  for (let i = 0; i < 9; i++) await call('login', 'POST', { password: 'x' }); assert.equal((await call('login', 'POST', { password: 'a long password' })).status, 429);
});
test('without a password, other host names are refused', async (t) => {
  const { url } = await setup(t); const { request } = await import('node:http');
  const status = await new Promise((r) => request(url + '/api/state', { headers: { host: 'evil.example' } }, (x) => { x.resume(); r(x.statusCode); }).end()); assert.equal(status, 403);
});
test('posting: Instagram reel, YouTube upload, Telegram, each once', async (t) => {
  const { call, log, social, app, url } = await setup(t, { env: { PUBLIC_URL: 'https://me.example', OFFCAM_PASSWORD: '' } });
  for (const [k, v] of [['instagram', { token: 'IGTOKEN' }], ['telegram', TG]]) assert.equal((await call(`accounts/${k}`, 'POST', v)).status, 200);
  app.store.saveAccount('youtube', await social.youtube.connect({ code: 'c', redirect: 'r' }));
  const video = new Uint8Array(200_000).fill(7), up1 = await call('media', 'POST', video, { 'content-type': 'video/mp4' }); assert.match(up1.body.media, /^\/media\/[0-9a-f]{32}\.mp4$/);
  assert.equal((await call('media', 'POST', video, { 'content-type': 'text/html' })).status, 415);
  const part = await fetch(url + up1.body.media, { headers: { range: 'bytes=0-9' } }); assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 10);
  const { body: p } = await call('docs/posts', 'POST', { title: 'T', stage: 'ready', sponsored: true, platforms: ['instagram', 'shorts', 'telegram'], media: up1.body.media, versions: { instagram: { text: 'ig' }, shorts: { title: 'yt title', text: 'yt <b>' }, telegram: { text: 'tg' } }, results: { instagram: { state: 'posted' } } });
  assert.deepEqual(p.results, {}, 'the page cannot claim something was sent');
  await Promise.all([call(`posts/${p.id}/send`, 'POST', {}), call(`posts/${p.id}/send`, 'POST', {})]); await app.idle();
  const done = app.store.find('posts', p.id); assert.equal(done.stage, 'posted', JSON.stringify(done.results));
  assert.deepEqual(Object.values(done.results).map((r) => r.url), ['https://www.instagram.com/reel/z/', 'https://youtu.be/newvid', 'https://t.me/chan/7']);
  const hits = (s) => log.filter((l) => l.path.endsWith(s)); assert.equal(hits('/media_publish').length, 1); assert.equal(hits('/put').length, 1); assert.equal(hits('/sendVideo').length, 1);
  assert.match(hits('/17/media')[0].body, /media_type=REELS&video_url=https%3A%2F%2Fme\.example%2Fmedia%2F/); assert.equal(hits('/put')[0].len, 200_000);
  const meta = JSON.parse(hits('/upload/youtube/v3/videos')[0].body); assert.equal(meta.snippet.title, 'yt title'); assert.equal(meta.paidProductPlacementDetails.hasPaidProductPlacement, true); assert.equal(hits('/upload/youtube/v3/videos')[0].q.get('part'), 'snippet,status,paidProductPlacementDetails');
});
test('posting: failures are explained, and a lost answer is not retried blindly', async (t) => {
  const { call, mode, app, log } = await setup(t); await call('accounts/telegram', 'POST', TG); await call('accounts/instagram', 'POST', { token: 'x' });
  const { body: p } = await call('docs/posts', 'POST', { title: 'T', stage: 'ready', platforms: ['instagram', 'telegram'], versions: { instagram: { text: 'a' }, telegram: { text: 'b' } } });
  mode.tg = 'drop'; await call(`posts/${p.id}/send`, 'POST', {}); await app.idle(); const r = app.store.find('posts', p.id).results;
  assert.match(r.instagram.error, /PUBLIC_URL/); assert.match(r.telegram.error, /may go out twice/); assert.equal(log.filter((l) => l.path.endsWith('sendMessage')).length, 1);
  await app.tick(); await app.idle(); assert.equal(log.filter((l) => l.path.endsWith('sendMessage')).length, 1);
});
test('timer: sends what is due, once, and leaves old or unready posts alone', async (t) => {
  const { call, app, log } = await setup(t, { env: { TZ: 'Asia/Kolkata' } }); await call('accounts/telegram', 'POST', TG);
  const mk = (o) => call('docs/posts', 'POST', { title: 'T', stage: 'ready', auto: true, date: '2026-12-24', time: '18:30', platforms: ['telegram'], versions: { telegram: { text: 'x' } }, ...o });
  await mk({}); await mk({ stage: 'edit' }); await mk({ auto: false }); await mk({ date: '2026-12-20' }); await mk({ time: '23:00' });
  const sent = () => log.filter((l) => l.path.endsWith('sendMessage')).length;
  await app.tick(new Date('2026-12-24T12:59:00Z')); assert.equal(sent(), 0, '18:29 in India'); await app.tick(new Date('2026-12-24T13:00:30Z')); await app.tick(new Date('2026-12-24T13:01:00Z')); assert.equal(sent(), 1);
  assert.deepEqual(localNow('Asia/Kolkata', new Date('2026-12-24T19:00:00Z')), { today: '2026-12-25', time: '00:30' });
});
test('restart in the middle of sending never sends again by itself', async (t) => {
  const { call, app, dir, social } = await setup(t); const { body: p } = await call('docs/posts', 'POST', { title: 'T', platforms: ['telegram'] }); app.store.save('posts', { ...p, results: { telegram: { state: 'sending', at: 1 } } }, p.id);
  const again = createApp({ env: {}, dir, social }); assert.match(again.store.find('posts', p.id).results.telegram.error, /Check Telegram before/);
});
test('numbers from every platform, and tokens are not stored in the clear', async (t) => {
  const { call, app, social, dir } = await setup(t); await call('accounts/instagram', 'POST', { token: 'IGSECRETTOKEN' }); app.store.saveAccount('youtube', await social.youtube.connect({ code: 'c', redirect: 'r' }));
  const { body: s } = await call('refresh', 'POST', {}); assert.deepEqual(s.errors, {}); assert.equal(s.stats.instagram.followers, 500); assert.equal(s.stats.youtube.recent[0].views, 99); assert.ok(!JSON.stringify(s).includes('IGSECRET'));
  for (const f of ['offcam.db', 'offcam.db-wal']) assert.ok(!readFileSync(join(dir, f)).includes('IGSECRETTOKEN'), f); assert.equal(statSync(join(dir, 'secret.key')).mode & 0o777, 0o600);
  assert.equal(openStore(dir, 'a different secret').account('instagram'), null);
});
test('public page appears only when switched on', async (t) => {
  const { call, url } = await setup(t); await call('profile', 'PUT', { name: 'Meera', handle: 'meera', email: 'a@b.c' }); assert.equal((await fetch(`${url}/@meera`)).status, 404);
  await call('profile', 'PUT', { name: 'Meera', handle: 'meera', publicPage: true, billing: 'SECRET ADDRESS' }); const r = await fetch(`${url}/@meera`); assert.equal(r.status, 200); assert.ok(!(await r.text()).includes('SECRET'));
});
test('AI over HTTP: both kinds of service, retries, and clear errors', async (t) => {
  const seen = []; let mode = 'ok', n = 0; const s = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; seen.push([q.url, q.headers, JSON.parse(b)]); if (mode === 'busy' && n++ < 1) { r.writeHead(429, { 'retry-after': '1' }); return r.end('{}'); } if (mode === 'key') { r.writeHead(401); return r.end('{}'); } r.end(JSON.stringify(q.url === '/v1/messages' ? { content: [{ type: 'text', text: 'hi' }] } : { choices: [{ message: { content: 'yo' } }] })); });
  const base = await up(s); t.after(() => s.close()); const wait = async () => {};
  assert.equal(await makeAsk({ provider: 'anthropic', key: 'k', model: 'm', base }, { wait })('q'), 'hi'); assert.equal(seen[0][1]['x-api-key'], 'k'); mode = 'busy';
  const open = makeAsk({ provider: 'openai', key: 'k', model: 'm', base }, { wait }); assert.equal(await open('q'), 'yo'); assert.equal(seen.at(-1)[0], '/chat/completions'); mode = 'key'; await assert.rejects(open('q'), /refused the key/);
  const app = await setup(t); assert.equal((await app.call('ai/capture', 'POST', { text: 'x' })).status, 503);
  const with_ = await setup(t, { ask: async () => JSON.stringify({ reply: 'ok', items: [{ kind: 'task', title: 'Do it', hours: 2 }] }) }); const r = await with_.call('ai/capture', 'POST', { text: 'x' }); assert.equal(r.body.result.items[0].value.title, 'Do it'); assert.equal((await with_.call('state')).body.tasks.length, 0, 'nothing is saved until approved');
});
