// The shape of everything Offcam stores, and the only door data comes in through.
// Used by the page, the server and the AI step alike.
export const STAGES = ['idea', 'script', 'shoot', 'edit', 'ready', 'posted'];
export const DEAL_STAGES = ['new', 'talking', 'agreed', 'delivered', 'paid', 'lost'];
export const TASK_KINDS = ['script', 'shoot', 'edit', 'post', 'deal', 'admin', 'life'];
export const PLATFORMS = {
  instagram: { name: 'Instagram', title: 0, text: 2200, open: 'https://www.instagram.com/' },
  youtube: { name: 'YouTube', title: 100, text: 5000, open: 'https://studio.youtube.com/' },
  shorts: { name: 'YouTube Shorts', title: 100, text: 5000, open: 'https://studio.youtube.com/' },
  tiktok: { name: 'TikTok', title: 0, text: 2200, open: 'https://www.tiktok.com/upload' },
  x: { name: 'X', title: 0, text: 280, open: 'https://x.com/compose/post' },
  linkedin: { name: 'LinkedIn', title: 0, text: 3000, open: 'https://www.linkedin.com/feed/' },
  telegram: { name: 'Telegram', title: 0, text: 1024, open: 'https://web.telegram.org/' },
};
export const COLLECTIONS = ['posts', 'tasks', 'deals', 'money'];

const str = (v, max = 300) => (v === null || v === undefined ? '' : String(v)).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
const num = (v, lo = 0, hi = 1e12, d = 0) => { const n = typeof v === 'string' ? Number(v.replace(/[^\d.-]/g, '')) : Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const one = (v, list, d) => (list.includes(v) ? v : d);
const list = (v, max = 30) => (Array.isArray(v) ? v.slice(0, max) : []);
export function day(v) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? '')); if (!m) return ''; const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3])); return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3] ? m[0] : ''; }
export const clock = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '') ? v : '');
export const httpsUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' ? u.href.slice(0, 1000) : ''; } catch { return ''; } };
export const newId = () => (globalThis.crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

const shapes = {
  posts: (v) => {
    const versions = {};
    for (const [k, x] of Object.entries(v.versions ?? {})) if (PLATFORMS[k] && x) versions[k] = { title: str(x.title, PLATFORMS[k].title || 0), text: str(x.text, 6000) };
    const results = {};
    for (const [k, x] of Object.entries(v.results ?? {})) if (PLATFORMS[k] && x) results[k] = { state: one(x.state, ['sending', 'posted', 'failed'], 'failed'), url: httpsUrl(x.url), error: str(x.error, 300), at: num(x.at, 0, 1e14) };
    return { title: str(v.title, 160) || 'Untitled', idea: str(v.idea, 2000), stage: one(v.stage, STAGES, 'idea'), platforms: [...new Set(list(v.platforms).filter((p) => PLATFORMS[p]))],
      date: day(v.date), time: clock(v.time), script: str(v.script, 20000), versions, results, dealId: str(v.dealId, 64), media: str(v.media, 1000), auto: v.auto === true, sponsored: v.sponsored === true };
  },
  tasks: (v) => ({ title: str(v.title, 160) || 'Untitled', date: day(v.date), time: clock(v.time), hours: num(v.hours, 0, 16, 1), kind: one(v.kind, TASK_KINDS, 'admin'), done: v.done === true, postId: str(v.postId, 64), dealId: str(v.dealId, 64) }),
  deals: (v) => ({ brand: str(v.brand, 120) || 'Unnamed brand', contact: str(v.contact, 160), stage: one(v.stage, DEAL_STAGES, 'new'), fee: num(v.fee), barter: num(v.barter),
    due: day(v.due), payDays: num(v.payDays, 0, 365, 30), tds: num(v.tds, 0, 40), gst: v.gst === true, invoiceNo: str(v.invoiceNo, 40), invoicedOn: day(v.invoicedOn), paidOn: day(v.paidOn),
    deliverables: list(v.deliverables).map((d) => ({ text: str(typeof d === 'string' ? d : d?.text, 160), done: d?.done === true })).filter((d) => d.text),
    flags: list(v.flags, 10).map((f) => str(f, 240)).filter(Boolean), notes: str(v.notes, 4000) }),
  money: (v) => ({ type: one(v.type, ['in', 'out'], 'out'), amount: num(v.amount), what: str(v.what, 160) || 'Untitled', category: str(v.category, 40) || 'Other', date: day(v.date), dealId: str(v.dealId, 64), business: v.business !== false }),
};

/** Returns a clean record, or null for an unknown collection. */
export const clean = (collection, value) => (Object.hasOwn(shapes, collection) ? shapes[collection](value ?? {}) : null);

export function cleanProfile(v = {}) {
  return { name: str(v.name, 80), handle: str(v.handle, 60).replace(/[^\w.-]/g, ''), niche: str(v.niche, 160), bio: str(v.bio, 600), voice: str(v.voice, 600), audience: str(v.audience, 300),
    currency: /^[A-Z]{3}$/.test(v.currency ?? '') ? v.currency : 'INR', hoursPerDay: num(v.hoursPerDay, 0.5, 16, 4), workDays: Array.isArray(v.workDays) ? [0, 1, 2, 3, 4, 5, 6].filter((d) => v.workDays.map(Number).includes(d)) : [1, 2, 3, 4, 5, 6],
    savings: num(v.savings), taxRate: num(v.taxRate, 0, 60, 20), tds: num(v.tds, 0, 40, 10), email: str(v.email, 160), billing: str(v.billing, 600), payTo: str(v.payTo, 400),
    rates: list(v.rates, 12).map((r) => ({ what: str(r?.what, 80), price: num(r?.price) })).filter((r) => r.what),
    links: list(v.links, 10).map((l) => ({ name: str(l?.name, 40), url: httpsUrl(l?.url), followers: num(l?.followers) })).filter((l) => l.name && l.url), publicPage: v.publicPage === true };
}
