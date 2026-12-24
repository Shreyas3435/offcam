import { DEAL_STAGES, PLATFORMS, STAGES, TASK_KINDS } from '../shared/model.js';
import { addDays, afford, attention, daysBetween, dealMoney, load, money, payState } from '../shared/sums.js';
import { cash, compact, invoiceHtml, kitHtml } from '../shared/page.js';
import { login, memoryStore, openStore, saveFile, today } from './store.js';
import { example } from './example.js';

const $ = (id) => document.getElementById(id);
/** h('button.go', {onclick}, 'Save'): text always goes in as text, never as markup. */
function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div'); if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) { if (v === undefined || v === false || v === null) continue; if (k.startsWith('on')) el[k] = v; else if (k in el && !k.startsWith('aria') && k !== 'list') el[k] = v; else el.setAttribute(k, v); }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false && x !== '')); return el;
}
let store, real, tab = 'today', found = null, busyWith = '', draftText = '';
const D = () => store.data, cur = () => D().profile.currency, m$ = (n) => cash(n, cur());
const TABS = { today: 'Today', content: 'Content', deals: 'Deals', money: 'Money', channels: 'Channels', you: 'You' };
const STAGE_NAMES = { idea: 'Ideas', script: 'To script', shoot: 'To shoot', edit: 'To edit', ready: 'Ready to post', posted: 'Posted' };
const DEAL_NAMES = { new: 'Waiting for your reply', talking: 'Talking', agreed: 'Agreed, work to do', delivered: 'Delivered', paid: 'Paid', lost: 'Didn’t happen' };
const when = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => (d ? new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z')) : 'No date');
const near = (d) => { const n = daysBetween(today(), d); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : when(d); };
let toastTimer; const toast = (t) => { $('toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($('toast').textContent = ''), 4500); };
/** Runs something slow with its button disabled, and says plainly if it failed. */
async function run(btn, label, fn) { const was = btn?.textContent; if (btn) { btn.disabled = true; if (label) btn.textContent = label; } try { return await fn(); } catch (e) { toast(e.message); return undefined; } finally { if (btn) { btn.disabled = false; btn.textContent = was; } } }
const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Copied'); return true; } catch { toast('Copying is blocked here. Select the text instead.'); return false; } };

/* ---------- frame ---------- */
function draw() {
  $('nav').replaceChildren(...Object.entries(TABS).map(([k, n]) => h('a', { href: `#${k}`, 'aria-current': k === tab ? 'page' : undefined }, n)));
  $('title').textContent = tab === 'today' ? when(today(), { weekday: 'long', day: 'numeric', month: 'long' }) : { content: 'What you’re making', deals: 'Brands and who owes you', money: 'What you can spend', channels: 'Your numbers, in one place', you: 'You, on paper' }[tab];
  const lead = $('lead'); if (tab !== 'today') lead.replaceChildren(); else if (!lead.firstChild) lead.replaceChildren(askBox());
  $('view').replaceChildren(...[store.example && h('div.panel', {}, h('p', {}, 'This is an invented creator, so you can look around. Nothing here is saved.'), h('div.row', {}, h('button.go', { onclick: () => { store = real; found = null; draw(); } }, 'Start with my own'))), ...views[tab]()].filter(Boolean));
}
function route() { const k = location.hash.slice(1); tab = TABS[k] ? k : 'today'; if (store) { draw(); scrollTo(0, 0); } }
const section = (title, more, ...kids) => h('section', {}, h('div.row.between', {}, h('h2', {}, title), more), ...kids);

/* ---------- the box ---------- */
function askBox() {
  const box = h('textarea', { id: 'paste', value: draftText, 'aria-label': 'Paste or type anything', placeholder: 'Paste a brand’s message, an idea, something you bought, or ask a question', maxLength: 12000, oninput: (e) => { draftText = e.target.value; } });
  const go = h('button.go', {}, 'Sort it out');
  const act = () => run(go, 'Reading', async () => { const text = box.value.trim(); if (!text) { box.focus(); throw new Error('Paste or type something first.'); } found = { ...(await store.ai('capture', { text })), on: new Set() }; found.items.forEach((_, i) => found.on.add(i)); box.value = draftText = ''; draw(); $('found')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
  go.onclick = act; box.onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) act(); };
  const tries = ['Hi! We’d love 2 reels and a story for our new kettle, ₹35,000, live by the 10th. We’ll need full usage rights. Payment in 60 days. Interested?', 'Bought a mic for 4500 yesterday', 'Can I afford a 60k camera?'];
  return h('div.stack', {}, h('div', { id: 'ask' }, box, h('div.row.between', {}, h('span', { style: 'color:#33443a;font-size:15px' }, 'You approve everything before it’s added'), go)), h('div.row.tries', {}, h('span', { style: 'font-size:15px' }, 'Try:'), tries.map((t) => h('button', { type: 'button', onclick: () => { box.value = draftText = t; box.focus(); } }, t.length > 44 ? 'a brand’s message' : t))));
}
function describe({ collection: c, value: v }) {
  if (c === 'deals') { const m = dealMoney(v); return ['Brand deal', `${v.brand}: ${v.fee ? m$(v.fee) : v.barter ? `products worth ${m$(v.barter)}` : 'no fee given'}`, [v.deliverables.map((d) => d.text).join(', '), v.due && `live by ${when(v.due)}`, v.fee && `about ${m$(m.bank)} reaches you after ${v.tds}% TDS`, `paid ${v.payDays} days after the invoice`].filter(Boolean).join(', '), v.flags]; }
  if (c === 'posts') return ['Content idea', v.title, [v.idea, v.platforms.map((k) => PLATFORMS[k].name).join(', '), v.date && when(v.date)].filter(Boolean).join(' '), []];
  if (c === 'tasks') return ['To do', v.title, `${v.date ? near(v.date) : 'No date'}${v.time ? ` at ${v.time}` : ''}, ${v.hours} h`, []];
  return [v.type === 'in' ? 'Money in' : 'Money out', `${m$(v.amount)}: ${v.what}`, `${v.category}, ${when(v.date)}`, []];
}
function foundPanel() {
  if (!found) return null; const f = found;
  const add = h('button.go', {}, f.items.length === 1 ? 'Add it' : 'Add these');
  add.onclick = () => run(add, 'Adding', async () => { const list = f.items.filter((_, i) => f.on.has(i)); for (const it of list) { await store.save(it.collection, it.value); f.items = f.items.filter((x) => x !== it); f.on = new Set(f.items.keys()); } f.added = true; if (!f.draft) found = null; draw(); toast(`Added ${list.length}`); });
  return h('section.panel', { id: 'found' }, f.reply && h('p.say', {}, f.reply),
    f.items.map((it, i) => { const [kind, title, sub, flags] = describe(it); return h('label.prop', {}, h('input', { type: 'checkbox', checked: f.on.has(i), onchange: (e) => { if (e.target.checked) f.on.add(i); else f.on.delete(i); add.disabled = !f.on.size; } }), h('div', {}, h('span.sub', {}, kind), h('b', {}, title), h('span.sub', {}, sub), flags.map((x) => h('p.flag', {}, `Watch out: ${x}`)))); }),
    f.draft && h('div.stack', {}, h('h3', {}, 'A reply you could send'), h('div.draft', {}, f.draft)),
    h('div.row', {}, f.items.length ? add : null, f.draft && h('button', { onclick: () => copy(f.draft) }, 'Copy the reply'), h('button.plain', { onclick: () => { found = null; draw(); } }, f.items.length ? 'Discard' : 'Close')));
}

/* ---------- views ---------- */
const openers = { deals: (id) => dealSheet(D().deals.find((d) => d.id === id)), posts: (id) => postSheet(D().posts.find((p) => p.id === id)) };
const tick = (t) => h('label', { className: t.done ? 'done' : '' }, h('input', { type: 'checkbox', checked: t.done, onchange: async (e) => { const el = e.target; try { await store.save('tasks', { ...t, done: el.checked }, t.id); } catch (x) { toast(x.message); } draw(); } }), h('button.open', { type: 'button', onclick: (e) => { e.preventDefault(); taskSheet(t); } }, `${t.time ? `${t.time} ` : ''}${t.title}`, h('span.sub', {}, t.kind === 'life' ? 'Your own time' : `${t.hours} h`)));
const views = {
  today() {
    const d = D(), t = today(), need = attention(d, t), week = load(d.tasks, d.profile, t), late = d.tasks.filter((x) => !x.done && x.date && x.date < t), someday = d.tasks.filter((x) => !x.done && !x.date);
    const empty = !d.posts.length && !d.deals.length && !d.money.length && !d.tasks.length;
    if (empty && !found) return [h('section', {}, h('h2', {}, 'Start with whatever is on your mind'), h('p', { style: 'max-width:60ch' }, 'Paste the last message a brand sent you, or type an idea you keep putting off. Offcam sorts it into your plan, your deals or your money, and you say yes or no.'), h('div.row', {}, h('button.go', { onclick: () => $('paste').focus() }, 'Paste something'), h('button', { onclick: () => { const x = example(t); store = memoryStore(x); store.example = true; store.ai = async (k, a) => { const keep = real.data; try { return await exampleAi(k, a, x); } finally { real.data = keep; } }; draw(); } }, 'Look around first'), h('a.btn', { href: '#you' }, 'Tell it about you')))];
    const plan = h('button', {}, 'Plan my week'); plan.onclick = () => run(plan, 'Planning', async () => weekSheet(await store.ai('plan')));
    return [foundPanel(), h('div.cols', {}, h('div', {}, section('This week', h('div.row', {}, plan, h('button', { onclick: () => taskSheet({ date: t, hours: 1, kind: 'admin' }) }, 'Add a task')),
      h('div', {}, late.length ? h('div.day', {}, h('div.warn', {}, 'Left over'), h('div', {}, late.map(tick))) : null,
        week.map((w) => { const mine = d.tasks.filter((x) => x.date === w.date).sort((a, b) => (a.time || '99').localeCompare(b.time || '99')), posts = d.posts.filter((p) => p.date === w.date && p.stage !== 'posted'); if (!mine.length && !posts.length && w.date !== t) return null;
          return h('div.day', {}, h('div', {}, near(w.date), h('span.sub', {}, w.works ? `${w.hours} of ${w.room} h` : 'Day off'), w.works || w.hours ? h('div', { className: `meter${w.over ? ' over' : ''}`, role: 'img', 'aria-label': `${w.hours} of ${w.room} hours booked` }, h('i', { style: `width:${Math.min(100, w.room ? (w.hours / w.room) * 100 : 100)}%` })) : null),
            h('div', {}, w.over ? h('p.flag', {}, `${Math.round((w.hours - w.room) * 10) / 10} h more than you said you can do. Move something.`) : null, posts.map((p) => h('div.tick', {}, h('span.dot.soft'), h('button.open', { onclick: () => postSheet(p) }, `${p.time ? `${p.time} ` : ''}Goes out: ${p.title}`, h('span.sub', {}, `${p.platforms.map((k) => PLATFORMS[k].name).join(', ') || 'No platform yet'}, ${STAGE_NAMES[p.stage].toLowerCase()}`)))), mine.map(tick), !mine.length && !posts.length ? h('p.quiet', {}, 'Nothing booked.') : null)); }),
        someday.length ? h('div.day', {}, h('div', {}, 'No date'), h('div', {}, someday.map(tick))) : null))),
      h('div', {}, section('Needs you', null, need.length ? h('ul.list', {}, need.slice(0, 7).map((n) => h('li', {}, h('span.dot'), h('button.open.grow', { onclick: () => openers[n.kind](n.id) }, n.text)))) : h('p.quiet', {}, 'Nothing is waiting on you.')), moneyShort()))];
  },
  content() {
    const d = D(), btn = h('button', {}, 'Give me ideas'); btn.onclick = () => run(btn, 'Thinking', async () => ideasSheet(await store.ai('ideas', { topic: '' })));
    const groups = [...STAGES].reverse().filter((s) => s !== 'posted').concat('posted').map((s) => [s, d.posts.filter((p) => p.stage === s).sort((a, b) => (s === 'posted' ? b.date.localeCompare(a.date) : (a.date || '9').localeCompare(b.date || '9')))]).filter(([, l]) => l.length);
    return [h('div.row', {}, h('button.go', { onclick: () => postSheet({ title: '', stage: 'idea', platforms: [] }) }, 'New piece'), btn), ...(groups.length ? groups.map(([s, l]) => section(STAGE_NAMES[s], null, h('ul.list', {}, l.map((p) => h('li', {}, h('button.open.grow', { onclick: () => postSheet(p) }, p.title, h('span.sub', {}, [p.platforms.map((k) => PLATFORMS[k].name).join(', ') || 'No platform yet', p.sponsored && 'paid partnership', Object.values(p.results).some((r) => r.state === 'failed') && 'something didn’t go out'].filter(Boolean).join(', '))), h('span.quiet', {}, p.date ? near(p.date) : '')))))) : [h('p.quiet', {}, 'Nothing here yet. Add a piece, or ask for ideas.')])];
  },
  deals() {
    const d = D(), t = today(), m = money(d, t);
    return [h('div.figs', {}, h('div.main', {}, h('b', {}, m$(m.coming)), 'still to come from agreed work'), h('div', { className: m.lateTotal ? 'warn' : '' }, h('b', {}, m$(m.lateTotal)), m.lateTotal ? 'is late' : 'late')), h('div.row', {}, h('button.go', { onclick: () => dealSheet({ brand: '', stage: 'new', tds: d.profile.tds, payDays: 30, deliverables: [], flags: [] }) }, 'New deal'), h('span.quiet', {}, 'Or paste the brand’s message on Today.')),
      ...DEAL_STAGES.map((s) => [s, d.deals.filter((x) => x.stage === s)]).filter(([, l]) => l.length).map(([s, l]) => section(DEAL_NAMES[s], null, h('ul.list', {}, l.map((x) => { const p = payState(x, t); return h('li', {}, p.state === 'late' ? h('span.dot') : null, h('button.open.grow', { onclick: () => dealSheet(x) }, x.brand, h('span.sub', {}, [x.deliverables.map((i) => i.text).join(', '), p.state === 'late' ? `${p.late} days late` : p.state === 'waiting' ? `payment due ${when(p.due)}` : p.state === 'invoice' ? 'invoice not sent' : x.due && s !== 'paid' ? `work due ${when(x.due)}` : '', x.flags.length && ['new', 'talking'].includes(s) && `${x.flags.length} thing${x.flags.length > 1 ? 's' : ''} to watch`].filter(Boolean).join(', '))), h('span.amt', {}, x.fee ? m$(x.fee) : x.barter ? 'Products' : '')); }))))];
  },
  money() {
    const d = D(), m = money(d, today()), top = m.categories[0]?.[1] || 1, out = h('div', { role: 'status' }), price = h('input', { id: 'price', type: 'number', min: 1, inputMode: 'decimal', placeholder: '60000' });
    const check = () => { const p = Number(price.value); if (!(p > 0)) return price.focus(); const a = afford(p, m); out.replaceChildren(h('p.say', {}, h('b', {}, { yes: 'Yes. ', wait: 'You can, but it would leave you short. ', no: 'Not yet. ' }[a.verdict]), a.after < 0 ? `You’d be ${m$(-a.after)} short after setting tax aside.` : `You’d have ${m$(a.after)} left${a.runway !== null ? `, about ${a.runway} months of spending` : ''}.`, a.months ? ` At your usual pace it’s comfortable in about ${a.months} month${a.months > 1 ? 's' : ''}.` : '')); };
    return [h('div.figs', {}, h('div.main', {}, h('b', {}, m$(m.free)), 'free to use'), h('div', {}, h('b', {}, m$(m.setAside)), `kept aside for tax at ${d.profile.taxRate}%`), h('div', {}, h('b', {}, m.runway === null ? 'Not sure yet' : `${m.runway} months`), 'before it runs out, at your usual spending'), h('div', {}, h('b', {}, m$(m.coming)), 'expected from brands')),
      h('div.cols', {}, h('div', {}, section('This month', h('div.row', {}, h('button.go', { onclick: () => moneySheet({ type: 'out', date: today(), business: true }) }, 'Add money in or out')), h('div.figs', {}, h('div', {}, h('b', {}, m$(m.got)), 'in'), h('div', {}, h('b', {}, m$(m.spent)), 'out')), m.categories.map(([k, v]) => h('div.barrow', {}, h('span', {}, k), h('i', { style: `width:${(v / top) * 100}%` }), h('span.amt', {}, m$(v))))),
        section('Everything', null, d.money.length ? h('ul.list', {}, [...d.money].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60).map((r) => h('li', {}, h('button.open.grow', { onclick: () => moneySheet(r) }, r.what, h('span.sub', {}, `${when(r.date)}, ${r.category}${r.business ? '' : ', personal'}`)), h('span.amt', {}, `${r.type === 'in' ? '+' : '−'}${m$(r.amount)}`)))) : h('p.quiet', {}, 'Nothing recorded yet. Tell the box on Today what you spent.'))),
        h('div', {}, h('section.panel', {}, h('h2', {}, 'Can I afford it?'), h('label.field', { htmlFor: 'price' }, `Price in ${cur()}`), h('form.row', { onsubmit: (e) => { e.preventDefault(); check(); } }, h('div', { style: 'flex:1' }, price), h('button.go', {}, 'Check')), out, h('p.hint', {}, 'Counts what’s in the bank less tax set aside. It ignores money brands haven’t paid yet. This is a budget, not tax or investment advice.'))))];
  },
  channels() {
    const d = D(), known = Object.entries(d.stats ?? {}), total = known.reduce((s, [, x]) => s + (x.followers || 0), 0);
    const ref = h('button.go', {}, 'Refresh'); ref.onclick = () => run(ref, 'Asking each platform', async () => { const e = Object.values(await store.refresh()); draw(); toast(e.length ? e.join(' ') : 'Up to date'); });
    const out = [];
    if (known.length) out.push(h('div.figs', {}, h('div.main', {}, h('b', {}, compact(total)), 'followers in total'), known.map(([k, s]) => h('div', {}, h('b', {}, compact(s.followers)), `${PLATFORMS[k]?.name ?? k}${s.gained ? `, ${s.gained > 0 ? '+' : ''}${compact(s.gained)} in 30 days` : ''}`))));
    const posts = known.flatMap(([k, s]) => (s.recent ?? []).map((r) => ({ k, ...r }))).sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
    if (posts.length) out.push(section('Latest posts', null, h('ul.list', {}, posts.slice(0, 12).map((r) => h('li', {}, h('a.grow', { href: /^https:/.test(r.url) ? r.url : undefined, target: '_blank', rel: 'noopener' }, r.title, h('span.sub', {}, PLATFORMS[r.k]?.name ?? r.k)), h('span.quiet', {}, [r.views !== undefined && `${compact(r.views)} views`, `${compact(r.likes ?? 0)} likes`, `${compact(r.comments ?? 0)} comments`].filter(Boolean).join(', ')))))));
    if (store.mode === 'server') { if (d.accounts.some((a) => a.label)) out.unshift(h('div.row', {}, ref)); out.push(section('Connections', null, h('ul.list', {}, d.accounts.map((a) => h('li', {}, h('div.grow', {}, h('b', {}, a.name), h('span.sub', {}, a.label ? `Connected as ${a.label}` : { instagram: 'Posts photos and reels, and reads your numbers', youtube: a.ready ? 'Uploads videos, and reads your numbers' : 'Needs a Google client ID first. See the setup guide.', telegram: 'Posts to your channel' }[a.platform])), a.label ? h('button', { onclick: (e) => run(e.target, 'Removing', async () => { await store.disconnect(a.platform); draw(); }) }, 'Disconnect') : a.platform === 'youtube' ? (a.ready ? h('a.btn', { href: '/connect/youtube' }, 'Connect') : null) : h('button', { onclick: () => connectSheet(a.platform) }, 'Connect')))))); }
    else if (!store.example) out.push(section('Connections', null, h('p', { style: 'max-width:62ch' }, 'In this view Offcam writes the text for every platform, then you copy it and open the app. To post straight to Instagram, YouTube and Telegram and to see your numbers here, run Offcam’s own server from its GitHub repository.')));
    return out;
  },
  you() { return [profileForm()]; },
};
async function exampleAi(k, a, data) { const s = real; if (s.mode === 'server') throw new Error('The AI works on your own workspace. Press “Start with my own” first.'); const old = {}; for (const key of ['profile', 'posts', 'tasks', 'deals', 'money']) { old[key] = s.data[key]; s.data[key] = data[key]; } try { return await s.ai(k, a); } finally { Object.assign(s.data, old); } }
function moneyShort() { const m = money(D(), today()); return section('Money', h('a', { href: '#money' }, 'See all'), h('div.figs', {}, h('div', {}, h('b', {}, m$(m.free)), 'free to use'), h('div', { className: m.lateTotal ? 'warn' : '' }, h('b', {}, m$(m.lateTotal || m.coming)), m.lateTotal ? 'late from brands' : 'expected from brands'))); }

/* ---------- sheets ---------- */
let trigger;
function sheet(title, ...kids) { const s = $('sheet'); if (!s.open) trigger = document.activeElement; s.replaceChildren(h('div.in', {}, h('header', {}, h('h2', { id: 'sheettitle' }, title), h('button.plain', { onclick: close }, 'Close')), ...kids)); if (!s.open) s.showModal(); s.scrollTop = 0; }
const close = () => { $('sheet').close(); }; $('sheet').onclose = () => { $('sheet').replaceChildren(); draw(); trigger?.isConnected && trigger.focus(); };
const field = (label, el, hint) => h('label', {}, label, hint && h('span.hint', {}, hint), el);
const input = (name, value = '', props = {}) => h('input', { name, value: value ?? '', ...props });
const select = (name, value, options) => { const s = h('select', { name }, options.map(([v, n]) => h('option', { value: v }, n))); s.value = value; return s; };
const check = (name, label, on) => h('label.check', {}, h('input', { type: 'checkbox', name, checked: on }), label);
const values = (form) => { const v = Object.fromEntries(new FormData(form)); for (const c of form.querySelectorAll('input[type=checkbox][name]')) v[c.name] = c.checked; return v; };
function remover(c, id, what) { let sure = false; const b = h('button.plain.warn', { type: 'button' }, `Delete ${what}`); b.onclick = () => { if (!sure) { sure = true; b.textContent = 'Press again to delete it for good'; setTimeout(() => { sure = false; b.textContent = `Delete ${what}`; }, 4000); return; } run(b, 'Deleting', async () => { await store.remove(c, id); close(); }); }; return b; }

function simpleForm(collection, it, title, fields) {
  const form = h('form.form', {}, ...fields, h('div.row.between', {}, h('button.go', {}, 'Save'), it.id ? remover(collection, it.id, 'this') : null));
  form.onsubmit = (e) => { e.preventDefault(); run(form.querySelector('.go'), 'Saving', async () => { await store.save(collection, { ...it, ...values(form) }, it.id); close(); }); };
  sheet(title, form);
}
const taskSheet = (t) => simpleForm('tasks', t, t.id ? 'Task' : 'New task', [field('What', input('title', t.title, { required: true, maxLength: 160 })), h('div.two', {}, field('Day', input('date', t.date, { type: 'date' })), field('Time', input('time', t.time, { type: 'time' })), field('Hours', input('hours', t.hours ?? 1, { type: 'number', min: 0, max: 16, step: 0.25 })), field('Kind', select('kind', t.kind ?? 'admin', TASK_KINDS.map((k) => [k, { life: 'My own life', deal: 'Brand deal', admin: 'Admin' }[k] ?? k[0].toUpperCase() + k.slice(1)]))))]);
const moneySheet = (r) => simpleForm('money', r, r.id ? 'Money' : 'Money in or out', [h('div.two', {}, field('Direction', select('type', r.type, [['out', 'I spent'], ['in', 'I received']])), field(`Amount in ${cur()}`, input('amount', r.amount, { type: 'number', min: 0.01, step: 'any', required: true }))), field('What for', input('what', r.what, { required: true, maxLength: 160 })), h('div.two', {}, field('Category', select('category', r.category ?? 'Other', [...new Set(['Gear', 'Software', 'Travel', 'Props', 'Food', 'Team', 'Ads', 'Brand deal', 'Platform payout', 'Other', r.category].filter(Boolean))].map((c) => [c, c]))), field('Date', input('date', r.date, { type: 'date', required: true }))), check('business', 'This is for work, so count it for tax', r.business !== false)]);

function ideasSheet(list) { sheet('Five ideas', h('div', {}, list.map((p) => { const b = h('button', {}, 'Keep'); b.onclick = () => run(b, 'Saving', async () => { await store.save('posts', p); setTimeout(() => { b.textContent = 'Kept'; b.disabled = true; }); }); return h('div.item', {}, h('div.grow', {}, h('b', {}, p.title), h('span.sub', {}, p.idea)), b); }))); }
function weekSheet({ placed, unplaced, note }) {
  const on = new Set(placed.keys()), add = h('button.go', {}, 'Add these to my week'); add.onclick = () => run(add, 'Adding', async () => { for (const [i, t] of placed.entries()) if (on.has(i)) { await store.save('tasks', t); on.delete(i); } close(); toast('Your week is set'); });
  sheet('Your week', note && h('p.say', {}, note), placed.length ? h('div', {}, placed.map((t, i) => h('label.item', {}, h('input', { type: 'checkbox', checked: true, onchange: (e) => (e.target.checked ? on.add(i) : on.delete(i)) }), h('span.grow', {}, h('b', {}, t.title), h('span.sub', {}, `${near(t.date)}, ${t.hours} h${t.by && t.date > t.by ? ', after its deadline' : ''}`))))) : null,
    unplaced.length ? h('div.panel', {}, h('h3', {}, 'Doesn’t fit in the hours you have'), unplaced.map((t) => h('p', {}, `${t.title}, ${t.hours} h${t.by ? `, needed by ${when(t.by)}` : ''}`)), h('p.quiet', {}, 'Move a date, drop something, or say no to the next thing.')) : null, placed.length ? h('div.row', {}, add) : null);
}

function postSheet(p0) {
  let p = { versions: {}, results: {}, platforms: [], ...p0 };
  const form = h('form.form'), vers = h('div.stack'), chips = h('div.chips', { role: 'group', 'aria-label': 'Platforms' });
  const read = () => { p = { ...p, ...values(form) }; for (const v of vers.querySelectorAll('[data-k]')) p.versions[v.dataset.k] = { title: v.querySelector('[data-t]')?.value ?? '', text: v.querySelector('textarea').value }; };
  const save = async () => { read(); p = await store.save('posts', p, p.id); return p; };
  const drawChips = () => chips.replaceChildren(...Object.entries(PLATFORMS).map(([k, x]) => h('button', { type: 'button', 'aria-pressed': String(p.platforms.includes(k)), onclick: () => { read(); p.platforms = p.platforms.includes(k) ? p.platforms.filter((y) => y !== k) : [...p.platforms, k]; drawChips(); drawVers(); } }, x.name)));
  const linked = (k) => D().accounts?.find((a) => a.platform === (k === 'shorts' ? 'youtube' : k))?.label;
  function drawVers() {
    vers.replaceChildren(...p.platforms.map((k) => {
      const x = PLATFORMS[k], v = p.versions[k] ?? {}, r = p.results[k], left = h('span.hint'), area = h('textarea', { value: v.text ?? '', 'aria-label': `${x.name} text` });
      const count = () => { const n = x.text - area.value.length; left.textContent = n < 0 ? `${-n} characters too long` : `${n} left`; left.className = n < 0 ? 'flag' : 'hint'; }; area.oninput = count; count();
      const title = x.title ? h('input', { value: v.title ?? '', maxLength: x.title, 'data-t': '1', placeholder: 'Title', 'aria-label': `${x.name} title` }) : null;
      const status = r?.state === 'posted' ? h('p', {}, 'Posted. ', r.url ? h('a', { href: r.url, target: '_blank', rel: 'noopener' }, 'See it') : null) : r?.state === 'sending' ? h('p.quiet', {}, 'Sending now. You can close this.') : r?.state === 'failed' ? h('p.flag', {}, r.error || 'It didn’t go out.') : null;
      const send = linked(k) && r?.state !== 'posted' && r?.state !== 'sending' ? h('button.go', { type: 'button' }, r?.state === 'failed' ? 'Try again' : `Post to ${x.name} now`) : null;
      if (send) send.onclick = () => run(send, 'Sending', async () => { await save(); p = await store.send(p.id, [k]); drawVers(); watch(); });
      const done = p.id && r?.state !== 'posted' && r?.state !== 'sending' ? h('button.plain', { type: 'button' }, 'I’ve posted it') : null; if (done) done.onclick = () => run(done, 'Saving', async () => { await save(); p = await store.mark(p.id, k, ''); drawVers(); });
      return h('div.ver', { 'data-k': k }, h('div.row.between', {}, h('h3', {}, x.name), left), title, area, status, h('div.row', {}, send, h('button', { type: 'button', onclick: () => copy([title?.value, area.value].filter(Boolean).join('\n\n')) }, 'Copy'), h('a.btn', { href: x.open, target: '_blank', rel: 'noopener' }, `Open ${x.name}`), done));
    }));
  }
  let watching; function watch() { clearTimeout(watching); if (!Object.values(p.results).some((r) => r.state === 'sending') || !store.reload) return; watching = setTimeout(async () => { try { await store.reload(); } catch { /* next time */ } const fresh = D().posts.find((x) => x.id === p.id); if (!fresh || !vers.isConnected) return; read(); p.results = fresh.results; p.stage = fresh.stage; drawVers(); watch(); }, 3000); }
  const scr = h('textarea', { name: 'script', value: p.script ?? '', style: 'min-height:140px' });
  const writeScript = h('button', { type: 'button' }, 'Write a script'); writeScript.onclick = () => run(writeScript, 'Writing', async () => { await save(); scr.value = await store.ai('script', { id: p.id }); await save(); });
  const writeAll = h('button.go', { type: 'button' }, 'Write it for each platform'); writeAll.onclick = () => run(writeAll, 'Writing', async () => { if (!p.platforms.length) throw new Error('Pick at least one platform first.'); await save(); p.versions = { ...p.versions, ...(await store.ai('versions', { id: p.id })) }; p = await store.save('posts', p, p.id); drawVers(); });
  const media = h('p.hint', {}, p.media ? 'File added.' : 'JPG photo, or MP4 or MOV video.'), file = h('input', { type: 'file', accept: 'image/jpeg,video/mp4,video/quicktime' });
  file.onchange = () => { const f = file.files[0]; if (f) { media.textContent = 'Uploading'; store.upload(f).then((r) => { p.media = r.media; media.textContent = `${f.name} added.`; }, (e) => { media.textContent = e.message; }); } };
  const auto = store.mode === 'server';
  form.append(field('Title', input('title', p.title, { required: true, maxLength: 160 })), field('The idea', h('textarea', { name: 'idea', value: p.idea ?? '' })), h('div.two', {}, field('Stage', select('stage', p.stage, STAGES.map((s) => [s, STAGE_NAMES[s]]))), field('Goes out', input('date', p.date, { type: 'date' })), field('At', input('time', p.time, { type: 'time' }))), check('sponsored', 'A brand is paying for this', p.sponsored),
    h('div.field', {}, 'Where', chips), field('Script', scr), h('div.row', {}, writeScript, writeAll), auto && h('div.field', {}, 'Photo or video', file, media), vers, auto && check('auto', 'Post it by itself at that time, on the platforms I’ve connected, once it’s marked ready', p.auto),
    h('div.row.between', {}, h('button.go', {}, 'Save'), p.id ? remover('posts', p.id, 'this piece') : null));
  form.onsubmit = (e) => { e.preventDefault(); run(form.lastChild.firstChild, 'Saving', async () => { await save(); close(); }); };
  drawChips(); drawVers(); sheet(p.id ? 'Piece of content' : 'New piece', form); watch();
}

function dealSheet(x0) {
  let x = { deliverables: [], flags: [], ...x0 }; const t = today(), form = h('form.form'), facts = h('div'), list = h('div'), out = h('div.stack');
  const read = () => { const v = values(form); const more = v.more?.trim(); delete v.more; x = { ...x, ...v, deliverables: x.deliverables }; if (more) x.deliverables = [...x.deliverables, ...more.split('\n').map((s) => ({ text: s.trim(), done: false })).filter((d) => d.text)]; };
  const save = async (extra = {}) => { read(); x = await store.save('deals', { ...x, ...extra }, x.id); return x; };
  const drawList = () => list.replaceChildren(...x.deliverables.map((d, i) => h('div.tick', {}, h('input', { type: 'checkbox', checked: d.done, 'aria-label': d.text, onchange: (e) => { x.deliverables[i] = { ...d, done: e.target.checked }; drawList(); } }), h('span', { className: `grow ${d.done ? 'done' : ''}` }, d.text), h('button.plain', { type: 'button', 'aria-label': `Remove ${d.text}`, onclick: () => { x.deliverables.splice(i, 1); drawList(); } }, 'Remove'))));
  function drawFacts() {
    const m = dealMoney(x), p = payState(x, t), kids = [];
    if (x.fee) kids.push(h('div.figs', {}, h('div', {}, h('b', {}, m$(m.invoice)), m.gst ? 'on the invoice, with GST' : 'on the invoice'), h('div', {}, h('b', {}, m$(m.bank)), m.held ? `reaches you, ${m$(m.held)} held as TDS` : 'reaches you')));
    if (p.state === 'late') kids.push(h('p.flag', {}, `${p.late} days late. It was due ${when(p.due)}.`)); if (p.state === 'waiting') kids.push(h('p', {}, `Payment is due ${when(p.due)}.`));
    if (x.flags.length) kids.push(...x.flags.map((f) => h('p.flag', {}, `Watch out: ${f}`)));
    const acts = [];
    if (x.id && x.fee && ['agreed', 'delivered'].includes(x.stage)) {
      const inv = h('button', { type: 'button', className: x.invoicedOn ? '' : 'go' }, x.invoicedOn ? 'Get the invoice again' : 'Make the invoice');
      inv.onclick = () => run(inv, 'Making it', async () => { const n = 1 + Math.max(0, ...D().deals.map((d) => Number(/-(\d+)$/.exec(d.invoiceNo)?.[1] ?? 0))); await save(x.invoicedOn ? {} : { invoicedOn: t, invoiceNo: x.invoiceNo || `${t.slice(0, 4)}-${String(n).padStart(2, '0')}`, stage: x.deliverables.every((d) => d.done) ? 'delivered' : x.stage }); await saveFile(`Invoice ${x.invoiceNo}.html`, invoiceHtml(x, D().profile, t)); dealSheet(x); toast('Invoice saved. Open it and print to PDF.'); }); acts.push(inv);
      if (x.invoicedOn) { const paid = h('button.go', { type: 'button' }, 'They paid'); paid.onclick = () => run(paid, 'Saving', async () => { await save({ stage: 'paid', paidOn: t }); if (!D().money.some((r) => r.dealId === x.id && r.type === 'in')) await store.save('money', { type: 'in', amount: dealMoney(x).bank, what: x.brand, category: 'Brand deal', date: t, dealId: x.id, business: true }); close(); toast(`${m$(dealMoney(x).bank)} added to your money`); }); acts.push(paid); }
      if (['late', 'waiting'].includes(p.state)) { const c = h('button', { type: 'button' }, 'Write a reminder'); c.onclick = () => run(c, 'Writing', async () => { await save(); const text = await store.ai('chase', { id: x.id }); out.replaceChildren(h('div.draft', {}, text), h('div.row', {}, h('button', { type: 'button', onclick: () => copy(text) }, 'Copy it'))); }); acts.push(c); }
    }
    facts.replaceChildren(h('div.stack', {}, kids, acts.length ? h('div.row', {}, acts) : null, out));
  }
  form.append(facts, field('Brand', input('brand', x.brand, { required: true, maxLength: 120 })), field('Who you talk to', input('contact', x.contact)), h('div.two', {}, field('Stage', select('stage', x.stage, DEAL_STAGES.map((s) => [s, DEAL_NAMES[s]]))), field('Work due', input('due', x.due, { type: 'date' })), field(`Fee in ${cur()}`, input('fee', x.fee || '', { type: 'number', min: 0, step: 'any' })), field('Free products worth', input('barter', x.barter || '', { type: 'number', min: 0, step: 'any' })), field('Days to pay after invoice', input('payDays', x.payDays ?? 30, { type: 'number', min: 0, max: 365 })), field('TDS they hold back, %', input('tds', x.tds ?? 0, { type: 'number', min: 0, max: 40, step: 'any' }))), check('gst', 'I’m GST registered, add 18%', x.gst),
    h('div.field', {}, 'What you promised', list), field('Add more, one per line', h('textarea', { name: 'more', style: 'min-height:60px' })), field('Notes', h('textarea', { name: 'notes', value: x.notes ?? '' })), h('div.row.between', {}, h('button.go', {}, 'Save'), x.id ? remover('deals', x.id, 'this deal') : null));
  form.onsubmit = (e) => { e.preventDefault(); run(form.lastChild.firstChild, 'Saving', async () => { await save(); close(); }); };
  drawFacts(); drawList(); sheet(x.brand || 'New deal', form);
}

function connectSheet(k) {
  const ig = k === 'instagram', form = h('form.form', {}, h('p', {}, ig ? 'You need a Business or Creator account and a free Meta developer app. The setup guide in the README walks through it. Paste the access token it gives you.' : 'Make a bot with @BotFather in Telegram, then add it to your channel as an admin.'), field(ig ? 'Access token' : 'Bot token', input('token', '', { type: 'password', required: true, autocomplete: 'off' })), ig ? null : field('Channel', input('chat', '', { placeholder: '@mychannel', required: true })), h('div.row', {}, h('button.go', {}, 'Connect')));
  form.onsubmit = (e) => { e.preventDefault(); run(form.querySelector('.go'), 'Checking', async () => { await store.connect(k, values(form)); close(); toast('Connected'); }); }; sheet(`Connect ${PLATFORMS[k].name}`, form);
}

function profileForm() {
  const p = D().profile, form = h('form.form'), frame = h('iframe.kit', { title: 'Your page for brands', sandbox: '' }), show = () => { frame.srcdoc = kitHtml(D(), D().stats); };
  const pairs = (list, a, b) => list.map((r) => `${r[a]}: ${r[b]}`).join('\n'), parse = (t, a, b) => String(t).split('\n').map((l) => { const i = l.indexOf(':'); return i < 0 ? { [a]: l.trim() } : { [a]: l.slice(0, i).trim(), [b]: l.slice(i + 1).trim() }; }).filter((r) => r[a]);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; let work = [...p.workDays]; const dayRow = h('div.chips', { role: 'group', 'aria-label': 'Working days' }); const drawDays = () => dayRow.replaceChildren(...days.map((n, i) => h('button', { type: 'button', 'aria-pressed': String(work.includes(i)), onclick: () => { work = work.includes(i) ? work.filter((x) => x !== i) : [...work, i]; drawDays(); } }, n))); drawDays();
  const srv = store.mode === 'server';
  form.append(h('h2', {}, 'What Offcam should know'), h('div.two', {}, field('Name', input('name', p.name)), field('Email for brands', input('email', p.email, { type: 'email' }))), field('What you make', input('niche', p.niche, { placeholder: 'cooking in small kitchens' })), field('How you sound', h('textarea', { name: 'voice', value: p.voice, placeholder: 'dry, warm, never shouts', style: 'min-height:60px' }), 'Everything the AI writes follows this.'), h('div.two', {}, field('Hours you can work a day', input('hoursPerDay', p.hoursPerDay, { type: 'number', min: 0.5, max: 16, step: 0.5 })), field('Currency', input('currency', p.currency, { maxLength: 3, pattern: '[A-Z]{3}' })), field('In the bank when you started', input('savings', p.savings || '', { type: 'number', min: 0, step: 'any' })), field('Set aside for tax, %', input('taxRate', p.taxRate, { type: 'number', min: 0, max: 60 })), field('Usual TDS on deals, %', input('tds', p.tds, { type: 'number', min: 0, max: 40, step: 'any' }))), h('div.field', {}, 'Days you work', dayRow),
    h('h2', {}, 'Your page for brands'), field('About you', h('textarea', { name: 'bio', value: p.bio })), field('Who watches', h('textarea', { name: 'audience', value: p.audience, style: 'min-height:60px' })), field('Links, one per line', h('textarea', { name: 'links', value: pairs(p.links, 'name', 'url'), placeholder: 'Instagram: https://instagram.com/you' })), field('Rates, one per line', h('textarea', { name: 'rates', value: pairs(p.rates, 'what', 'price'), placeholder: 'Instagram reel: 18000' })),
    srv && h('div.two', {}, field('Page address', input('handle', p.handle, { placeholder: 'yourname' }), 'It will be at /@yourname'), check('publicPage', 'Let anyone with the address see it', p.publicPage)), h('h2', {}, 'On your invoices'), field('Your address and tax numbers', h('textarea', { name: 'billing', value: p.billing })), field('How to pay you', h('textarea', { name: 'payTo', value: p.payTo })), h('div.row', {}, h('button.go', {}, 'Save')));
  form.onsubmit = (e) => { e.preventDefault(); const v = values(form); run(form.querySelector('.go'), 'Saving', async () => { const old = new Map(p.links.map((l) => [l.name, l.followers])); await store.saveProfile({ ...D().profile, ...v, workDays: work, links: parse(v.links, 'name', 'url').map((l) => ({ ...l, followers: old.get(l.name) })), rates: parse(v.rates, 'what', 'price') }); draw(); toast('Saved'); }); };
  const get = h('button', {}, 'Download the page'); get.onclick = () => run(get, 'Making it', () => saveFile('Media kit.html', kitHtml(D(), D().stats))); show();
  return h('div.cols', {}, h('div', {}, form), h('div', {}, section('What brands see', get, frame, srv && D().features.password && h('div.row', {}, h('button.plain', { onclick: async () => { await store.logout(); location.reload(); } }, 'Sign out')))));
}

/* ---------- start ---------- */
function signIn() { const f = h('form.form', { style: 'max-width:360px' }, field('Password', input('password', '', { type: 'password', required: true, autocomplete: 'current-password' })), h('div.row', {}, h('button.go', {}, 'Open Offcam'))); f.onsubmit = (e) => { e.preventDefault(); run(f.querySelector('.go'), 'Checking', async () => { await login(values(f).password); await start(); }); }; $('title').textContent = 'Welcome back'; $('view').replaceChildren(f); }
async function start() {
  try { store = real = await openStore(() => { if (store === real && !$('sheet').open && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) draw(); }); route(); }
  catch (e) { if (e.status === 401) return signIn(); $('title').textContent = 'Offcam couldn’t open'; $('view').replaceChildren(h('p.say', {}, e.message), h('div.row', {}, h('button.go', { onclick: start }, 'Try again'))); }
}
addEventListener('hashchange', route);
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ draftText })); const boot = (d) => { draftText = d?.draftText ?? ''; start(); };
if (hot?.ready) hot.ready(boot); else boot(hot?.data);
