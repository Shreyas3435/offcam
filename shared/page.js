// The two documents Offcam makes: a public page brands can look at, and an invoice.
import { dealMoney } from './sums.js';
import { httpsUrl, PLATFORMS } from './model.js';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const cash = (n, cur) => { try { return new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en', { style: 'currency', currency: cur, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n); } catch { return `${cur} ${n}`; } };
export const compact = (n) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const shell = (title, css, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>*{box-sizing:border-box}body{margin:0;font:17px/1.5 Archivo,"Helvetica Neue",Arial,sans-serif;color:#101510;background:#fff}h1,h2,p{margin:0}a{color:inherit}${css}</style></head><body>${body}</body></html>`;

/** Followers come from connected accounts when there are any, else from what the creator typed. */
export function kitHtml(data, stats = {}) {
  const p = data.profile;
  const links = p.links.map((l) => { const s = Object.entries(stats).find(([k]) => l.name.toLowerCase().includes(k)); return { ...l, followers: s?.[1]?.followers ?? l.followers }; });
  const work = data.posts.filter((x) => x.stage === 'posted').map((x) => ({ title: x.title, sponsored: x.sponsored, links: Object.entries(x.results).filter(([, r]) => r.state === 'posted' && httpsUrl(r.url)).map(([k, r]) => [PLATFORMS[k].name, r.url]) })).filter((x) => x.links.length).slice(-8).reverse();
  const brands = [...new Set(data.deals.filter((d) => ['delivered', 'paid'].includes(d.stage)).map((d) => d.brand))].slice(0, 12);
  return shell(`${p.name || 'Creator'}: work with me`, `
main{max-width:860px;margin:auto;padding:0 24px 64px}header{background:#00b140;color:#04140a;padding:72px 24px 40px}header>div{max-width:812px;margin:auto}h1{font-size:clamp(40px,9vw,84px);line-height:.95;font-weight:800;letter-spacing:-.02em}header p{font-size:20px;max-width:34em;margin-top:18px}
.reach{display:flex;flex-wrap:wrap;gap:20px 44px;padding:28px 0;border-bottom:2px solid}.reach a{text-decoration:none}.reach b{display:block;font-size:34px;line-height:1.1}section{padding-top:36px}h2{font-size:22px;margin-bottom:10px}li,.rate{padding:10px 0;border-bottom:1px solid #cfd6cf}ul{list-style:none;padding:0;margin:0}.rate{display:flex;justify-content:space-between;gap:20px}.mail{display:inline-block;margin-top:36px;background:#04140a;color:#fff;padding:14px 22px;border-radius:8px;text-decoration:none;font-weight:700}`,
  `<header><div><h1>${esc(p.name || 'Your name')}</h1><p>${esc(p.bio || p.niche)}</p></div></header><main>
${links.length ? `<div class="reach">${links.map((l) => `<a href="${esc(l.url)}" rel="noopener"><b>${l.followers ? compact(l.followers) : 'See it'}</b>${esc(l.name)}</a>`).join('')}</div>` : ''}
${p.audience ? `<section><h2>Who watches</h2><p>${esc(p.audience)}</p></section>` : ''}
${work.length ? `<section><h2>Recent work</h2><ul>${work.map((w) => `<li>${esc(w.title)}${w.sponsored ? ' (paid partnership)' : ''}: ${w.links.map(([n, u]) => `<a href="${esc(u)}" rel="noopener">${esc(n)}</a>`).join(', ')}</li>`).join('')}</ul></section>` : ''}
${brands.length ? `<section><h2>Brands I’ve worked with</h2><p>${brands.map(esc).join(', ')}</p></section>` : ''}
${p.rates.length ? `<section><h2>Rates</h2>${p.rates.map((r) => `<div class="rate"><span>${esc(r.what)}</span><b>${r.price ? `from ${esc(cash(r.price, p.currency))}` : 'Ask me'}</b></div>`).join('')}</section>` : ''}
${p.email ? `<a class="mail" href="mailto:${esc(p.email)}">Email ${esc(p.email)}</a>` : ''}</main>`);
}

export function invoiceHtml(deal, profile, today) {
  const m = dealMoney(deal), c = (n) => esc(cash(n, profile.currency)), lines = (s) => esc(s).replaceAll('\n', '<br>');
  return shell(`Invoice ${deal.invoiceNo}`, `main{max-width:760px;margin:auto;padding:48px 24px}h1{font-size:40px;margin-bottom:28px}.two{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-bottom:28px}table{width:100%;border-collapse:collapse}td,th{padding:10px 0;border-bottom:1px solid #cfd6cf;text-align:left;vertical-align:top}td:last-child,th:last-child{text-align:right;white-space:nowrap}.total td{font-weight:800;font-size:20px;border-bottom:3px solid}.small{color:#4c574e;font-size:15px;margin-top:24px}@media print{main{padding:0}}`,
  `<main><h1>Invoice</h1><div class="two"><p><b>${esc(profile.name)}</b><br>${lines(profile.billing)}${profile.email ? `<br>${esc(profile.email)}` : ''}</p><p>Invoice number: <b>${esc(deal.invoiceNo)}</b><br>Date: ${esc(deal.invoicedOn || today)}<br>Payment due within ${deal.payDays} days<br><br>To: <b>${esc(deal.brand)}</b>${deal.contact ? `<br>${esc(deal.contact)}` : ''}</p></div>
<table><tr><th>Work</th><th>Amount</th></tr><tr><td>${deal.deliverables.map((d) => esc(d.text)).join('<br>') || 'Content creation'}</td><td>${c(m.fee)}</td></tr>${m.gst ? `<tr><td>GST at 18%</td><td>${c(m.gst)}</td></tr>` : ''}<tr class="total"><td>Total</td><td>${c(m.invoice)}</td></tr></table>
${m.held ? `<p class="small">If tax is deducted at source at ${deal.tds}%, that is ${c(m.held)}, leaving ${c(m.bank)} to pay. Please send the TDS certificate.</p>` : ''}${profile.payTo ? `<p class="small"><b>Pay to</b><br>${lines(profile.payTo)}</p>` : ''}</main>`);
}
