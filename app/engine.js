/* 連線流程：放寬搜尋 → 抓掛單 → 排相似度。transport(url, opts) 由外層提供 */
(function (root) {
const Core = typeof require !== 'undefined' && typeof module !== 'undefined' ? require('./core.js') : root.Core;
const HOST = 'https://pathofexile.tw';
function limiter(rules) { const hits = []; return async (note) => { for (;;) { const now = Date.now(); let wait = 0;
  for (const [n, s] of rules) { const rec = hits.filter(t => now - t < s * 1000); if (rec.length >= n) wait = Math.max(wait, rec[rec.length - n] + s * 1000 - now + 150); }
  if (!wait) { hits.push(now); return; } note && note(Math.ceil(wait / 1000)); await new Promise(r => setTimeout(r, Math.min(wait, 1000))); } }; }
const sGate = limiter([[4, 10], [13, 60], [27, 300]]), fGate = limiter([[8, 4], [13, 12], [45, 300]]);
const xGate = limiter([[4, 15], [9, 90], [27, 300]]);
async function listings(id, ctx) {
  const out = [];
  await xGate(s => ctx.wait && ctx.wait(s));
  const j = await ctx.transport(`${HOST}/api/trade2/exchange/poe2/${encodeURIComponent(ctx.league)}`, { method: 'POST', body: JSON.stringify({ query: { status: { option: 'any' }, have: id === 'divine' ? ['exalted', 'chaos'] : ['divine', 'exalted', 'chaos'].filter(x => x !== id), want: [id] }, sort: { have: 'asc' }, engine: 'new' }) });
  for (const x of Object.values(j.result || {})) for (const o of x.listing.offers || []) { const u = o.exchange.amount / o.item.amount, r = ctx.rates[o.exchange.currency]; out.push({ unit: +u.toPrecision(4), cur: ctx.names[o.exchange.currency] || o.exchange.currency, stock: o.item.stock, at: x.listing.indexed, div: r ? u * r : null }); }
  return out.sort((a, b) => (a.div ?? 1e9) - (b.div ?? 1e9)).slice(0, 10);
}
function rank(it, all, ctx) {
  const { rates, names, idx } = ctx;
  const rows = all.map(x => { const p = x.listing.price, s = Core.similarity(it, x.item, idx); return { id: x.id, pct: s.pct, full: s.full, rows: s.rows, props: s.props, craft: s.craft, list: s.list, amount: p.amount, cur: p.currency, curName: names[p.currency] || p.currency,
    div: rates[p.currency] ? p.amount * rates[p.currency] : null, name: x.item.name, base: x.item.baseType || x.item.typeLine, seller: x.listing.account.name, at: x.listing.indexed }; });
  rows.sort((a, b) => b.full - a.full || b.pct - a.pct || (a.div ?? 1e9) - (b.div ?? 1e9));
  const by = {}, uniq = rows.filter(r => (by[r.seller] = (by[r.seller] || 0) + 1) <= 3);
  return { top: uniq.slice(0, 10), est: Core.estimate(uniq) };
}
async function run(it, ctx) {
  const { transport, league, note } = ctx, pool = ctx.pool || new Map(), cache = ctx.cache || new Map(), mine = new Set(), steps = []; let lastId = null, hit = 0;
  const alive = () => { if (ctx.dead && ctx.dead()) throw Object.assign(new Error('stale'), { stale: true }); };
  for (const st of Core.plan(it)) {
    note(`搜尋中：${st.label}`); const body = JSON.stringify(st.q), old = cache.get(body); let r = old && Date.now() - old.at < 18e4 ? old.r : null;
    if (!r) { await sGate(s => { alive(); note(`市集限制查詢次數，等 ${s} 秒…`); }); alive(); const url = `${HOST}/api/trade2/search/poe2/${encodeURIComponent(league)}`;
      try { r = await transport(url, { method: 'POST', body }); }
      catch (e) { if (!e.complex) throw e; // 還是太複雜：拿掉數值上限和護甲條件再試一次
        const q = JSON.parse(body); delete q.query.filters.equipment_filters; for (const g of q.query.stats) for (const f of g.filters) if (f.value) delete f.value.max;
        await sGate(() => alive()); alive(); r = await transport(url, { method: 'POST', body: JSON.stringify(q) }); } cache.set(body, { at: Date.now(), r }); alive(); }
    steps.push(`${st.label}：${r.total} 件`); if (r.result.length) lastId = r.id;
    const want = r.result.slice(0, 20); want.forEach(x => mine.add(x)); const ids = want.filter(x => !pool.has(x));
    for (let i = 0; i < ids.length; i += 10) {
      await fGate(s => { alive(); note(`市集限制查詢次數，等 ${s} 秒…`); }); note('讀取掛單…');
      const f = await transport(`${HOST}/api/trade2/fetch/${ids.slice(i, i + 10).join(',')}?query=${r.id}&realm=poe2`, {});
      for (const x of f.result) if (x && x.listing && x.listing.price) pool.set(x.id, x); alive();
    }
    hit += want.length; if (hit >= 10) break;
  }
  return { ...rank(it, [...pool.values()].filter(x => mine.has(x.id)), ctx), steps, url: lastId ? `${HOST}/trade2/search/poe2/${encodeURIComponent(league)}/${lastId}` : null };
}
const api = { run, rank, listings, HOST, sGate, fGate }; if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(typeof window !== 'undefined' ? window : globalThis);
