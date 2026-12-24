import { DatabaseSync } from 'node:sqlite';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clean, cleanProfile, COLLECTIONS, newId } from '../shared/model.js';

export function openStore(dir, secret = process.env.OFFCAM_SECRET) {
  if (dir !== ':memory:') mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'offcam.db'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000;
    CREATE TABLE IF NOT EXISTS docs (collection TEXT, id TEXT, body TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (collection, id)) STRICT;
    CREATE TABLE IF NOT EXISTS kept (key TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS stats (platform TEXT, day TEXT, body TEXT NOT NULL, PRIMARY KEY (platform, day)) STRICT;`);
  if (!secret && dir !== ':memory:') {
    const file = join(dir, 'secret.key');
    if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
    secret = readFileSync(file, 'utf8');
  }
  const key = createHash('sha256').update(secret || randomBytes(32)).digest();
  const lock = (value) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64'); };
  const unlock = (text) => { const b = Buffer.from(text, 'base64'), d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')); };

  const q = {
    all: db.prepare('SELECT id, body FROM docs WHERE collection=? ORDER BY rowid'), one: db.prepare('SELECT body FROM docs WHERE collection=? AND id=?'),
    put: db.prepare('INSERT INTO docs VALUES (?,?,?,?) ON CONFLICT(collection,id) DO UPDATE SET body=excluded.body, updated=excluded.updated'), del: db.prepare('DELETE FROM docs WHERE collection=? AND id=?'),
    get: db.prepare('SELECT body FROM kept WHERE key=?'), keep: db.prepare('INSERT INTO kept VALUES (?,?) ON CONFLICT(key) DO UPDATE SET body=excluded.body'), drop: db.prepare('DELETE FROM kept WHERE key=?'),
    stat: db.prepare('INSERT INTO stats VALUES (?,?,?) ON CONFLICT(platform,day) DO UPDATE SET body=excluded.body'), stats: db.prepare('SELECT platform, day, body FROM stats WHERE day>=? ORDER BY day'),
  };
  const store = {
    list: (c) => q.all.all(c).map((r) => ({ id: r.id, ...JSON.parse(r.body) })),
    find: (c, id) => { const r = q.one.get(c, id); return r ? { id, ...JSON.parse(r.body) } : null; },
    save(c, value, id = newId()) { const body = clean(c, value); q.put.run(c, id, JSON.stringify(body), Date.now()); return { id, ...body }; },
    remove: (c, id) => q.del.run(c, id).changes > 0,
    profile: () => cleanProfile(JSON.parse(q.get.get('profile')?.body ?? '{}')),
    saveProfile(v) { const p = cleanProfile(v); q.keep.run('profile', JSON.stringify(p)); return p; },
    all() { return { profile: store.profile(), ...Object.fromEntries(COLLECTIONS.map((c) => [c, store.list(c)])) }; },
    account: (p) => { const r = q.get.get(`account:${p}`); if (!r) return null; try { return unlock(r.body); } catch { return null; } },
    saveAccount: (p, v) => q.keep.run(`account:${p}`, lock(v)), dropAccount: (p) => q.drop.run(`account:${p}`),
    saveStat: (p, day, v) => q.stat.run(p, day, JSON.stringify(v)), stats: (since) => q.stats.all(since).map((r) => ({ platform: r.platform, day: r.day, ...JSON.parse(r.body) })),
    atomic(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    key, close: () => db.close(),
  };
  return store;
}
