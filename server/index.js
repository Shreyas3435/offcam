import { createServer } from 'node:http';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { fileURLToPath } from 'node:url';
import * as ai from '../shared/ai.js';
import { COLLECTIONS, day, httpsUrl, PLATFORMS } from '../shared/model.js';
import { kitHtml } from '../shared/page.js';
import { addDays } from '../shared/sums.js';
import { openStore } from './db.js';
import { makeAsk, readLlm } from './llm.js';
import { duePosts, localNow, publish } from './publish.js';
import { makeSocial } from './social.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const MEDIA = { 'image/jpeg': '.jpg', 'video/mp4': '.mp4', 'video/quicktime': '.mov' };
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
class Oops extends Error { constructor(status, message) { super(message); this.status = status; } }

export function createApp({ env = process.env, dir = resolve(env.OFFCAM_DATA || join(ROOT, 'data')), store = openStore(dir, env.OFFCAM_SECRET), ask, social = makeSocial({ env }), maxMedia = 2e9 } = {}) {
  const cfg = ask ? { model: 'test' } : readLlm(env); ask ??= cfg ? makeAsk(cfg) : null;
  const password = env.OFFCAM_PASSWORD || '', publicUrl = httpsUrl(env.PUBLIC_URL).replace(/\/$/, '');
  const mediaDir = join(dir, 'media'); if (dir !== ':memory:') mkdirSync(mediaDir, { recursive: true, mode: 0o700 });
  // Anything mid-flight when Offcam last stopped may or may not have gone out.
  for (const p of store.list('posts')) { const stuck = Object.entries(p.results).filter(([, r]) => r.state === 'sending'); if (stuck.length) store.save('posts', { ...p, results: { ...p.results, ...Object.fromEntries(stuck.map(([k]) => [k, { state: 'failed', error: `Offcam stopped while sending this. Check ${PLATFORMS[k].name} before trying again.`, at: Date.now() }])) } }, p.id); }

  /* ----- signing in ----- */
  const signKey = createHmac('sha256', store.key).update(`session:${password}`).digest();
  const sign = (until) => `${until}.${createHmac('sha256', signKey).update(String(until)).digest('base64url')}`;
  const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
  const cookie = (req) => /(?:^|;\s*)offcam=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
  const signedIn = (req) => { if (!password) return true; const c = cookie(req), until = Number(c.split('.')[0]); return until > Date.now() && same(c, sign(until)); };
  const salt = randomBytes(16), hashed = password ? scryptSync(password, salt, 32) : null;
  let fails = [];

  /* ----- files ----- */
  const mediaName = (v) => (/^\/media\/([0-9a-f]{32}\.(?:jpg|mp4|mov))$/.exec(v ?? '') ?? [])[1];
  async function media(value) {
    const name = mediaName(value);
    if (name) {
      const path = join(mediaDir, name); if (!existsSync(path)) throw new Error('The photo or video file is missing. Add it again.');
      const type = Object.entries(MEDIA).find(([, e]) => e === extname(name))[0];
      return { path, type, size: statSync(path).size, video: type.startsWith('video/'), url: publicUrl ? `${publicUrl}/media/${name}` : '' };
    }
    const url = httpsUrl(value); return url ? { url, video: /\.(mp4|mov)(\?|$)/i.test(url) } : null;
  }
  const working = new Set();
  const send = (id, only) => { const job = publish({ store, social, media }, id, only).catch((e) => console.error('publish:', e.message)).finally(() => working.delete(job)); working.add(job); return job; };

  /* ----- what the page needs ----- */
  const main = Object.keys(social).filter((k) => !social[k].same);
  function state() {
    const latest = {}, first = {};
    for (const s of store.stats(addDays(new Date().toISOString().slice(0, 10), -30))) { first[s.platform] ??= s; latest[s.platform] = s; }
    return { ...store.all(), features: { ai: Boolean(ask), model: cfg?.model ?? '', upload: true, publicUrl, password: Boolean(password) },
      accounts: main.map((k) => ({ platform: k, name: social[k].name, label: store.account(k)?.label ?? '', ready: social[k].ready !== false })),
      stats: Object.fromEntries(Object.entries(latest).map(([k, s]) => [k, { ...s, gained: s.followers - first[k].followers, since: first[k].day }])) };
  }
  const body = async (req, max = 400_000) => { let s = 0; const parts = []; for await (const c of req) { s += c.length; if (s > max) throw new Oops(413, 'That is too long.'); parts.push(c); } try { return parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}; } catch { throw new Oops(400, 'Offcam couldn’t read that.'); } };
  const today = (req) => day(req.headers['x-today']) || localNow(store.tz ?? 'UTC').today;
  const tz = () => store.tz ?? env.TZ ?? 'Asia/Kolkata';
  const setTz = (v) => { if (v && v !== store.tz) try { new Intl.DateTimeFormat('en', { timeZone: v }); store.tz = v; } catch { /* keep the old one */ } };
  store.tz = store.account('tz')?.tz;
  const need = (c, id) => store.find(c, id) ?? (() => { throw new Oops(404, 'That no longer exists.'); })();

  const tasks = {
    capture: (b, d, t) => { if (!String(b.text ?? '').trim()) throw new Oops(400, 'Paste or type something first.'); return ai.capture(ask, String(b.text), d, t); },
    versions: (b, d) => { const p = need('posts', b.id); if (!p.platforms.length) throw new Oops(400, 'Pick at least one platform first.'); return ai.versions(ask, p, d); },
    script: (b, d) => ai.script(ask, need('posts', b.id), d), ideas: (b, d) => ai.ideas(ask, String(b.topic ?? ''), d),
    plan: (_b, d, t) => ai.planWeek(ask, d, t), chase: (b, d, t) => ai.chase(ask, need('deals', b.id), d, t),
  };
  let aiCalls = [];

  async function api(req, url) {
    const [, , head, a, b] = url.pathname.split('/').map(decodeURIComponent), m = req.method;
    if (m !== 'GET' && req.headers['x-offcam'] !== '1') throw new Oops(403, 'Blocked: this request didn’t come from Offcam.');
    if (head === 'login' && m === 'POST') {
      const { password: given } = await body(req, 2000);
      fails = fails.filter((t) => t > Date.now() - 60_000); if (fails.length >= 8) throw new Oops(429, 'Too many tries. Wait a minute.');
      if (!password || !timingSafeEqual(scryptSync(String(given ?? ''), salt, 32), hashed)) { fails.push(Date.now()); throw new Oops(401, 'That password isn’t right.'); }
      const until = Date.now() + 30 * 86_400_000; return { ok: true, cookie: `offcam=${sign(until)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${publicUrl ? '; Secure' : ''}` };
    }
    if (!signedIn(req)) throw new Oops(401, 'Sign in first.');
    if (head === 'logout') return { ok: true, cookie: 'offcam=; Path=/; Max-Age=0' };
    if (head === 'state') { const z = req.headers['x-tz']; if (z && z !== store.tz) { setTz(z); if (store.tz === z) store.saveAccount('tz', { tz: z }); } return state(); }
    if (head === 'profile' && m === 'PUT') return store.saveProfile(await body(req));
    if (head === 'docs' && COLLECTIONS.includes(a)) {
      if (m === 'DELETE') { if (a === 'posts' && Object.values(store.find('posts', b)?.results ?? {}).some((r) => r.state === 'sending')) throw new Oops(409, 'It is being sent right now.'); return { ok: store.remove(a, b) }; }
      const v = await body(req);
      if (b && !/^[\w-]{1,64}$/.test(b)) throw new Oops(400, 'Bad id.');
      return store.atomic(() => { if (a === 'posts') v.results = (b && store.find('posts', b)?.results) || {}; return store.save(a, v, b || undefined); }); // what was sent is recorded by the server only
    }
    if (head === 'posts' && m === 'POST' && b === 'send') {
      const { platforms } = await body(req); const p = need('posts', a);
      const only = (Array.isArray(platforms) ? platforms : p.platforms).filter((k) => p.platforms.includes(k) && social[k]);
      if (!only.length) throw new Oops(400, 'Connect one of this post’s platforms first.');
      const job = send(a, only); await Promise.race([job, new Promise((r) => setTimeout(r, 1500))]); return store.find('posts', a);
    }
    if (head === 'posts' && m === 'POST' && b === 'mark') {
      const { platform, url: link } = await body(req);
      return store.atomic(() => { const p = need('posts', a); if (!p.platforms.includes(platform)) throw new Oops(400, 'That platform isn’t on this post.'); if (p.results[platform]?.state === 'sending') throw new Oops(409, 'It is being sent right now.'); const results = { ...p.results, [platform]: { state: 'posted', url: link, at: Date.now() } }; return store.save('posts', { ...p, results, stage: p.platforms.every((k) => results[k]?.state === 'posted') ? 'posted' : p.stage }, a); });
    }
    if (head === 'media' && m === 'POST') {
      const ext = MEDIA[(req.headers['content-type'] ?? '').split(';')[0]]; if (!ext) throw new Oops(415, 'Use a JPG photo, or an MP4 or MOV video.');
      const name = randomBytes(16).toString('hex') + ext, path = join(mediaDir, name); let size = 0;
      try { await pipeline(req, new Transform({ transform(c, _e, cb) { size += c.length; cb(size > maxMedia ? new Oops(413, 'That file is too big.') : null, c); } }), createWriteStream(path, { mode: 0o600, flags: 'wx' })); } catch (e) { try { unlinkSync(path); } catch { /* never written */ } throw e; }
      if (!size) { unlinkSync(path); throw new Oops(400, 'That file is empty.'); }
      return { media: `/media/${name}`, size };
    }
    if (head === 'accounts' && main.includes(a)) {
      if (m === 'DELETE') { store.dropAccount(a); return state(); }
      if (a === 'youtube') throw new Oops(400, 'Connect YouTube with the button.');
      store.saveAccount(a, await social[a].connect(await body(req))); return state();
    }
    if (head === 'refresh' && m === 'POST') {
      const errors = {}; const d = localNow(tz()).today;
      await Promise.all(main.map(async (k) => { const acc = store.account(k); if (!acc) return; try { store.saveStat(k, d, await social[k].stats(acc)); } catch (e) { errors[k] = e.message; } }));
      return { ...state(), errors };
    }
    if (head === 'ai' && m === 'POST' && Object.hasOwn(tasks, a)) {
      if (!ask) throw new Oops(503, 'The AI isn’t set up yet. Add LLM_API_KEY and LLM_MODEL, then restart Offcam.');
      aiCalls = aiCalls.filter((t) => t > Date.now() - 60_000); if (aiCalls.length >= 20) throw new Oops(429, 'That is a lot at once. Give it a minute.'); aiCalls.push(Date.now());
      const b2 = await body(req); const args = store.all();
      try { return { result: await tasks[a](b2, args, today(req)) }; } catch (e) { throw e instanceof Oops ? e : new Oops(502, e.message); }
    }
    throw new Oops(404, 'Not found.');
  }

  const callback = (req) => `${publicUrl || `http://${req.headers.host}`}/connect/youtube/callback`;
  async function handle(req, res) {
    const url = new URL(req.url, 'http://x'), path = url.pathname;
    const headers = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': CSP };
    const reply = (status, type, content, more = {}) => { res.writeHead(status, { ...headers, 'content-type': type, 'cache-control': 'no-store', ...more }); res.end(content); };
    try {
      // Without a password, only answer to this machine's own names, so no website can reach in.
      const host = (req.headers.host ?? '').replace(/:\d+$/, '');
      if (!password && !LOCAL.has(host)) throw new Oops(403, 'Set OFFCAM_PASSWORD to open Offcam from another address.');
      if (path.startsWith('/api/')) { const { cookie: c, ...out } = await api(req, url); return reply(200, 'application/json', JSON.stringify(out), c ? { 'set-cookie': c } : {}); }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new Oops(405, 'Not allowed.');
      if (mediaName(path)) {
        const m = await media(path), range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ''), from = range ? +range[1] : 0, to = range && range[2] ? Math.min(+range[2], m.size - 1) : m.size - 1;
        if (from > to) throw new Oops(416, 'Bad range.');
        res.writeHead(range ? 206 : 200, { ...headers, 'content-security-policy': "default-src 'none'", 'content-type': m.type, 'content-length': to - from + 1, 'accept-ranges': 'bytes', ...(range ? { 'content-range': `bytes ${from}-${to}/${m.size}` } : {}) });
        return req.method === 'HEAD' ? res.end() : pipeline(createReadStream(m.path, { start: from, end: to }), res).catch(() => {});
      }
      if (path.startsWith('/@')) {
        const d = store.all(); if (!d.profile.publicPage || path.slice(2).toLowerCase() !== d.profile.handle.toLowerCase() || !d.profile.handle) throw new Oops(404, 'There is no page here.');
        return reply(200, TYPES['.html'], kitHtml(d, state().stats));
      }
      if (path.startsWith('/connect/youtube')) {
        if (!signedIn(req)) throw new Oops(401, 'Sign in first.');
        if (!social.youtube.ready) throw new Oops(503, 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first.');
        const make = (n) => createHmac('sha256', signKey).update(`yt:${n}`).digest('base64url');
        const jar = /(?:^|;\s*)offcam_yt=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
        if (path === '/connect/youtube') { const n = randomBytes(16).toString('hex'); return reply(302, 'text/plain', '', { location: social.youtube.consentUrl(callback(req), make(n)), 'set-cookie': `offcam_yt=${n}; Path=/connect; HttpOnly; SameSite=Lax; Max-Age=600${publicUrl ? '; Secure' : ''}` }); }
        if (!jar || !same(url.searchParams.get('state') ?? '', make(jar))) throw new Oops(400, 'That sign-in expired. Go back and try again.');
        if (!url.searchParams.get('code')) return reply(302, 'text/plain', '', { location: '/#channels' });
        store.saveAccount('youtube', await social.youtube.connect({ code: url.searchParams.get('code'), redirect: callback(req) }));
        return reply(302, 'text/plain', '', { location: '/#channels' });
      }
      const file = path === '/' ? 'web/index.html' : /^\/(shared|web)\/[\w.-]+$/.test(path) && !path.includes('..') ? path.slice(1) : null;
      if (!file || !TYPES[extname(file)] || !existsSync(join(ROOT, file))) throw new Oops(404, 'Not found.');
      let content = await readFile(join(ROOT, file)); return reply(200, TYPES[extname(file)], content, { 'cache-control': 'no-cache' });
    } catch (e) {
      if (res.headersSent) return res.destroy();
      const known = e instanceof Oops || e.name === 'SocialError';
      if (!known) console.error(e);
      const status = e.status ?? (known ? 502 : 500), message = known ? e.message : 'Something went wrong inside Offcam.';
      if (path.startsWith('/api/')) reply(status, 'application/json', JSON.stringify({ error: message })); else reply(status, 'text/plain; charset=utf-8', message);
    }
  }

  function tick(at = new Date()) {
    const here = localNow(tz(), at); const jobs = duePosts(store, social, here, addDays(here.today, -1)).map((p) => send(p.id, p.platforms.filter((k) => social[k])));
    return Promise.all(jobs);
  }
  return { server: createServer(handle), store, tick, idle: () => Promise.all([...working]) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1', port = Number(process.env.PORT || 4600);
  if (!['127.0.0.1', 'localhost', '::1'].includes(host) && (process.env.OFFCAM_PASSWORD ?? '').length < 10) { console.error('Offcam is about to be reachable by others. Set OFFCAM_PASSWORD to at least 10 characters first.'); process.exit(1); }
  let app; try { app = createApp(); } catch (e) { console.error(e.message); process.exit(1); }
  app.server.listen(port, host, () => console.log(`Offcam is running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
  const timer = setInterval(() => app.tick().catch((e) => console.error('timer:', e.message)), 20_000);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { clearInterval(timer); app.server.close(); await app.idle(); process.exit(0); });
}
