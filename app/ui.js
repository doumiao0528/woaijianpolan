const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const CALM = matchMedia('(prefers-reduced-motion:reduce)').matches, EO = 'cubic-bezier(.2,.8,.2,1)';
const anim = (e, k, o) => { if (CALM || !e.animate) return null; e.getAnimations().filter(a => a.id === 'x').forEach(a => a.cancel()); const a = e.animate(k, { duration: 240, easing: EO, ...o }); a.id = 'x'; return a; };
const rise = (e, d = 0, y = 10) => anim(e, [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'none' }], { delay: d, fill: 'backwards' });
let cur = null, raw = '', off = null, rates = {}, opt = { dim: true, dimSec: 15, dimTo: 45 }, busy = false, seq = 0, deb = 0, shown = null;
const COL = { rare: '#e9d36b', unique: '#d98a4b', magic: '#8fa8ff', normal: '#e8e4da' };
const f = n => n >= 100 ? Math.round(n) : n >= 10 ? +n.toFixed(0) : +n.toFixed(1);
let unit = 'auto', unitV = null; const uv = () => unit === 'auto' ? null : unit === 'divine' ? 1 : rates[unit] || unitV;
const money = d => d == null ? '無法換算' : uv() ? `${d3(d / uv())} ${nm(unit)}` : d >= .95 ? `${f(d)} 神聖石` : d / rates.chaos >= .95 ? `${f(d / rates.chaos)} 混沌石` : `${f(d / rates.exalted)} 崇高石`;
const span = (a, b) => { const x = money(a), y = money(b); if (x === y) return x; const [p, u] = x.split(' '), [q, v] = y.split(' '); return u === v ? `${p}～${q} ${u}` : `${x}～${y}`; };
const ago = t => { const h = (Date.now() - new Date(t)) / 36e5; return h < 1 ? '剛上架' : h < 24 ? `${Math.floor(h)} 小時前` : `${Math.floor(h / 24)} 天前`; };
let toastT = 0; const toast = t => { $('toast').textContent = t; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 2200); };
const note = (t, e) => { $('note').textContent = t || ''; $('note').className = e ? 'err' : ''; if (e) anim($('note'), [{ transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'none' }], { duration: 260 }); };
const setBusy = v => { busy = v; $('load').classList.toggle('on', v); $('pill').classList.toggle('busy', v); wake(); };
/* 閒置半透明 */
let idleT = 0; function wake() { document.body.classList.remove('dim'); document.body.style.opacity = ''; clearTimeout(idleT); if (opt.dim) idleT = setTimeout(() => { if (busy || $('sp').classList.contains('on')) return wake(); document.body.classList.add('dim'); document.body.style.opacity = opt.dimTo / 100; }, opt.dimSec * 1000); }
for (const e of ['mousemove', 'mousedown', 'keydown', 'wheel']) addEventListener(e, wake, { passive: true });

/* ---- 裝備 ---- */
function showItem(v) {
  off = v.mods.map((m, i) => m.on ? -1 : i).filter(i => i >= 0); $('hp').hidden = true; const s = $('it'); s.hidden = false; s.className = 'it'; s.style.setProperty('--c', COL[v.rarity] || '#e8e4da');
  s.innerHTML = `<h2>${esc(v.name)}</h2><div class="sub">${esc(v.base === v.name ? '' : v.base + '　')}${v.ilvl ? '物品等級 ' + v.ilvl : ''}${v.corrupted ? '　已汙染' : ''}</div><div class="mods">${v.mods.map((m, i) => `<label><input type="checkbox" data-i="${i}" ${m.on ? 'checked' : ''}><span class="bx"><svg viewBox="0 0 16 16"><path d="M3 8.500l3.500 3.500L13 4.500"/></svg></span><span class="tt">${esc(m.text)}${m.type === 'implicit' ? '（固定）' : ''}${sb(m.src)}</span></label>`).join('')}</div>${v.work && v.work.length ? `<div class="wk"><b>加工</b>${v.work.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}${v.unknown.length ? `<div class="sub">認不得、沒列入比較：${esc(v.unknown.join('、'))}</div>` : ''}`;
  s.querySelectorAll('input').forEach(c => c.onchange = () => { const i = +c.dataset.i; off = c.checked ? off.filter(x => x !== i) : [...off, i]; changed(); }); rise(s);
}
async function changed() { // 先用手上的掛單立刻重排，停手 0.9 秒後再去市集補查
  const my = ++seq; clearTimeout(deb); setBusy(true); const r = await api.rerank(off); if (my !== seq) return; if (r && r.top.length) { show(r, true); note('先用已抓到的掛單重排，正在補查…'); } deb = setTimeout(() => go(true), 900);
}
const sg = (d, p) => d === 0 ? '相同' : (d > 0 ? '+' : '−') + Math.abs(d) + (p ? '%' : '');
const good = (d, low) => d === 0 ? 'eq' : (d > 0) !== !!low ? 'up' : 'dn';
const sb = s => s ? ` <span class="sb">${esc(s)}</span>` : '', tb = t => t ? ` <span class="tb">${esc(t)}</span>` : '';
const craft = x => { const c = x.craft; if (!c) return ''; return `<span class="wk"><b>加工</b>${c.work.length ? c.work.map(t => `<span${/汙染|腐化|聖化|複製/.test(t) ? ' class="lk"' : ''}>${esc(t)}</span>`).join('') : '<i>看不出來</i>'}${c.free ? `<span class="fr">${esc(c.free)}</span>` : ''}</span>`; };
function extras(x) { return x.list.filter(z => !['implicit', 'rune', 'enchant'].includes(z.type) && !x.rows.some(y => y.got === z.text)); }
function chips(x) {
  const c = [...x.props.map(p => `<span class="${good(p.diff)}">${esc(p.name)} ${sg(p.diff)}</span>`), ...x.rows.filter(y => y.on || /護符欄位/.test(y.text)).map(y => !y.got ? `<span class="dn">沒有${esc(y.name)}</span>` : y.diff === null ? '' : `<span class="${good(y.diff, y.low)}">${esc(y.name)} ${sg(y.diff, y.pct)}</span>`)];
  const n = extras(x).length; if (n) c.push(`<span class="up">多 ${n} 條別的</span>`); return `<span class="chips">${c.join('')}</span>`;
}
const val = (v, p) => v === null || v === undefined ? '有' : `${v}${p ? '%' : ''}`;
function cmp(x) {
  return `<table><tr><th>詞綴</th><th>你的</th><th>它的</th><th>差</th></tr>${x.props.map(p => `<tr><td>${esc(p.name)}</td><td>${p.mine}</td><td>${p.his}</td><td class="${good(p.diff)}">${sg(p.diff)}</td></tr>`).join('')}${x.rows.map(y => `<tr><td>${esc(y.name)}${y.type === 'implicit' ? '（固定）' : ''}${tb(y.tier)}${sb(y.src)}</td><td>${val(y.mine, y.pct)}</td><td>${y.got ? val(y.his, y.pct) : '無'}</td><td class="${y.got ? good(y.diff ?? 0, y.low) : 'dn'}">${y.got ? (y.diff === null ? '相同' : sg(y.diff, y.pct)) : '少這條'}</td></tr>`).join('')}${extras(x).map(z => `<tr><td colspan="3">${esc(z.text)}${tb(z.tier)}${sb(z.src)}</td><td class="up">你沒有</td></tr>`).join('')}</table>`;
}
/* ---- 記號 ---- */
const MK = { star: ['想買', '#ffd45e', 'M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z'], heart: ['最愛', '#ff8fa3', 'M12 20s-7.500-4.600-7.500-10A4.300 4.300 0 0 1 12 7.300 4.300 4.300 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z'], eye: ['觀望', '#8fc7ff', 'M2.500 12S6 5.800 12 5.800 21.500 12 21.500 12 18 18.200 12 18.200 2.500 12 2.500 12zM12 9.300a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400z'], gem: ['撿到寶', '#7df0c8', 'M7 4.500h10l4 5.500-9 10.500L3 10zM3 10h18M12 20.500L8.500 10 12 4.500 15.500 10z'],
  hammer: ['可加工', '#cdb8f5', 'M14 4l6 6-3 3-6-6zM12.500 8.500L4 17l3 3 8.500-8.500'], chat: ['已聯絡', '#8fe6a6', 'M4 5h16v11H10l-5 4v-4H4z'], money: ['太貴', '#ffb067', 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM12 7v10M14.800 9.200c-.6-.8-1.600-1.200-2.800-1.200-1.600 0-2.700.8-2.700 2s1 1.700 2.700 2 2.800.9 2.800 2.100-1.200 2-2.800 2c-1.300 0-2.400-.5-3-1.400'], no: ['不要', '#ff9b8a', 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM6 6l12 12'] };
const mi = k => `<svg class="mi" viewBox="0 0 24 24" aria-hidden="true"><path d="${k ? MK[k][2] : 'M7 4h10v16l-5-4-5 4z'}"/></svg>`;
let marks = { names: {}, list: [] }, mf = ''; const mname = k => marks.names[k] || MK[k][0], mark1 = id => marks.list.find(m => m.id === id && MK[m.k]);
const saveMarks = () => { api.marks(marks); $('mn').textContent = marks.list.length; };
const pickHTML = k => `<div class="pk"><div><div class="pg">${Object.keys(MK).map(i => `<button data-k="${i}" style="--k:${MK[i][1]}" aria-pressed="${i === k}">${mi(i)}<span>${esc(mname(i))}</span></button>`).join('')}${k ? '<button class="cl" data-k="">拿掉記號</button>' : ''}</div></div></div>`;
function paint(e, x) { const m = mark1(x.id), k = m && m.k; e.classList.toggle('has', !!k); e.style.setProperty('--k', k ? MK[k][1] : 'transparent'); const b = e.querySelector('.mb'); b.innerHTML = mi(k); b.title = b.ariaLabel = k ? `記號：${mname(k)}，點一下更換` : '做記號'; e.querySelector('.kn').textContent = k ? ' ' + mname(k) : ''; e.querySelector('.pkw').innerHTML = pickHTML(k);
  e.querySelectorAll('.pg button').forEach(z => z.onclick = ev => { ev.stopPropagation(); setMark(x, z.dataset.k); }); }
function setMark(x, k) { const old = marks.list.find(m => m.id === x.id); marks.list = marks.list.filter(m => m.id !== x.id);
  if (k) marks.list.unshift(old ? { ...old, k } : { id: x.id, k, at: Date.now(), name: x.name, base: x.base, amount: x.amount, cur: x.cur, curName: x.curName, pct: x.pct, mine: cur && cur.item.name, my: cur && { name: cur.item.name, base: cur.item.base, ilvl: cur.item.ilvl, raw, mods: cur.item.mods.map(z => ({ t: z.text, on: z.on, s: z.src })) }, rows: x.rows, props: x.props, list: x.list, craft: x.craft, mods: x.list.filter(z => z.type !== 'rune').map(z => z.text), work: x.craft ? x.craft.work : [] }); saveMarks();
  const e = [...document.querySelectorAll('#ls .row')].find(r => r.dataset.id === x.id); if (e) { e.classList.remove('pick'); setTimeout(() => { paint(e, x); if (k) anim(e.querySelector('.mb'), [{ transform: 'scale(1.5) rotate(-14deg)' }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.34,1.5,.5,1)' }); }, CALM ? 0 : 160); }
  if ($('c2').classList.contains('mv')) drawMarks(); toast(k ? `已標成「${mname(k)}」` : '記號拿掉了'); }
function wire(e, x) { const tg = e.querySelector('.rt0'), fl = () => { const v = e.classList.toggle('open'); tg.setAttribute('aria-expanded', v); }; tg.setAttribute('aria-expanded', e.classList.contains('open')); e.onclick = ev => { if (!ev.target.closest('.pk,.mb')) fl(); }; paint(e, x); e.querySelector('.mb').onclick = ev => { ev.stopPropagation(); document.querySelectorAll('.row.pick').forEach(r => r !== e && r.classList.remove('pick')); e.classList.toggle('pick'); }; }
function drawMarks() { const g = $('mk'), n = k => marks.list.filter(m => m.k === k).length; if (mf && !n(mf)) mf = ''; const l = marks.list.filter(m => MK[m.k] && (!mf || m.k === mf));
  g.innerHTML = marks.list.length ? `<div class="mf"><button data-f="" aria-pressed="${!mf}">全部 ${marks.list.length}</button>${Object.keys(MK).filter(n).map(k => `<button data-f="${k}" aria-pressed="${mf === k}" style="--k:${MK[k][1]}">${mi(k)}${esc(mname(k))} ${n(k)}</button>`).join('')}</div><div class="sub" style="margin-bottom:6px">點一下可以看你當時拿哪件比、差多少。價格是當時的開價，之後可能改價或賣掉。</div><div class="rs"></div>` : '<div class="empty">還沒有記號<br>查價後，點每件裝備右上角的書籤圖示就能標記</div>';
  g.querySelectorAll('.mf button').forEach(b => b.onclick = () => { mf = b.dataset.f; drawMarks(); }); const box = g.querySelector('.rs'); if (!box) return;
  for (const m of l) { const e = document.createElement('div'); e.className = 'row'; e.dataset.id = m.id; e.innerHTML = `<button class="rt0"><span class="hd"><span class="pc lo" style="font-size:13px">${m.pct ? m.pct + '%' : ''}</span><span class="nm">${esc(m.name || m.base)}<span class="kn"></span></span><span class="pr">${f(m.amount)} ${esc(m.curName)}</span><span class="dt">${esc(m.base)}</span><span class="dt r">${ago(m.at).replace('剛上架', '剛剛')}標記</span><span class="ml">${m.mods.map(esc).join('、')}</span>${m.mine ? `<span class="vs"><b>跟這件比</b>${esc(m.mine)}${m.my && m.my.base && m.my.base !== m.mine ? `（${esc(m.my.base)}）` : ''}</span>` : ''}</span></button><button class="mb"></button><div class="pkw"></div>${m.my ? `<div class="ex"><div>${myHTML(m)}</div></div>` : ''}`; wire(e, m); const rq = e.querySelector('.rq'); if (rq) rq.onclick = ev => { ev.stopPropagation(); $('tx').value = m.my.raw; listView(0); go(); }; box.append(e); } }
const myHTML = m => `<div class="my"><div class="sub">你當時拿來比的裝備${m.my.ilvl ? `，物品等級 ${m.my.ilvl}` : ''}（灰色是沒勾選的）</div><div class="myn">${esc(m.my.name)}${m.my.base !== m.my.name ? `　<span class="sub">${esc(m.my.base)}</span>` : ''}</div>${m.my.mods.map(z => `<div class="${z.on ? '' : 'of'}">${esc(z.t)}${sb(z.s)}</div>`).join('')}${m.my.raw ? '<button class="s rq">用你這件重新查價</button>' : ''}</div>${m.rows ? cmp(m) : ''}`;
const listView = v => { const c = $('c2'); if (c.classList.contains('mv') === !!v) return; c.classList.toggle('mv', !!v); document.querySelectorAll('#lt button').forEach(b => b.setAttribute('aria-selected', +b.dataset.v === +!!v)); if (v) drawMarks(); $('sc').scrollTop = 0; rise(v ? $('mk') : $('ls'), 0, 8); };
document.querySelectorAll('#lt button').forEach(b => b.onclick = () => listView(+b.dataset.v));
function drawNames() { $('nz').innerHTML = Object.keys(MK).map(k => `<label style="--k:${MK[k][1]}">${mi(k)}<input maxlength="6" data-k="${k}" value="${esc(mname(k))}" aria-label="記號名稱"></label>`).join(''); $('nz').querySelectorAll('input').forEach(i => i.onchange = () => { const v = i.value.trim(); if (v) marks.names[i.dataset.k] = v; else delete marks.names[i.dataset.k]; i.value = mname(i.dataset.k); saveMarks(); if (cur && !$('ls').hidden) list(cur.top); if ($('c2').classList.contains('mv')) drawMarks(); }); }

const rowHTML = x => `<button class="rt0"><span class="hd"><span class="pc ${x.pct >= 85 ? 'hi' : x.pct >= 65 ? 'mid' : 'lo'}">${x.pct}%</span><span class="nm">${esc(x.name || x.base)}${x.full ? ' <span class="tag">全中</span>' : ''}<span class="kn"></span></span><span class="pr">${f(x.amount)} ${esc(x.curName)}</span><span class="dt">${esc(x.base)}</span><span class="dt r">${uv() && x.div != null && x.cur !== unit ? `約 ${money(x.div)}　` : ''}${ago(x.at)}</span>${chips(x)}${craft(x)}</span></button><button class="mb"></button><div class="pkw"></div><div class="ex"><div>${cmp(x)}</div></div>`;
function list(top) { // 依編號比對：留下的滑到新位置、新的淡入
  const l = $('ls'); l.hidden = !top.length; if (!l.querySelector('.rs')) l.innerHTML = `<h3></h3><div class="sub" style="margin-bottom:4px">小標籤是「它跟你的比」：<span class="up">+ 它比較好</span>、<span class="dn">− 它比較差</span>。點一下看對照表和每條的階級。</div><div class="rs"></div>`;
  l.querySelector('h3').textContent = `最像的 ${top.length} 件`; const box = l.querySelector('.rs'), old = new Map([...box.children].map(e => [e.dataset.id, { e, y: e.getBoundingClientRect().top }])); box.querySelectorAll('.sk').forEach(e => e.remove());
  const els = top.map(x => { const o = old.get(x.id), e = o ? o.e : document.createElement('div'); e.className = 'row' + (o && e.classList.contains('open') ? ' open' : ''); e.dataset.id = x.id; e.innerHTML = rowHTML(x); wire(e, x); return e; });
  box.replaceChildren(...els); let n = 0; for (const e of els) { const o = old.get(e.dataset.id); if (o) { const d = o.y - e.getBoundingClientRect().top; if (Math.abs(d) > 1 && Math.abs(d) < 1500) anim(e, [{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 340 }); } else rise(e, Math.min(n++ * 28, 200)); }
}
function skeleton() { listView(0); $('em').hidden = true; $('es').hidden = true; $('ft').hidden = true; const l = $('ls'); l.hidden = false; l.innerHTML = `<h3>正在找相似的裝備</h3>${'<div class="sk"></div>'.repeat(4)}`; }
function show(r, quick) {
  cur = r; rates = r.rates; const e = $('es'), was = e.hidden ? null : e.querySelector('.big')?.textContent; e.hidden = false;
  $('em').hidden = true; const at = `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
  if (!r.est) $('eb').innerHTML = `<div class="big">${r.top.length ? '沒辦法估價' : '找不到相似的'}</div><p>${r.top.length ? '這些掛單的幣值換算不出來，請直接看下面。' : '取消勾選幾條不重要的詞綴，會自動再查。'}</p>`;
  else { const q = r.est, a = r.item.ask; let v = '';
    if (a && a.div != null && q.tier !== 'few') { const k = a.div / ((q.low + q.high) / 2); v = `<p>這件標 ${a.amount} ${esc(a.name)}，<span class="v">${k > 1.35 ? `比相似的貴，約 ${f(k)} 倍` : k < .7 ? '比相似的便宜' : '跟相似的差不多'}</span></p>`; }
    const gap = q.near && q.low / q.near.high, tt = quick ? '先粗估，補查中' : { full: '估計行情', few: `條件全中的只有 ${q.full} 件，開價`, near: '沒有條件全中的，用最接近的估' }[q.tier];
    $('eb').innerHTML = `<div class="top"><div><div class="sub">${tt}</div><div class="big">${span(q.low, q.high)}</div></div><div class="qk"><div class="sub">想快點賣掉</div>${money(q.tier === 'few' && gap > 3 ? q.near.high : q.quick)}</div></div>${v}${q.near ? `<p>少一兩條的 ${q.near.n} 件：<span class="v">${span(q.near.low, q.near.high)}</span>${gap > 3 ? '（差很多，先抓中間）' : ''}</p>` : ''}<p class="cf">可信度${q.conf}，${q.n} 件掛單${q.dropped ? `（另排除 ${q.dropped} 件離譜的）` : ''}${quick ? '' : `，${at} 查`}。是開價，不是成交價。</p>`; }
  const b = e.querySelector('.big'); if (was === null) rise(e); else if (b.textContent !== was) anim(b, [{ transform: 'scale(1.07)', color: '#8fe6a6' }, { transform: 'none', color: '#fff' }], { duration: 420 });
  if (!quick) $('sc').scrollTop = 0; list(r.top); $('ft').hidden = false; $('wb').hidden = !r.url; bar3();
}
async function go(keep, fresh) {
  clearTimeout(deb); const t = $('tx').value.trim(); if (!t) { note('先貼上裝備文字。', 1); $('tx').focus(); return; }
  const my = ++seq, same = keep && t === raw; raw = t; setBusy(true); $('go').textContent = '查價中…'; $('go').disabled = !same; $('vf').hidden = true; if (!same) { $('it').hidden = true; $('hp').hidden = true; skeleton(); note('準備中…'); }
  const r = await api.query(t, same ? off : null, !!fresh); if (my !== seq || r.stale) return; $('go').disabled = false; $('go').textContent = '查價'; setBusy(false);
  if (r.error) { note(r.error, 1); $('vf').hidden = !r.verify; if (!same) { $('ls').hidden = true; $('em').hidden = false; } return; }
  note(r.steps.join('　')); show(r); if (document.body.classList.contains('c')) toastBar();
}
function drawUnit() { const q = ['auto', 'divine', 'exalted', 'chaos'], o = MAIN.filter(m => !q.includes(m) && nm(m) !== m), u = $('un');
  if (!u.children.length) { u.innerHTML = q.map(i => `<button data-u="${i}">${i === 'auto' ? '自動' : esc(nm(i))}</button>`).join('') + `<select aria-label="其他通貨"><option value="">其他</option>${o.map(i => `<option value="${i}">${esc(nm(i))}</option>`).join('')}</select>`; u.querySelectorAll('button').forEach(b => b.onclick = () => setUnit(b.dataset.u)); u.querySelector('select').onchange = e => e.target.value ? setUnit(e.target.value) : setUnit('auto'); }
  u.querySelectorAll('button').forEach(b => { const v = b.dataset.u === unit; b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); }); const s = u.querySelector('select'); s.value = o.includes(unit) ? unit : ''; s.classList.toggle('on', !!s.value); }
let us = 0; async function setUnit(id, quiet) { const my = ++us; let v = null; if (!['auto', 'divine', 'exalted', 'chaos'].includes(id)) { v = await api.div(id); if (my !== us) return; if (!v) { drawUnit(); if (!quiet) toast('這種通貨現在抓不到匯率'); return; } }
  unit = id; unitV = v; drawUnit(); if (!quiet) api.opt({ unit }); if (cur && !$('es').hidden) show(cur); }
$('go').onclick = () => go($('tx').value.trim() === raw && !!off, true); // 自己按查價＝全部重新向市集抓
$('cl').onclick = () => { seq++; clearTimeout(deb); api.stop(); $('tx').value = ''; raw = ''; off = null; setBusy(false); $('go').disabled = false; $('go').textContent = '查價'; note(''); for (const i of ['it', 'es', 'ls', 'ft', 'vf']) $(i).hidden = true; $('ls').innerHTML = ''; $('em').hidden = false; $('hp').hidden = false; rise($('hp')); $('tx').focus(); };
$('tx').addEventListener('paste', () => setTimeout(() => go(), 0)); $('vf').onclick = () => api.verify(); $('wb').onclick = () => cur && api.open(cur.url);
$('cp').onclick = async () => { const r = cur, q = r.est; await api.copy(`幫我評估這件裝備值多少、適不適合我：\n\n${raw}\n\n【查價工具結果】\n估計行情：${q ? span(q.low, q.high) + `（可信度${q.conf}）` : '估不出來'}\n${r.top.map((x, i) => `${i + 1}. 相似 ${x.pct}%｜${f(x.amount)} ${x.curName}｜${x.base}｜${x.list.filter(z => z.type !== 'rune').map(z => z.text).join('、')}`).join('\n')}`); toast('已複製，貼到對話裡給 Peter'); };

/* ---- 收合小橫條 ---- */
const toastBar = () => anim($('pill'), [{ transform: 'scale(1)' }, { transform: 'scale(1.05)' }, { transform: 'scale(1)' }], { duration: 320 });
async function mini() { $('sp').classList.remove('on'); const a = anim($('app'), [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.86)' }], { duration: 130, easing: 'ease-in' }); if (a) await a.finished.catch(() => {}); fitBar(); api.collapse(true); }
$('mi').onclick = mini; $('qu').onclick = () => api.quit();
api.on('collapsed', v => { document.body.classList.toggle('c', v); wake(); if (v) { fitBar(); anim($('pill'), [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.34,1.5,.5,1)' }); } else anim($('app'), [{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 220 }); });
{ const p = $('pill'); let down = false; p.addEventListener('pointerdown', e => { if (e.button) return; down = true; p.setPointerCapture(e.pointerId); api.drag(true); });
  p.addEventListener('pointerup', async () => { if (!down) return; down = false; if (!await api.drag(false)) api.collapse(false); }); p.addEventListener('pointercancel', () => { if (down) { down = false; api.drag(false); } }); p.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') api.collapse(false); }); }
let slots = null, vals = null;
function fitBar() { const p = $('pill'), d = p.style.display; p.style.cssText = 'display:flex;visibility:hidden;position:absolute'; const w = p.offsetWidth; p.style.cssText = d ? `display:${d}` : ''; if (w) api.bar(w); }
function bar3(prev) { if (!slots) return; $('pb').innerHTML = slots.map((s, i) => `<b>${d3(vals[i])}</b><em>${esc(AB[s] || nm(s))}</em>`).join(' <i>=</i> '); flash($('pb'), prev); fitBar(); }
const flash = (box, prev) => { if (prev) box.querySelectorAll('b').forEach((b, i) => { if (prev[i] && vals[i] && d3(prev[i]) !== d3(vals[i])) b.className = vals[i] > prev[i] ? 'fu' : 'fd'; }); };

/* ---- 設定 ---- */
const setOpen = v => { $('sp').classList.toggle('on', v); $('st').classList.toggle('on', v); wake(); }; $('st').onclick = () => setOpen(!$('sp').classList.contains('on')); $('sd').onclick = () => setOpen(false); addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
function drawOpt() { $('se').value = opt.dimSec; $('os').style.opacity = opt.dim ? 1 : .4; for (const i of ['se', 'sm', 'sa']) $(i).disabled = !opt.dim; $('o1').setAttribute('aria-checked', opt.dim); $('o2').value = opt.dimTo; $('ov').textContent = `${opt.dimTo}%`; $('or').style.opacity = opt.dim ? 1 : .4; $('o2').disabled = !opt.dim; }
$('o1').onclick = async () => { opt.dim = !opt.dim; drawOpt(); opt = await api.opt({ dim: opt.dim }); wake(); }; let pv = 0; $('o2').oninput = () => { opt.dimTo = +$('o2').value; drawOpt(); document.body.style.opacity = opt.dimTo / 100; clearTimeout(pv); pv = setTimeout(() => { document.body.style.opacity = ''; api.opt({ dimTo: opt.dimTo }); wake(); }, 700); };
$('lg').onchange = () => { api.league($('lg').value); TL = []; TP = []; tcb = null; if (view === 3) initT(); toast('聯盟已切換'); };
const sec = v => { opt.dimSec = Math.max(3, Math.min(600, Math.round(v) || 15)); $('se').value = opt.dimSec; api.opt({ dimSec: opt.dimSec }); anim($('se'), [{ transform: 'scale(1.12)' }, { transform: 'none' }], { duration: 180 }); wake(); }; $('se').onchange = () => sec(+$('se').value); $('sm').onclick = () => sec(opt.dimSec <= 5 ? 3 : Math.ceil(opt.dimSec / 5) * 5 - 5); $('sa').onclick = () => sec(Math.floor(opt.dimSec / 5) * 5 + 5);
$('lk').onclick = async () => toast(await api.shortcut() ? '桌面捷徑放好了' : '這台電腦建立不了捷徑');
const newver = v => { $('up').hidden = false; $('up').textContent = `有新版 ${v}，點這裡套用`; rise($('up'), 0, -10); }; $('up').onclick = async () => { $('up').disabled = true; $('up').textContent = '更新中，程式會自己重開…'; const r = await api.update(true); $('up').disabled = false; if (r && r.err) { toast(r.err); $('up').textContent = `有新版 ${r.next || ''}，點這裡再試一次`; } };
$('vu').onclick = async () => { const r = await api.update(); if (r.err) return toast(r.err); if (r.next) { newver(r.next); setOpen(false); } else toast('已經是最新版'); };

/* ---- 通貨行情 ---- */
const AB = { divine: 'D', exalted: 'E', chaos: 'C', mirror: 'M', annul: 'A', chance: '機會', alch: 'Alch', vaal: 'Vaal', regal: 'Regal' };
const MAIN = ['divine', 'exalted', 'chaos', 'mirror', 'annul', 'chance', 'alch', 'vaal', 'regal', 'perfect-exalted-orb', 'perfect-chaos-orb', 'greater-exalted-orb', 'greater-chaos-orb', 'fracturing-orb'];
let cats = [], cat = 0, cu = null, quote = 0, qty = 1, view = 1;
const nm = id => { for (const c of cats) for (const i of c.items) if (i.id === id) return i.name; return id; };
const lab = id => nm(id) + (AB[id] ? `（${AB[id]}）` : ''); const d3 = n => n == null ? '—' : n >= 1000 ? Math.round(n).toLocaleString() : n >= 100 ? String(Math.round(n)) : n >= 1 ? String(+n.toFixed(n >= 10 ? 1 : 2)) : String(+n.toPrecision(2));
const hr = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:00`; };
function tab(n) {
  if (n === view) return; const dir = n > view ? 1 : -1, a = $('m' + view), b = $('m' + n); view = n; $('nv').className = 't' + n; for (const i of [1, 2, 3]) $('t' + i).setAttribute('aria-selected', n === i); setOpen(false);
  a.hidden = true; b.hidden = false; anim(b, [{ opacity: 0, transform: `translateX(${26 * dir}px)` }, { opacity: 1, transform: 'none' }], { duration: 260 }); if (n === 2 && !$('gr').children.length) pick(); if (n === 3) initT();
}
$('t1').onclick = () => tab(1); $('t2').onclick = () => tab(2); $('t3').onclick = () => tab(3);
async function ratio(ids, force) {
  $('rb').classList.add('spin'); $('rb').disabled = true; const t0 = Date.now(), r = await api.ratio(ids || null, !!force); await new Promise(x => setTimeout(x, Math.max(0, 450 - (Date.now() - t0)))); $('rb').classList.remove('spin'); $('rb').disabled = false; if (r.error) { $('ri').textContent = r.error; return r; }
  const prev = vals && slots && slots.join() === r.slots.join() ? vals : null; slots = r.slots; vals = r.values;
  $('sl').innerHTML = r.slots.map((s, i) => `<div><b>${d3(r.values[i])}</b><select data-i="${i}" aria-label="第 ${i + 1} 種通貨">${[...new Set([...MAIN, s])].filter(m => nm(m) !== m).map(m => `<option value="${m}" ${m === s ? 'selected' : ''}>${esc(lab(m))}</option>`).join('')}</select></div>`).join('<i>=</i>'); flash($('sl'), prev);
  $('sl').querySelectorAll('select').forEach(x => x.onchange = async () => { const n = [...r.slots], i = +x.dataset.i, k = n.indexOf(x.value); if (k >= 0) n[k] = n[i]; n[i] = x.value; await ratio(n); $('sl').querySelectorAll('b').forEach((b, j) => anim(b, [{ transform: 'translateY(-8px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { delay: j * 40, fill: 'backwards' })); });
  $('ri').textContent = r.live ? `最近 3 小時成交均價，資料到 ${hr(r.last + 36e5)}` : '抓不到最新匯率，先用 12/27 的備用值，可能不準'; bar3(prev); if (unitV) setUnit(unit, true); return r;
}
$('rb').onclick = async () => { const r = await ratio(null, true); if (r.error) return toast('更新失敗，等一下再試'); if (cu && !$('cu').hidden) await cur2(cu.id, true); toast(r.down ? '連不上行情網站，先顯示上次抓到的資料' : !r.live ? '連不上行情網站，先用備用值' : r.same ? '已經是最新，來源每小時更新一次' : `已更新到 ${hr(r.last + 36e5)}`); };
function pick() {
  const s = $('cs').value.trim(); $('ct').hidden = !!s; if ($('ct').children.length !== cats.length) { $('ct').innerHTML = cats.map((c, i) => `<button data-i="${i}">${esc(c.label)}</button>`).join(''); $('ct').querySelectorAll('button').forEach(b => b.onclick = () => { cat = +b.dataset.i; pick(); rise($('gr'), 0, 8); }); } [...$('ct').children].forEach((b, i) => b.setAttribute('aria-pressed', i === cat));
  const l = s ? cats.flatMap(c => c.items).filter(i => i.name.includes(s)) : (cats[cat] || { items: [] }).items;
  $('gr').innerHTML = l.map(i => `<button data-id="${esc(i.id)}">${i.img ? `<img loading="lazy" alt="" src="https://webtw.poecdn.com${esc(i.img)}">` : ''}<span>${esc(i.name)}</span></button>`).join('') || '<div class="sub">找不到這個名字。</div>'; $('gr').querySelectorAll('button').forEach(b => b.onclick = () => cur2(b.dataset.id)); $('gr').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.id === sel));
}
$('cs').oninput = pick; let curSeq = 0;
async function cur2(id, again) { const my = ++curSeq, e = $('cu'); clearTimeout(offT); api.offstop(); if (!again) { e.hidden = false; $('ep').hidden = true; $('c4').scrollTop = 0; mark(id); e.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><h2 style="flex:1">${esc(nm(id))}</h2></div><div class="sk" style="height:150px"></div><div class="sk"></div>`; rise(e); }
  const r = await api.currency(id, !!again); if (my !== curSeq) return; if (r.error) { e.innerHTML = `<div class="err">${esc(r.error)}</div>`; return; } cu = r; const keep = again ? off2 : null; off2 = r.offers || null; if (!off2) offers(id); if (!off2 && keep && keep.list.length) off2 = keep; if (!again) { quote = 0; qty = 1; } quote = Math.min(quote, Math.max(0, r.pairs.length - 1)); rates = r.rates; draw(); if (!again) [...e.children].slice(1).forEach((x, i) => rise(x, i * 45)); }
let sel = null; const mark = id => { sel = id; $('gr').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.id === id)); };
const pp = (v, q) => v >= .95 || !v ? `${d3(v)} ${q}` : `1 ${q}換 ${d3(1 / v)} 個`;
// 開價：另外載入，等待時顯示倒數
let off2 = null, offS = 0, offT = 0;
const offHTML = () => `<h3>市集上別人的開價</h3>${!off2 ? `<div class="sub" id="ow">${owT()}</div><div class="sk" style="height:44px"></div>` : off2.list.length ? `<table><tr><th>1 個開價</th><th>庫存</th><th>上架</th></tr>${off2.list.map(x => `<tr><td>${esc(pp(x.unit, x.cur))}</td><td>${x.stock}</td><td>${ago(x.at)}</td></tr>`).join('')}</table>` : `<div class="sub">${esc(off2.err || '市集目前沒有人掛這種通貨。')}</div>`}`;
const owT = () => offS > 1 ? `市集限制查詢次數，排隊中，約 ${offS} 秒後自動顯示` : '讀取中…';
function offers(id) { clearTimeout(offT); offS = 0; const my = curSeq; offT = setTimeout(async () => { const r = await api.offers(id); if (my !== curSeq || r.stale) return; off2 = r; const o = $('ob'); if (o) { o.innerHTML = offHTML(); rise(o, 0, 6); } }, 450); }
api.on('offwait', d => { if (cu && d.id === cu.id && !off2) { offS = d.s; if ($('ow')) $('ow').textContent = owT(); } });
function draw() {
  const r = cu, p = r.pairs[quote], e = $('cu'); let s = `<div style="display:flex;align-items:center;gap:8px"><h2 style="flex:1">${esc(r.name)}</h2></div>`;
  if (p) {
    const h = p.hours, mx = Math.max(...h.map(x => x.p)), mn = Math.min(...h.map(x => x.p)), W = 380, pt = h.map((x, i) => `${(i / Math.max(h.length - 1, 1) * W).toFixed(1)},${(48 - (x.p - mn) / Math.max(mx - mn, 1e-9) * 42).toFixed(1)}`).join(' ');
    const ch = p.avg ? (p.now / p.avg - 1) * 100 : 0;
    s += `<div class="q">${r.pairs.map((x, i) => `<button data-q="${i}" aria-pressed="${i === quote}">用${esc(x.quote)}買賣</button>`).join('')}</div>
<section class="est"><div class="sub">1 個的最近成交價</div><div class="big2">${esc(pp(p.now, p.quote))}</div><p>比 24 小時均價${Math.abs(ch) < 1.5 ? '差不多' : ch > 0 ? `<span class="up">高 ${d3(ch)}%</span>` : `<span class="dn">低 ${d3(-ch)}%</span>`}　24 小時成交 ${d3(p.vol)} 個</p>
<p>24 小時多數成交在：<span class="v">${esc(pp(p.low, p.quote))}</span>　到　<span class="v">${esc(pp(p.high, p.quote))}</span></p>
<svg class="sp" viewBox="0 0 ${W} 54" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pt}" fill="none" stroke="#8fe09b" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
<div class="qty"><label for="qn">我有</label><input id="qn" type="number" min="1" value="${qty}"><span id="qo"></span></div></section>
<div class="ds"><section class="box"><h3>每小時成交（遊戲內通貨交易所）</h3><table><tr><th>時間</th><th>1 個成交價</th><th>成交數量</th></tr>${[...h].reverse().slice(0, 8).map(x => `<tr><td>${hr(x.t)}</td><td>${esc(pp(x.p, p.quote))}</td><td>${d3(x.n)}</td></tr>`).join('')}</table></section>`;
  } else s += `<div class="sub" style="margin:8px 0">${r.down ? '行情網站沒有回應，按左邊的「更新」再試一次。' : '行情網站沒有這種通貨的成交紀錄，只能看下面的玩家掛單。'}</div><div class="ds">`;
  s += `<section class="box" id="ob">${offHTML()}</section><p class="sub" style="margin-top:8px">遊戲內交易所「競爭交易」的即時排隊價沒有對外公開，這裡看不到。下單前請以遊戲畫面為準。</p></div>`;
  const y = e.querySelector('.ds')?.scrollTop || 0; e.innerHTML = s; e.querySelector('.ds').scrollTop = y; e.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { quote = +b.dataset.q; draw(); const x = $('cu').querySelector('.est'); if (x) rise(x, 0, 6); });
  if (p) { const t = () => { qty = Math.max(1, +$('qn').value || 1); $('qo').textContent = `個，大約值 ${d3(qty * p.now)} ${p.quote}`; }; $('qn').oninput = t; t(); }
}

/* ---- 碑牌行情 ---- */
let tso = 'p', TH = null, THp = -1, thGo = false, TL = [], tt = '裂痕', tv = 'af', TP = [], tNames = {}, tLeft = null, tcb = null, tErr = '', tLoad = null, tDeb = 0, tWait = 0, tAsk = 0;
const SIDE = ['前綴', '後綴'], tdat = (t = tt) => TL.find(x => x.t === t), taf = h => { const d = tdat(); return d && !d.none && d.af.find(a => a.h === h); }, tnm = h => { const a = taf(h); return a ? a.name : tNames[h] || '沒見過的詞條'; };
const bare = s => String(s).replace(/\*/g, ''), hl = s => esc(s).replace(/\*([^*]+)\*/g, '<b class="kw">$1</b>'), tkey = l => [...l].sort().join(' '), few = n => n < 10 ? '<i class="fw">樣本少</i>' : '', side = k => `<i class="sd${k ? ' s' : ''}">${SIDE[k]}</i>`;
const tm2 = at => { const d = new Date(at), h = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; return d.toDateString() === new Date().toDateString() ? h : `${d.getMonth() + 1}/${d.getDate()} ${h}`; };
const fold = x => `碑牌價值增幅 ×${x >= 10 ? Math.round(x) : x.toFixed(1)}`, lv = x => x >= 1.5 ? 'hi' : x >= 1.05 ? 'mid' : 'lo';
const txt = (i, s) => { const e = $(i); if (e.textContent !== s) { e.textContent = s; e.title = s; } };
function tEst() { // 回傳上方估價卡要寫什麼；ask＝要去市集補查
  const d = tdat(); if (!d || d.none) return { s: `${tt}碑牌`, b: tErr ? '抓不到行情' : '讀取中…', n: tErr || '第一次約等 20 秒，之後會自動更新' };
  if (!TP.length) return { s: d.plain ? `白板${tt}碑牌的一般開價` : `便宜的${tt}碑牌開價`, b: money(d.base), n: '勾下面的詞條，這裡會換成那個組合的價格' };
  const A = TP.map(taf).filter(Boolean), used = tLeft !== null && tLeft < 10 ? `，這張只剩 ${tLeft} 次` : '';
  if (TP.length > 1 && A.length === TP.length && A.every(a => a.x < 1.1)) { const v = Math.min(...A.map(a => a.lo)); return { s: `這 ${TP.length} 條都不加價，通常只開`, b: money(v), n: `不用等高價${used}`, v }; }
  if (TP.length === 1 && A[0] && A[0].n >= 10) return { s: `有這條的一般開價，便宜的 ${money(A[0].lo)}`, b: money(A[0].mid), n: `${A[0].n} 筆掛單${used}`, v: A[0].mid };
  const pair = TP.length === 2 && d.co.find(c => tkey(c.a) === tkey(TP)); if (pair && pair.n >= 10) return { s: `兩條都有的一般開價，便宜的 ${money(pair.lo)}`, b: money(pair.mid), n: `${pair.n} 筆掛單${used}`, v: pair.mid };
  if (tcb && tcb.t === tt && tkey(tcb.hs) === tkey(TP)) { if (tcb.error) return { s: '組合補查失敗', b: '先看單條', n: tcb.error };
    if (tcb.mid == null) return { s: TP.length > 1 ? '這個組合' : '這條詞綴', b: '現在沒人在賣', n: '沒有價格可以參考' };
    const all = tcb.use.length === TP.length; return { s: all ? `${TP.length > 1 ? `${TP.length} 條全中` : '有這條'}的一般開價，便宜的 ${money(tcb.lo)}` : `全中的太少，用最值錢的 ${tcb.use.length} 條估，便宜的 ${money(tcb.lo)}`, b: (tcb.over ? '至少 ' : '') + money(tcb.mid), n: `${tcb.n} 件在賣${tcb.n < 10 ? '，件數少，參考就好' : ''}${used}${all ? '' : `，變暗的詞條沒算進去`}`, use: tcb.use, v: tcb.n >= 3 ? tcb.mid : undefined }; }
  const g = Math.max(0, ...A.filter(a => a.n >= 10).map(a => a.mid)); return { s: '先看其中最貴的那條', b: g ? `至少 ${money(g)}` : '補查中…', n: '正在市集補查這個組合…', ask: true };
}
function drawEst() {
  const e = tEst(), was = $('tp').textContent; txt('ts', e.s); txt('tn', e.n); $('tp').textContent = e.b; if (was && was !== e.b && view === 3) anim($('tp'), [{ transform: 'translateY(4px)', opacity: .3 }, { transform: 'none', opacity: 1 }], { duration: 200 });
  const b = $('tv'), [c, w] = e.v === undefined ? ['', ''] : e.v >= .95 ? ['hi', '留著賣'] : e.v >= .3 ? ['mid', '有空再賣'] : ['lo', '自己用掉']; b.className = c; b.textContent = w; b.hidden = !w;
  const s = [null, null, null, null], put = (h, k) => { const o = [k * 2, k * 2 + 1, 0, 1, 2, 3].find(i => !s[i]); if (o !== undefined) s[o] = h; }; TP.filter(taf).forEach(h => put(h, taf(h).k)); TP.filter(h => !taf(h)).forEach(h => put(h, 1));
  const skip = h => e.use && !e.use.includes(h); $('tk').innerHTML = s.map((h, i) => h ? `<button data-h="${h}" class="${skip(h) ? 'no' : ''}" title="拿掉「${esc(bare(tnm(h)))}」">${side(i >> 1)}<span>${hl(tnm(h))}</span><b>×</b></button>` : `<div>${side(i >> 1)}<span>還沒勾</span></div>`).join(''); $('tk').querySelectorAll('button').forEach(x => x.onclick = () => tPick(x.dataset.h));
  document.querySelectorAll('#tr .tw').forEach(r => r.setAttribute('aria-pressed', r.dataset.h ? TP.includes(r.dataset.h) : TP.length === 2 && tkey(TP) === r.dataset.c));
  clearTimeout(tDeb); if (e.ask) { const my = ++tAsk, t = tt, hs = [...TP]; tDeb = setTimeout(async () => { const r = await api.tabcombo(t, hs); if (my !== tAsk || !r || r.stale) return; tcb = r; drawEst(); }, 650); } else tAsk++;
}
function tPick(h) { tLeft = null; if (TP.includes(h)) TP = TP.filter(x => x !== h); else { const k = taf(h).k, same = TP.filter(x => taf(x) && taf(x).k === k); if (same.length >= 2) { toast(`${SIDE[k]}最多 2 條，已換掉「${bare(tnm(same[0]))}」`); TP = TP.filter(x => x !== same[0]); } if (TP.length >= 4) TP = TP.filter(taf); TP = [...TP, h]; } drawEst(); }
function drawT(top) {
  $('tt').innerHTML = TL.map(d => { const x = TH && TH.l.find(z => z.t === d.t), c = !x || x.left === null ? '' : x.left <= .42 ? 'hi' : x.left <= .6 ? 'mid' : 'lo'; return `<button data-t="${d.t}" aria-pressed="${d.t === tt}"><b>${d.t}${x && x.rank <= 3 ? `<em>熱門 ${x.rank}</em>` : ''}</b><span class="${c}">${{ hi: '賣得快', mid: '賣得普通', lo: '賣得慢' }[c] || (TH ? '資料太少' : '熱度讀取中')}</span></button>`; }).join('') + '<button id="th"><span></span><svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.300 5.700M20 4v7h-7"/></svg></button>'; drawTh(); $('tt').querySelectorAll('[data-t]').forEach(b => b.onclick = () => openT(b.dataset.t));
  document.querySelectorAll('#tg [data-v]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === tv)); $('to').hidden = tv !== 'af'; $('to').textContent = tso === 'p' ? '照價格排 ⇅' : '照增幅排 ⇅';
  const d = tdat(), box = $('tr'), y = top ? 0 : box.scrollTop; if (!d || d.none) box.innerHTML = tErr ? '' : '<div class="sk"></div>'.repeat(6);
  else if (tv === 'af') { const pr = tso === 'p', l = pr ? [...d.af].sort((a, b) => b.mid - a.mid || b.x - a.x) : d.af, val = a => Math.log(1 + (pr ? a.mid * 4 : a.x)), mx = Math.max(...l.map(val)); box.innerHTML = l.map((a, i) => `<button class="tw" data-h="${a.h}"><span class="ck"></span><span class="tx"><em>${i + 1}</em>${side(a.k)}<span>${hl(a.name)}</span></span><span class="tp">${few(a.n)}${money(a.mid)}</span><span class="tb2 ${pr ? (a.mid >= .95 ? 'hi' : a.mid >= .3 ? 'mid' : 'lo') : lv(a.x)}"><i style="width:${Math.max(4, val(a) / mx * 100)}%"></i></span><span class="tf ${lv(a.x)}" title="其他詞條一樣時，多這一條，碑牌開價大約變成 ${a.x >= 10 ? Math.round(a.x) : a.x.toFixed(1)} 倍">${fold(a.x)}</span></button>`).join(''); }
  else { const l = d.co.slice(0, 20); box.innerHTML = l.length ? l.map(c => `<button class="tw two" data-c="${tkey(c.a)}"><span class="ck"></span><span class="t2x">${c.a.map(h => `<span class="tx">${side((taf(h) || { k: 1 }).k)}<span>${hl(tnm(h))}</span></span>`).join('')}</span><span class="t2p"><span class="tp">${money(c.mid)}</span><span class="tf lo">${few(c.n)}便宜的 ${money(c.lo)}</span></span></button>`).join('') : '<div class="empty">樣本不夠，還算不出組合<br>到「詞條排行」勾兩條，會直接去市集查</div>'; }
  box.querySelectorAll('[data-h]').forEach(b => b.onclick = () => tPick(b.dataset.h)); box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { tLeft = null; const c = b.dataset.c.split(' '); TP = tkey(TP) === b.dataset.c ? [] : c; drawEst(); }); box.scrollTop = y; drawEst(); tStat();
}
function tStat(w) { const d = tdat(), on = tLoad === tt; $('ta').classList.toggle('spin', on); $('ta').disabled = on; txt('tu', on ? w || '更新中…' : tErr ? tErr : d && !d.none ? `${tm2(d.at)} 更新・${tIdle() ? '自動更新暫停中' : '每 10 分鐘自動'}` : ''); $('tu').classList.toggle('err', !on && !!tErr); }
// auto：畫面停在碑牌行情時自己更新，失敗就留著舊的；滑鼠正在清單上時先不換，免得點錯
let tAct = Date.now(), tTry = 0; for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(e, () => { tAct = Date.now(); }, { passive: true });
const offList = async () => { while (view === 3 && $('tr').matches(':hover') && Date.now() - tAct < 8000) await new Promise(r => setTimeout(r, 300)); };
async function tGet(force, auto) { const t = tt; if (!auto) tErr = ''; tLoad = t; $('tz').hidden = true; tStat(); const r = await api.tabget(t, !!force, !!auto); if (r.stale) { if (tLoad === t) { tLoad = null; tStat(); } return; } if (auto && !r.error) await offList(); if (tLoad === t) tLoad = null;
  if (r.error) { if (r.verify) $('tz').hidden = false; if (t === tt) { if (auto && !r.verify) return tStat(); tErr = r.verify ? '市集要你先驗證，按這裡' : r.error; auto ? tStat() : drawT(); } return; } tErr = ''; if (!TL.length) { const q = await api.tabs(); if (!q.error) { TL = q.list; TH = q.heat; } } TL = TL.map(x => x.t === t ? r : x); if (t === tt) TP = TP.filter(h => taf(h) || tNames[h]); drawT(); if (force) toast(`${t}碑牌更新好了`);
  if (auto && t === tt && tcb && tcb.t === t) { const my = tAsk, q = await api.tabcombo(t, tcb.hs); if (my === tAsk && tcb && q && !q.stale && !q.error && tkey(q.hs) === tkey(tcb.hs)) { tcb = q; drawEst(); } } }
const tIdle = () => Date.now() - tAct > 18e5; let tCol = false; api.on('collapsed', v => { tCol = v; });
setInterval(() => { if (view !== 3) return; const d = tdat(); if (tLoad || tCol || !d || d.none || tIdle()) return tLoad || tStat(); if (Date.now() - d.at > 6e5 && Date.now() - tTry > 6e4 * (tErr ? 10 : 2)) { tTry = Date.now(); tGet(false, true); } }, 5000);
function openT(t, keep) { if (t === tt && !keep) return; tt = t; tErr = ''; if (!keep) { TP = []; tLeft = null; } tcb = null; drawT(true); if (!keep) rise($('tr'), 0, 8); clearTimeout(tWait); const d = tdat(); if (tLoad !== t && (!d || d.old)) tWait = setTimeout(() => tGet(), 500); } // 停在這種半秒才抓，快速點過去不浪費次數
async function initT() { if (!TL.length) { const r = await api.tabs(); if (r.error) { tErr = r.error; $('tz').hidden = !r.verify; drawT(); return; } TL = r.list; TH = r.heat; } openT(tt, true); }
async function f8Tab(r) { setOpen(false); tNames = Object.fromEntries(r.hs.map((h, i) => [h, r.names[i]])); tab(3); if (!TL.length) await initT(); tv = 'af'; tt = r.t; TP = r.hs.slice(0, 4); tLeft = r.left; openT(r.t, true); if (!TP.length) toast('這張沒有詞綴，顯示白板的價格'); }
document.querySelectorAll('#tg [data-v]').forEach(b => b.onclick = () => { if (tv === b.dataset.v) return; tv = b.dataset.v; drawT(true); rise($('tr'), 0, 8); });
$('to').onclick = () => { tso = tso === 'p' ? 'x' : 'p'; drawT(true); rise($('tr'), 0, 8); toast(tso === 'p' ? '照一般開價，貴的在前面' : '照碑牌價值增幅：×2 就是多這條，開價變 2 倍'); };
$('ta').onclick = () => { clearTimeout(tWait); tGet(true); }; $('tz').onclick = () => api.verify();
// 熱度：平常自己慢慢量，點一下就馬上量，約 1 分鐘
function drawTh() { const b = $('th'); if (!b) return; const on = THp >= 0; b.disabled = on && thGo; b.classList.toggle('spin', on); b.querySelector('span').textContent = on ? `熱度更新中 ${Math.round(THp / 16 * 100)}%` : TH ? `熱度 ${tm2(TH.at)}` : '更新熱度'; b.title = '按一下重新量熱度，約 1 分鐘。看架上的碑牌過一兩天還剩幾成，剩越少代表賣得越快'; b.onclick = async () => { thGo = true; THp = Math.max(0, THp); drawTh(); const r = await api.heatnow(); if (r && r.error) { THp = -1; thGo = false; drawTh(); toast(r.error); } }; }
api.on('tabheat', x => { if (!x.done) { THp = x.p; return drawTh(); } THp = -1; const go = thGo; thGo = false; if (x.h) TH = x.h; if (x.verify) $('tz').hidden = false; if (TL.length) drawT(); if (go) toast(x.err || '熱度更新好了'); });
api.on('tabnote', x => { if (x.t !== tt) return; if (x.cb) { if (x.w && tEst().ask) txt('tn', x.w); } else tStat(x.w || `更新中 ${x.p}%`); });

api.on('note', t => { if (busy) note(t); }); api.on('item', showItem); api.on('newver', newver);
api.on('hot', async t => { tAct = Date.now(); if (/碑牌/.test(t.split('--------')[0])) { const r = await api.tabparse(t); if (r && r.t) return f8Tab(r); } $('tx').value = t; setOpen(false); tab(1); go(); }); api.on('keys', k => { if (!k.k1 || !k.k2) note('F8 或 F9 被別的程式占用了，請改用視窗上的按鈕。', 1); });
(async () => { wake(); const r = await api.init(); if (r.error) { note(r.error, 1); $('vf').hidden = !r.verify; $('pb').textContent = '我愛撿破爛'; return; } $('lg').innerHTML = r.leagues.map(l => `<option ${l === r.league ? 'selected' : ''}>${esc(l)}</option>`).join(''); opt = r.opt; drawOpt(); $('vr').textContent = r.ver; rates = r.rates; cats = r.cats; wake(); marks = await api.marks(); $('mn').textContent = marks.list.length; drawNames(); drawUnit(); if (opt.unit !== 'auto') setUnit(opt.unit, true); await ratio(); setInterval(() => ratio(), 6e5); })();
