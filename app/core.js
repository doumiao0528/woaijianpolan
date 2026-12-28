/* 豆苗查價：解析裝備文字、組搜尋條件、算相似度與估價（純邏輯，不碰遊戲） */
(function (root) {
'use strict';
const CAT = [
  [/腰帶/, 'accessory.belt'], [/戒指/, 'accessory.ring'], [/項鍊|護身符/, 'accessory.amulet'],
  [/頭盔|頭部/, 'armour.helmet'], [/胸甲|身體護甲|護甲$/, 'armour.chest'], [/手套/, 'armour.gloves'],
  [/鞋/, 'armour.boots'], [/箭袋/, 'armour.quiver'], [/塔盾/, 'armour.towershield'], [/圓盾/, 'armour.targe'],
  [/紋章盾/, 'armour.crestshield'], [/輕盾/, 'armour.buckler'], [/盾/, 'armour.shield'], [/法器/, 'armour.focus'],
  [/權杖/, 'weapon.sceptre'], [/法杖/, 'weapon.wand'], [/細杖/, 'weapon.warstaff'], [/長杖/, 'weapon.staff'],
  [/十字弓|弩/, 'weapon.crossbow'], [/弓/, 'weapon.bow'], [/長鋒|長矛/, 'weapon.spear'], [/鏈錘|連枷/, 'weapon.flail'],
  [/單手劍/, 'weapon.onesword'], [/雙手劍/, 'weapon.twosword'], [/單手斧/, 'weapon.oneaxe'], [/雙手斧/, 'weapon.twoaxe'],
  [/單手錘/, 'weapon.onemace'], [/雙手錘/, 'weapon.twomace'], [/匕首/, 'weapon.dagger'], [/爪/, 'weapon.claw'],
  [/魔符/, 'weapon.talisman'], [/陷阱/, 'weapon.trap'], [/珠寶/, 'jewel'], [/生命藥劑/, 'flask.life'],
  [/魔力藥劑/, 'flask.mana'], [/護符/, 'flask.charm'], [/碑牌/, 'map.tablet'], [/換界石/, 'map.waystone'],
];
const RAR = { '中': 'normal', '普通': 'normal', '一般': 'normal', '魔法': 'magic', '稀有': 'rare', '傳奇': 'unique' };
const TAG = { implicit: 'implicit', rune: 'rune', augment: 'rune', enchant: 'enchant', crafted: 'explicit', desecrated: 'explicit',
  fractured: 'explicit', '固定詞綴': 'implicit', '固性': 'implicit', '附魔': 'enchant', '符文': 'rune', '增幅': 'rune',
  '工藝': 'explicit', '已工藝': 'explicit', '褻瀆': 'explicit', '已褻瀆': 'explicit', '破裂': 'explicit', '已破裂': 'explicit' };
const SRC = { crafted: '已工藝', desecrated: '褻瀆', fractured: '破裂', '工藝': '已工藝', '已工藝': '已工藝', '褻瀆': '褻瀆', '已褻瀆': '褻瀆', '破裂': '破裂', '已破裂': '破裂' };
const EXP = ['explicit', 'fractured', 'desecrated', 'crafted'];
const NUM = /[+-]?\d+(?:\.\d+)?/g;
const PROP = /^(品質|護甲值?|閃避值?|能量護盾|符文保護|保護|精魂|物理傷害|元素傷害|火焰傷害|冰冷傷害|閃電傷害|混沌傷害|暴擊率|每秒攻擊次數|武器範圍|格擋率|格擋機率|裝填時間|護符欄位|物品等級|需求|等級|力量|敏捷|智慧|插槽|備註|堆疊數量|範圍|僅限)\s*[:：]/;

// 按 Ctrl＋C 有時會帶浮動範圍：+27(-40-+40)，前後都可能有正負號
const ROLL = /(\d+(?:\.\d+)?)\(([+-]?\d+(?:\.\d+)?)(?:\s*[-—–~]\s*([+-]?\d+(?:\.\d+)?))?\)/g;
const spanOf = s => { let w = 0; for (const m of s.matchAll(ROLL)) if (m[3] !== undefined) w = Math.max(w, Math.abs(+m[3] - +m[2])); return w; };
const LOWER = /需求|消耗|充能使用/;
const JUNK = /荊棘|照亮範圍|能力值需求|暈眩門檻/;
const clean = s => String(s).replace(/\[([^\]|]*\|)?([^\]]*)\]/g, '$2');
const key = s => clean(s).replace(/[\s\u3000]/g, '').replace(/\+(?=[#\d])/g, '').replace(/[—–~]/g, '-').replace(/（/g, '(').replace(/）/g, ')');
const num = s => { const m = String(s).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/); return m ? +m[0] : null; };

function buildIndex(statsJson) {
  const idx = new Map();
  for (const g of statsJson.result) {
    if (g.id === 'pseudo') continue;
    for (const e of g.entries) {
      const base = key(e.text).replace(/\(部分\)$/, '');
      if (!idx.has(base)) idx.set(base, {});
      const slot = idx.get(base);
      const [t, h] = [e.id.slice(0, e.id.indexOf('.')), e.id.slice(e.id.indexOf('.') + 1)];
      (slot[t] = slot[t] || []).includes(h) || slot[t].push(h);
    }
  }
  return idx;
}

function lookup(idx, text) {
  const t = key(text);
  const tryOne = (s, sign) => {
    const nums = [...s.matchAll(NUM)];
    if (nums.length > 5) return null;
    for (let mask = (1 << nums.length) - 1; mask >= 0; mask--) {
      let out = '', last = 0; const vals = [];
      nums.forEach((m, i) => {
        out += s.slice(last, m.index);
        if (mask & (1 << i)) { out += '#'; vals.push(+m[0]); } else out += m[0];
        last = m.index + m[0].length;
      });
      out += s.slice(last);
      const hit = idx.get(out) || idx.get(out.replace(/\+/g, ''));
      if (hit) return { hit, value: vals.length ? sign * vals.reduce((a, b) => a + b, 0) / vals.length : null };
    }
    return null;
  };
  let r = tryOne(t, 1);
  if (r) return r;
  for (const [a, b] of [['減少', '增加'], ['增加', '減少'], ['更少', '更多'], ['更多', '更少']])
    if (t.includes(a) && (r = tryOne(t.replace(a, b), -1))) return r;
  return null;
}

function parse(raw, idx, bases) {
  const text = raw.replace(/\r/g, '').trim();
  const secs = text.split(/\n?-{6,}\n?/).map(s => s.split('\n').map(x => x.trim()).filter(Boolean)).filter(s => s.length);
  if (!secs.length || !/稀有度\s*[:：]/.test(text)) return { error: '這不是裝備文字。請在遊戲裡把滑鼠移到裝備上，按 Ctrl＋C，再貼到這裡。' };
  const it = { cls: '', rarity: '', name: '', base: '', cat: null, ilvl: null, props: {}, mods: [], unknown: [], corrupted: false };
  const names = [];
  for (const l of secs[0]) {
    let m;
    if ((m = l.match(/^物品種類\s*[:：]\s*(.+)$/))) it.cls = m[1];
    else if ((m = l.match(/^稀有度\s*[:：]\s*(.+)$/))) it.rarity = RAR[m[1].trim()] || m[1].trim();
    else if (!/^你無法使用/.test(l)) names.push(l);
  }
  if (!['normal', 'magic', 'rare', 'unique'].includes(it.rarity)) return { error: '目前只支援裝備、珠寶、藥劑和碑牌。通貨和寶石請用遊戲裡的通貨交易所看價格。' };
  const strip = s => s.replace(/^(精良的|卓越的?)\s*/, '');
  if (names.length > 1) { it.name = names[0]; it.base = strip(names[1]); }
  else { it.name = names[0] || ''; it.base = strip(names[0] || ''); if (bases) { const b = bases.filter(x => it.base.includes(x)).sort((a, c) => c.length - a.length)[0]; if (b) it.base = b; } }
  for (const [re, c] of CAT) if (re.test(it.cls)) { it.cat = c; break; }
  if (!it.cat) for (const [re, c] of CAT) if (re.test(it.base)) { it.cat = c; break; }
  it.corrupted = /^已汙染$/m.test(text);
  { const m = text.match(/~(?:b\/o|price)\s+([\d.]+)(?:\/([\d.]+))?\s+([\w'-]+)/); if (m) it.ask = { amount: +m[1] / (m[2] ? +m[2] : 1), cur: m[3] }; }
  if (/^未鑑定$/m.test(text)) return { ...it, error: '這件還沒鑑定，先鑑定再查。' };
  const seen = new Set();
  for (const sec of secs.slice(1)) {
    let head = null;
    if (sec.some(l => /^需求\s*([:：]|$)/.test(l))) continue;
    for (let i = 0; i < sec.length; i++) {
      let l = sec[i], m;
      if ((m = l.match(/^\{\s*(.+?)\s*\}$/))) {
        const h = m[1]; head = /固定詞綴|固性/.test(h) ? 'implicit' : /附魔/.test(h) ? 'enchant' : /符文|增幅|增強/.test(h) ? 'rune' : 'explicit';
        const tier = h.match(/階[級層]\s*[:：]\s*(\d+)/); it._tier = tier ? +tier[1] : null; it._side = /前綴/.test(h) ? '前' : /後綴/.test(h) ? '後' : ''; continue;
      }
      if (PROP.test(l)) {
        const [k, v] = l.split(/\s*[:：]\s*/); const kk = k.replace('護甲值', '護甲').replace('閃避值', '閃避');
        if (k === '物品等級') it.ilvl = num(v);
        else if (/傷害$/.test(k)) { const ns = (v.match(/\d+(?:\.\d+)?/g) || []).map(Number); let s = 0; for (let j = 0; j + 1 < ns.length; j += 2) s += (ns[j] + ns[j + 1]) / 2; it.props[kk] = s; }
        else it.props[kk] = num(v);
        continue;
      }
      let type = head, src = ''; const span = spanOf(l);
      l = l.replace(/\s*[—-]\s*無法變動的值$/, '').replace(ROLL, '$1');
      if ((m = l.match(/\s*[（(]([a-zA-Z]+|[^\s()（）]{2,4})[)）]$/)) && TAG[m[1].toLowerCase()]) { type = TAG[m[1].toLowerCase()]; src = SRC[m[1].toLowerCase()] || ''; l = l.slice(0, m.index); }
      let r = null, used = 0;
      for (let n = Math.min(4, sec.length - i); n >= 1; n--) {
        const joined = [l, ...sec.slice(i + 1, i + n).map(x => x.replace(ROLL, '$1').replace(/\s*[（(](implicit|rune|enchant|crafted|desecrated|fractured)[)）]$/, ''))].join('');
        if (n > 1 && sec.slice(i + 1, i + n).some(x => x.startsWith('{'))) continue;
        if ((r = lookup(idx, joined))) { used = n - 1; l = clean([l, ...sec.slice(i + 1, i + n)].join('／')); break; }
      }
      if (!r) { if (head && /\d/.test(l) || type && type !== head) it.unknown.push(l); continue; }
      i += used;
      if (!type) type = r.hit.explicit ? 'explicit' : r.hit.implicit ? 'implicit' : Object.keys(r.hit)[0];
      if (type === 'explicit' && !EXP.some(t => r.hit[t])) type = Object.keys(r.hit)[0];
      const id = type + key(l); if (seen.has(id)) continue; seen.add(id);
      const hs = [...new Set((type === 'explicit' ? EXP : [type]).flatMap(t => r.hit[t] || []))];
      it.mods.push({ type, src, span, text: l, value: r.value, hashes: hs, hit: r.hit, on: type === 'explicit' && !JUNK.test(l), tier: it._tier, side: it._side });
    }
    it._tier = null; it._side = '';
  }
  it.work = ownWork(it, text);
  if (it.rarity === 'normal' && !it.mods.some(m => m.type === 'explicit')) it.plain = true;
  if (/^weapon/.test(it.cat || '')) {
    const a = it.props['每秒攻擊次數'] || 0; it.dps = a ? { p: (it.props['物理傷害'] || 0) * a, e: ['元素傷害', '火焰傷害', '冰冷傷害', '閃電傷害', '混沌傷害'].reduce((s, k) => s + (it.props[k] || 0), 0) * a } : null;
  }
  return it;
}

const range = (v, lo, hi) => v >= 0 ? { min: +(v * lo).toFixed(2), max: +(v * hi).toFixed(2) } : { min: +(v * hi).toFixed(2), max: +(v * lo).toFixed(2) };

/* 由嚴到寬的搜尋步驟 */
// 比較用的尺度：傳奇有浮動範圍時用範圍的一半，避免 +2 對 +5、或正負抗性被當成天差地別
const den = (it, m) => Math.max(Math.abs(m.value || 0), it.rarity === 'unique' ? (m.span || 0) / 2 : 0, 1);
function plan(it) {
  const mods = it.mods.filter(m => m.on);
  const n = mods.length, out = [];
  const tf = { filters: {} };
  if (it.rarity === 'unique') tf.filters.rarity = { option: 'unique' };
  else { if (it.cat) tf.filters.category = { option: it.cat }; tf.filters.rarity = { option: it.plain ? 'normal' : 'nonunique' }; }
  const eq = {};
  const P = it.props;
  if (it.rarity !== 'unique') {
    if (P['護甲'] > 50) eq.ar = P['護甲']; if (P['閃避'] > 50) eq.ev = P['閃避']; if (P['能量護盾'] > 20) eq.es = P['能量護盾'];
    if (it.cat === 'weapon.sceptre' && P['精魂']) eq.spirit = P['精魂'];
    if (it.dps && it.dps.p > 40) eq.pdps = it.dps.p; if (it.dps && it.dps.e > 40) eq.edps = it.dps.e;
  }
  const build = (need, lo, hi, useEq, label) => {
    const q = { query: { status: { option: 'securable' }, stats: [], filters: { type_filters: JSON.parse(JSON.stringify(tf)) } }, sort: { price: 'asc' } };
    if (it.rarity === 'unique') { q.query.name = it.name; q.query.type = it.base; }
    else if (it.plain || !it.cat) q.query.type = it.base;
    if (it.plain && it.ilvl) q.query.filters.type_filters.filters.ilvl = { min: it.ilvl >= 82 ? 82 : it.ilvl >= 75 ? 75 : null };
    if (need > 0) {
      const fs = [];
      // 市集的 explicit 條件已包含破裂、褻瀆、已工藝（實測），重複列會超過複雜度上限，還會一條算兩次
      for (const m of mods) for (const t of (m.type === 'explicit' ? (m.hit.explicit ? ['explicit'] : EXP) : [m.type])) for (const h of m.hit[t] || []) {
        const f = { id: t + '.' + h }; if (m.value !== null) { if (it.rarity === 'unique' && m.span || m.value < 0) { const d = den(it, m); f.value = { min: Math.floor(m.value - (1 - lo) * d), max: Math.ceil(m.value + (hi - 1) * d) }; } else f.value = range(m.value, lo, hi); } fs.push(f);
      }
      q.query.stats.push({ type: 'count', value: { min: need }, filters: fs });
    }
    if (useEq && Object.keys(eq).length) { q.query.filters.equipment_filters = { filters: {} }; for (const k in eq) q.query.filters.equipment_filters.filters[k] = { min: Math.floor(eq[k] * lo) }; }
    out.push({ q, need, label });
  };
  if (it.rarity === 'unique') { if (n) build(n, .8, 1.3, false, '數值接近'); if (n > 3) build(Math.ceil(n * .6), .75, 1.4, false, '大部分接近'); build(0, 0, 0, false, '同名傳奇'); return out; }
  if (!n) { build(0, .85, 0, true, it.plain ? '同基底' : '同部位'); return out; }
  build(n, .85, 1.3, true, `${n} 條全中`);
  if (n > 1) build(n - 1, .8, 1.4, true, `中 ${n - 1} 條`);
  if (n > 2) build(n - 2, .75, 1.5, true, `中 ${n - 2} 條`);
  if (n > 3) build(Math.max(2, n - 3), .7, 1.7, false, `中 ${Math.max(2, n - 3)} 條`);
  return out;
}

// 看得出來的加工痕跡
const tally = l => { const c = {}; for (const s of l) if (s) c[s] = (c[s] || 0) + 1; return Object.entries(c).map(([k, n]) => n > 1 ? `${k} ${n} 條` : k); };
function ownWork(it, text) {
  const w = tally(it.mods.map(m => m.src)), q = it.props['品質']; if (q) w.push(`品質 ${q}%`);
  const r = it.mods.filter(m => m.type === 'rune').length; if (r) w.push('有插符文');
  if (/^(已?雙重腐化|雙重汙染)$/m.test(text)) w.push('雙重腐化'); else if (it.corrupted) w.push('已汙染');
  if (/^已?聖化$/m.test(text)) w.push('聖化'); if (/^已複製$/m.test(text)) w.push('已複製'); return w;
}
const srcOf = x => !x.flags ? '' : x.flags.fractured ? x.flags.forgemarked ? '熔爐標記' : '破裂' : x.flags.desecrated ? '褻瀆' : x.flags.crafted ? '已工藝' : '';
function workOf(item) {
  const ex = item.explicitMods || [], one = new Map(); // 同一條詞綴會拆成好幾行，只算一次
  ex.forEach((m, i) => { const s = srcOf(m); if (s) one.set(s + ((m.mods || []).map(z => z.tier + z.name).join() || i), s); }); const w = tally([...one.values()]);
  const v = (item.veiledMods || []).length; if (v) w.push('褻瀆未揭露');
  const q = (item.properties || []).find(p => clean(p.name) === '品質'); if (q && q.values[0]) w.push(`品質 ${num(q.values[0][0])}%`);
  const s = (item.sockets || []).length, on = (item.socketedItems || []).filter(z => Number.isInteger(z.socket)); // 有插槽編號的才是符文類，其餘是裝備自帶技能
  if (on.length) w.push(`插了 ${on.map(z => z.baseType).join('、')}`); if (s > on.length) w.push(`${s - on.length} 個空插槽`);
  const lock = item.corrupted || item.sanctified || item.mirrored || item.duplicated;
  if (item.doubleCorrupted) w.push('雙重腐化'); else if (item.corrupted) w.push('已汙染'); if (item.sanctified) w.push('聖化'); if (item.mirrored || item.duplicated) w.push('已複製');
  // 稀有裝備前綴、後綴各最多 3 條；混合詞綴會拆成兩行，用名稱和階級去重
  let free = null; if (item.rarity === 'rare' || item.frameType === 2) if (!lock && !/珠寶|稜鏡/.test(item.baseType || '')) {
    const S = new Set(); let known = true; for (const m of ex) { if (!(m.mods || []).length) known = false; for (const z of m.mods || []) z.tier ? S.add(z.tier + z.name + z.level) : known = false; }
    for (const m of item.veiledMods || []) S.add((/前綴/.test(m.description) ? 'P' : 'S') + 'v');
    if (known && S.size) { const n = c => Math.max(0, 3 - [...S].filter(z => z[0] === c).length), p = n('P'), q2 = n('S'); free = [p && `前綴空 ${p}`, q2 && `後綴空 ${q2}`].filter(Boolean).join('、'); }
  }
  return { work: w, lock: !!lock, free };
}
const modInfo = x => ({ src: srcOf(x), tier: (x.mods || []).filter(z => z.tier).map(z => z.tier.replace(/^P/, '前綴 ').replace(/^S/, '後綴 ') + ' 階' + (srcOf(x) && z.name ? `・${z.name}` : '')).join('＋') });

function readMods(item) {
  const m = new Map(), list = [];
  for (const k of Object.keys(item)) if (/Mods$/.test(k) && Array.isArray(item[k])) for (const x of item[k]) {
    const d = typeof x === 'string' ? x : x.description, h = typeof x === 'string' ? '' : (x.hash || '');
    const p = h.split('.'), type = p[1] || k.replace('Mods', ''), hash = p.slice(2).join('.');
    const t = clean(d).replace(/\n/g, '／');
    const ns = (t.match(NUM) || []).map(Number);
    const inf = typeof x === 'string' ? {} : modInfo(x); list.push({ type, text: t, hash, ...inf });
    if (hash) m.set((type === 'implicit' || type === 'enchant' || type === 'rune' ? type : 'explicit') + hash, { text: t, ns, ...inf });
  }
  return { m, list };
}

const short = t => clean(t).replace(NUM, '').replace(/[%#]/g, '').replace(/^(增加|減少|有)/, '').replace(/至點|^點|^個/, '').replace(/／.*/, '').trim();
const avgOf = t => { const n = (t.match(NUM) || []).map(Number); return n.length ? n.reduce((x, y) => x + y, 0) / n.length : null; };
function similarity(it, item, idx) {
  const R = readMods(item), rows = []; let sum = 0, on = 0, full = true;
  for (const m of it.mods) {
    if (m.type === 'rune' || m.type === 'enchant') continue;
    let got = null; for (const h of m.hashes) got = got || R.m.get(m.type + h);
    const mine = m.value; let his = null, s = 0;
    if (got) { const l = idx && lookup(idx, got.text); his = l && l.value !== null ? l.value : avgOf(got.text); s = mine === null || his === null ? 1 : Math.max(.4, 1 - .65 * Math.abs(his - mine) / den(it, m)); }
    if (m.on) { sum += s; on++; }
    if (m.on && !(got && (mine === null || his === null || LOWER.test(m.text) || his >= mine - .2 * den(it, m)))) full = false;
    rows.push({ src: got && got.src, tier: got && got.tier, mySrc: m.src, text: m.text, name: short(m.text), type: m.type, on: m.on, got: got && got.text, mine, his, diff: got && mine !== null && his !== null ? +(his - mine).toFixed(1) : null, pct: /%/.test(m.text), low: LOWER.test(m.text) });
  }
  const props = [], ex = item.extended || {}, P = {};
  for (const p of item.properties || []) if (p.values && p.values[0]) P[clean(p.name).replace('護甲值', '護甲').replace('閃避值', '閃避')] = num(p.values[0][0]);
  const add = (n, a, b) => { if (a || b) props.push({ name: n, mine: Math.round(a || 0), his: Math.round(b || 0), diff: Math.round((b || 0) - (a || 0)) }); };
  if (/^armour/.test(it.cat || '')) for (const k of ['護甲', '閃避', '能量護盾']) add(k, it.props[k], P[k]);
  if (it.cat === 'weapon.sceptre') add('精魂', it.props['精魂'], P['精魂']);
  if (it.dps) { add('物理每秒傷害', it.dps.p, ex.pdps); add('元素每秒傷害', it.dps.e, ex.edps); }
  const base = item.baseType === it.base || item.typeLine === it.base ? 1 : 0;
  return { pct: Math.round((on ? sum / on * .94 + base * .06 : .8 + base * .2) * 100), full: full && on > 0, rows, props, list: R.list, craft: workOf(item) };
}
/* poe2db 台服通貨交易所紀錄 → 1 個該通貨值多少（每小時） */
function parseMarket(html) {
  const txt = html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' '), pairs = [];
  const E = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), N = s => +s.replace(/,/g, '');
  for (const m of html.matchAll(/setOption\((\{[\s\S]*?\})\);\s*\}\)/g)) {
    let o; try { o = JSON.parse(m[1]); } catch { continue; }
    const t = (o.title && o.title.text || '').match(/^(.+) <-> (.+) hour$/); if (!t) continue;
    const [, a, b] = t; let v = null;
    let q = txt.match(new RegExp('(?:^|\\s)([\\d.,]+) ' + E(a) + ' ([\\d.,]+) ' + E(b))); if (q) v = N(q[2]) / N(q[1]);
    else if ((q = txt.match(new RegExp('(?:^|\\s)([\\d.,]+) ' + E(b) + ' ([\\d.,]+) ' + E(a))))) v = N(q[1]) / N(q[2]);
    const x = o.xAxis[0].data, d = o.series[0].data, w = o.series[1].data;
    let hrs = x.map((k, i) => ({ t: Date.parse(k.replace(/^(\S+) (\S+) GMT\+8$/, '$1T$2+08:00')), p: +d[i], n: +w[i] })).filter(h => h.p > 0 && h.t);
    if (!hrs.length) continue;
    if (v) { const c = hrs.slice(-24).map(h => Math.log(h.p)).sort((p, r) => p - r), mid = c[c.length >> 1]; if (Math.abs(-mid - Math.log(v)) < Math.abs(mid - Math.log(v))) hrs = hrs.map(h => ({ ...h, p: 1 / h.p })); }
    const last = hrs[hrs.length - 1].t, day = hrs.filter(h => h.t > last - 864e5);
    // 單筆離譜成交（跟當天中位數差 3 倍以上）不列入
    const md = day.map(h => h.p).sort((p, r) => p - r)[day.length >> 1], ok = day.filter(h => h.p < md * 3 && h.p > md / 3), sum = l => l.reduce((s, h) => s + h.n, 0), vw = l => l.reduce((s, h) => s + h.p * h.n, 0) / Math.max(sum(l), 1e-9);
    const rec = ok.slice(-3), ps = ok.map(h => h.p).sort((p, r) => p - r); if (!ok.length) continue;
    pairs.push({ quote: b, now: vw(rec), avg: v || vw(ok), low: quant(ps, .1), high: quant(ps, .9), vol: sum(day), last, hours: ok });
  }
  return pairs;
}
const quant = function (a, p) { const i = (a.length - 1) * p, l = Math.floor(i); return a[l] + (a[Math.min(l + 1, a.length - 1)] - a[l]) * (i - l); };
// 分兩層看：條件全中的、差一點的。全中的太少時不硬湊成一個數字，兩層都交代。
function trim(rows) { const p = rows.map(x => x.div).sort((a, b) => a - b); if (!p.length) return []; const med = quant(p, .5); let k = p.filter(x => x <= med * 4); if (k.length >= 5 && k[0] < k[1] * .35) k = k.slice(1); return k; }
function estimate(rows) {
  const ok = rows.filter(x => x.div !== null), full = ok.filter(x => x.full).slice(0, 12), rest = ok.filter(x => !x.full), best = Math.max(0, ...rest.map(x => x.pct));
  let near = rest.filter(x => x.pct >= Math.max(55, best - 15)).slice(0, 12); if (near.length < 3) near = rest.slice(0, 10);
  const nk = trim(near), fk = trim(full); if (!nk.length && !fk.length) return null;
  const tier = full.length >= 6 ? 'full' : full.length ? 'few' : 'near', use = tier === 'near' ? near : full, k = tier === 'near' ? nk : fk;
  const avg = use.reduce((s, x) => s + x.pct, 0) / use.length, spread = quant(k, .75) / Math.max(quant(k, .25), 1e-6);
  const conf = tier === 'full' && avg >= 80 && spread <= 2.2 ? '高' : tier !== 'few' && k.length >= 4 && avg >= 65 && spread <= 4 ? '中' : '低';
  const lo = tier === 'few' ? k[0] : quant(k, .2), hi = tier === 'few' ? quant(k, .5) : quant(k, .55);
  return { tier, quick: k[0], low: lo, high: hi, n: k.length, dropped: use.length - k.length, avg: Math.round(avg), conf, full: full.length, near: tier !== 'near' && nk.length ? { n: nk.length, low: quant(nk, .2), high: quant(nk, .55) } : null };
}

const api = { buildIndex, lookup, parse, plan, similarity, parseMarket, estimate, clean, key };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
