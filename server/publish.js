// Sends a post out, one platform at a time, and never the same one twice.
import { PLATFORMS } from '../shared/model.js';

const accountFor = (social, k) => social[k]?.same ?? k;
export function canSend(store, social, platform) { return Boolean(social[platform] && store.account(accountFor(social, platform))); }

export async function publish({ store, social, media, now = Date.now }, id, only) {
  const post = store.find('posts', id);
  if (!post) throw new Error('That post no longer exists.');
  const wanted = post.platforms.filter((k) => (!only || only.includes(k)) && canSend(store, social, k));
  for (const k of wanted) {
    // Claim it inside a transaction: a second click or the timer finds it taken.
    const mine = store.atomic(() => {
      const p = store.find('posts', id), r = p?.results[k];
      if (!p || r?.state === 'posted' || r?.state === 'sending') return null;
      if (!p.versions[k]?.text) { store.save('posts', { ...p, results: { ...p.results, [k]: { state: 'failed', error: `There is no ${PLATFORMS[k].name} text yet.`, at: now() } } }, id); return null; }
      return store.save('posts', { ...p, results: { ...p.results, [k]: { state: 'sending', at: now() } } }, id);
    });
    if (!mine) continue;
    let result;
    try {
      const name = accountFor(social, k); let account = store.account(name);
      if (social[k].renew) { const fresh = await social[k].renew(account, now()).catch(() => null); if (fresh) { store.saveAccount(name, fresh); account = fresh; } }
      result = { state: 'posted', url: await social[k].post(account, mine, mine.versions[k], await media(mine.media)), at: now() };
    } catch (e) { result = { state: 'failed', error: e.message, at: now() }; }
    store.atomic(() => {
      const p = store.find('posts', id); if (!p) return;
      const results = { ...p.results, [k]: result };
      const all = p.platforms.every((x) => results[x]?.state === 'posted');
      store.save('posts', { ...p, results, stage: all ? 'posted' : p.stage }, id);
    });
  }
  return store.find('posts', id);
}

/** Local date and time in the owner's time zone. */
export function localNow(tz, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map((x) => [x.type, x.value]));
  return { today: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Posts that are ready, on automatic, due, and not yet tried. Only from the last day, so an old backlog never goes out at once. */
export function duePosts(store, social, { today, time }, yesterday) {
  return store.list('posts').filter((p) => p.auto && p.stage === 'ready' && p.time && (p.date === today ? p.time <= time : p.date === yesterday && p.time > time)
    && p.platforms.some((k) => canSend(store, social, k) && !p.results[k]));
}
