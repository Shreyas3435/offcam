// Every number Offcam shows is worked out here. The AI is given these results; it never does the arithmetic.
const DAY = 86_400_000;
const utc = (d) => Date.parse(d + 'T00:00:00Z');
export const addDays = (d, n) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
export const weekday = (d) => new Date(utc(d)).getUTCDay();
const round = (n) => Math.round(n * 100) / 100;

/** What a deal is worth on the invoice, and what reaches the bank after tax is held back. */
export function dealMoney(deal) {
  const gst = deal.gst ? round(deal.fee * 0.18) : 0, held = round((deal.fee * deal.tds) / 100);
  return { fee: deal.fee, gst, invoice: round(deal.fee + gst), held, bank: round(deal.fee + gst - held) };
}
export function payState(deal, today) {
  if (deal.stage === 'paid') return { state: 'paid', due: '', late: 0 };
  if (!deal.fee || !['agreed', 'delivered'].includes(deal.stage)) return { state: 'none', due: '', late: 0 };
  const due = deal.invoicedOn ? addDays(deal.invoicedOn, deal.payDays) : '';
  if (!due) return { state: deal.stage === 'delivered' ? 'invoice' : 'working', due, late: 0 };
  const late = daysBetween(due, today);
  return { state: late > 0 ? 'late' : 'waiting', due, late: Math.max(0, late) };
}

export function money({ money: rows, deals, profile }, today) {
  const month = today.slice(0, 7), inMonth = (r) => r.date.startsWith(month);
  const sum = (list) => round(list.reduce((s, r) => s + r.amount, 0));
  const biz = rows.filter((r) => r.business);
  const got = sum(rows.filter((r) => r.type === 'in' && inMonth(r))), spent = sum(rows.filter((r) => r.type === 'out' && inMonth(r)));
  const allIn = sum(rows.filter((r) => r.type === 'in')), allOut = sum(rows.filter((r) => r.type === 'out'));
  const cash = round(profile.savings + allIn - allOut);

  // Average monthly spending over the last 3 full months that have any records, or this month if none do.
  const past = [1, 2, 3].map((k) => { const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 - k, 1)).toISOString().slice(0, 7); return rows.filter((r) => r.date.startsWith(d)); }).filter((l) => l.length);
  const monthlySpend = past.length ? round(sum(past.flat().filter((r) => r.type === 'out')) / past.length) : spent;
  const monthlyIn = past.length ? round(sum(past.flat().filter((r) => r.type === 'in')) / past.length) : got;

  const open = deals.map((d) => ({ deal: d, ...payState(d, today), ...dealMoney(d) })).filter((d) => !['none', 'paid'].includes(d.state));
  const total = (list) => round(list.reduce((s, d) => s + d.bank, 0));
  const year = +today.slice(5, 7) >= 4 ? today.slice(0, 4) : String(+today.slice(0, 4) - 1);
  const fy = biz.filter((r) => r.date >= `${year}-04-01`);
  const yearProfit = round(sum(fy.filter((r) => r.type === 'in')) - sum(fy.filter((r) => r.type === 'out')));
  const heldThisYear = round(deals.filter((d) => d.paidOn >= `${year}-04-01`).reduce((s, d) => s + dealMoney(d).held, 0));
  const setAside = Math.max(0, round((yearProfit + heldThisYear) * profile.taxRate / 100 - heldThisYear));
  const categories = {}; for (const r of rows) if (r.type === 'out' && inMonth(r)) categories[r.category] = round((categories[r.category] ?? 0) + r.amount);
  return { month, got, spent, left: round(got - spent), cash, free: round(cash - setAside), setAside, yearProfit, heldThisYear, monthlySpend, monthlyIn,
    runway: monthlySpend > 0 ? Math.max(0, Math.round((cash - setAside) / monthlySpend * 10) / 10) : null,
    coming: total(open), late: open.filter((d) => d.state === 'late'), lateTotal: total(open.filter((d) => d.state === 'late')), open,
    categories: Object.entries(categories).sort((a, b) => b[1] - a[1]) };
}

/** Can you buy it, judged only by what stays in the bank. */
export function afford(price, m) {
  const after = round(m.free - price), runway = m.monthlySpend > 0 ? Math.round(after / m.monthlySpend * 10) / 10 : null;
  const saved = round(m.monthlyIn - m.monthlySpend);
  const target = 3 * m.monthlySpend, short = round(target + price - m.free);
  const verdict = after < 0 ? 'no' : runway !== null && runway < 3 ? 'wait' : 'yes';
  return { price, after, runway, verdict, saved, months: verdict !== 'yes' && saved > 0 ? Math.ceil(short / saved) : null };
}

/** Hours booked per day against what the person said they can work. */
export function load(tasks, profile, from, days = 7) {
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i), mine = tasks.filter((t) => t.date === date && !t.done);
    const hours = round(mine.filter((t) => t.kind !== 'life').reduce((s, t) => s + t.hours, 0)), works = profile.workDays.includes(weekday(date));
    const room = works ? profile.hoursPerDay : 0;
    return { date, hours, room, over: hours > room, works };
  });
}

/** Moves anything that doesn't fit to the next day with room, but never past its deadline. */
export function fitWeek(proposed, existing, profile, from) {
  const used = {}; for (const t of existing) if (!t.done && t.date && t.kind !== 'life') used[t.date] = (used[t.date] ?? 0) + t.hours;
  const room = (d) => (profile.workDays.includes(weekday(d)) ? profile.hoursPerDay - (used[d] ?? 0) : 0);
  const placed = [], unplaced = [];
  for (const t of [...proposed].sort((a, b) => (a.by || '9999').localeCompare(b.by || '9999') || (a.date || '9999').localeCompare(b.date || '9999'))) {
    const start = t.date >= from ? t.date : from, end = t.by && t.by >= from ? t.by : addDays(from, 13);
    const options = []; for (let d = start; d <= end; d = addDays(d, 1)) options.push(d);
    for (let d = addDays(start, -1); d >= from; d = addDays(d, -1)) if (d <= end) options.push(d);
    const date = options.find((d) => room(d) >= t.hours);
    if (date) { used[date] = (used[date] ?? 0) + t.hours; placed.push({ ...t, date }); } else unplaced.push(t);
  }
  return { placed: placed.sort((a, b) => a.date.localeCompare(b.date)), unplaced };
}

/** What needs doing now, most urgent first. */
export function attention(data, today) {
  const out = [];
  const add = (weight, kind, id, text, why) => out.push({ weight, kind, id, text, why });
  for (const d of data.deals) {
    const p = payState(d, today);
    if (p.state === 'late') add(100 + p.late, 'deals', d.id, `${d.brand} is ${p.late} day${p.late === 1 ? '' : 's'} late paying`, 'late');
    if (p.state === 'invoice') add(90, 'deals', d.id, `Send ${d.brand} the invoice`, 'invoice');
    if (d.stage === 'new') add(60, 'deals', d.id, `Reply to ${d.brand}`, 'reply');
    if (d.stage === 'agreed' && d.due) { const n = daysBetween(today, d.due); if (n <= 3) add(95 - n, 'deals', d.id, n < 0 ? `${d.brand} work was due ${-n} day${n === -1 ? '' : 's'} ago` : `${d.brand} work is due ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}`, 'due'); }
  }
  for (const p of data.posts) {
    if (p.stage === 'posted') continue;
    const failed = Object.entries(p.results).filter(([, r]) => r.state === 'failed');
    if (failed.length) add(98, 'posts', p.id, `“${p.title}” didn’t go out on ${failed.map(([k]) => PLATFORM_NAMES[k] ?? k).join(', ')}`, 'failed');
    if (p.date && p.date < today) add(80, 'posts', p.id, `“${p.title}” was planned for ${daysBetween(p.date, today)} day${daysBetween(p.date, today) === 1 ? '' : 's'} ago`, 'overdue');
    else if (p.date === today && p.stage === 'ready' && !p.auto) add(85, 'posts', p.id, `Post “${p.title}”${p.time ? ` at ${p.time}` : ' today'}`, 'post');
    else if (p.date && p.stage !== 'ready' && daysBetween(today, p.date) <= 1) add(82, 'posts', p.id, `“${p.title}” goes out ${p.date === today ? 'today' : 'tomorrow'} and is still at ${p.stage}`, 'unready');
  }
  return out.sort((a, b) => b.weight - a.weight);
}
const PLATFORM_NAMES = { instagram: 'Instagram', youtube: 'YouTube', shorts: 'YouTube Shorts', tiktok: 'TikTok', x: 'X', linkedin: 'LinkedIn', telegram: 'Telegram' };
