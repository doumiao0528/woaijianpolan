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

/* ---- 碑牌行情 ---- */
const TT = { 2219129443: '裂痕', 2369421690: '深淵', 3879011313: '譫妄', 1714888636: '探險', 4041853756: '輻照', 3035440454: '神廟', 3376302538: '總督', 3166002380: '祭祀' };
// 詞條用遊戲正式文字，* 之間是畫面上要亮起來的重點
const TABS = ['裂痕', '深淵', '譫妄', '探險', '輻照', '神廟', '總督', '祭祀'], TDIC = {"28208665": "地圖內的祭祀神壇所*延遲的恩惠之物出現速度*加快26～40%", "57434274": "增加12～18%地圖內所獲取的*經驗量*", "120737942": "地圖內的祭祀神壇可以*額外重骰*1～3次", "159726667": "增加18～30%區域中*被獻祭*至祭祀神壇的*怪物所賦予的貢禮*", "181823691": "地圖中的探險含有1～2個*埋藏的保險箱*", "231864447": "地圖內含有額外的2～3個*稀有箱子*", "243380454": "地圖內的深淵生成2～3隻*額外稀有怪物*", "267210597": "增加70～100%地圖內有含有*召喚法陣的機率*", "358129101": "地圖內含有1個*額外阿茲莫里魂靈*", "395808938": "地圖內含有額外的一個*精髓*", "2162684861": "地圖內含有額外的1～2個*精髓*", "472809816": "增加30～60%地圖內找到的*胎贈數量*", "551040294": "增加15～30%地圖內的譫妄生成*破碎之鏡*", "588512487": "地圖有1個*額外變動詞綴*", "632698321": "增加25～50%地圖內的瓦爾烽塔*召喚額外怪物的機率*", "664606484": "每有一個*已關閉的坑洞*，增加8～12%*深淵怪物效用*，最多100%", "689816330": "增加70～100%地圖內含有*神殿的機率*", "775597083": "地圖內含有額外的1～2個*阿茲莫里魂靈*", "779964546": "探險擁有+30～40%滿溢機率*複製地圖中的符文怪物*", "890040946": "增加10～30%地圖內瓦爾烽塔周遭的*怪物群大小*", "900933517": "地圖中的譫妄迷霧增加10～30%*裂鏡碎片的生成量*", "937291386": "地圖內的祭祀神壇有4～6%機率*不消耗貢禮*", "944630113": "增加20～30%地圖內的*深淵生成的怪物數量*", "1031644647": "地圖內的祭祀神壇所*復活的怪物*增加35～70%為*魔法怪物*的機率", "1070816711": "地圖內含有*額外一道深淵*", "1083387327": "增加15～25%地圖中的符文怪物所掉落的*探險日誌數量*", "1109460697": "地圖中的探險含有1～2個*額外維里西姆守望*", "1183698646": "地圖中的探險含有1個額外*封存於冰霜中的頭目*", "1210760818": "增加5～15%地圖內*裂痕的怪物群大小*", "1276056105": "增加25～35%地圖內所獲取的*金幣數量*", "1345835998": "減少20～30%地圖內的祭祀神壇*所需的貢禮數量*", "1352729973": "增加70～100%地圖內含有*盜賊流亡者的機率*", "1359775981": "有30～60%機率擁有*一群額外怪物*在地圖內的瓦爾烽塔周遭", "1457896329": "增加20～30%*地圖頭目掉落的換界石*數量", "1468737867": "地圖內含有額外的一個*神殿*", "3042527515": "地圖內含有額外的1～2個*神殿*", "1640965354": "增加15～25%地圖內含有的*符文怪物印記的數量*", "1710200734": "增加20～30%來自地圖內深淵的*褻瀆通貨掉落機率*", "1769611692": "地圖中的譫妄會增加15～30%*玩家的譫妄程度*", "1825943485": "增加70～100%地圖內含有*精髓的機率*", "1940774881": "有5～10%機率從地圖內的瓦爾烽塔獲得額外一個*額外水晶*", "2017682521": "增加5～7%地圖內的*怪物群大小*", "2065500219": "增加10～15%*怪物的效用*", "2282052746": "減少20～30%地圖內的祭祀神壇*重骰所需的貢禮*數量", "2306002879": "增加8～12%地圖內找到的*物品稀有度*", "2323782229": "地圖內的譫妄迷霧在*擊殺稀有怪物時會暫停*1～4秒", "2433436306": "增加20～50%地圖內的不穩定裂痕含有*烈許的統領．弗倫的機率*", "2514439422": "增加35～60%地圖內瓦爾烽塔的*寶箱為稀有的機率*", "2722831300": "地圖內的深淵增加有10～20%機率*前往無盡深淵*", "2777224821": "增加30～40%地圖內找到的*換界石數量*", "2778285247": "增加30～60%地圖內找到的*巢裔之血數量*", "2789248444": "地圖內的深淵怪物增加20～30%*擁有深淵詞綴的機率*", "2839545956": "地圖內含有額外的一個*召喚法陣*", "2852112245": "地圖中的探險含有1～2個*瓦爾遺物*", "2889272422": "地圖內有10～30%機率掉落*高一等級的胎贈*", "2890355696": "地圖有20～40%機率*包含4道額外深淵*", "2895378479": "增加5～20%地圖內*稀有裂痕怪物的效用*", "2905096233": "增加15～25%地圖中的*探險怪物稀有度*", "3039133122": "增加5～10%地圖中*探險炸藥的範圍效果*", "3040603554": "地圖內含有額外的1～2個*保險箱*", "3119172063": "增加13～20%*地圖頭目的掉落物品數量*", "3226351972": "地圖內含有的*譫妄迷霧*會在消散前*額外持續*6～11秒", "3240183538": "地圖內含有額外的一個*保險箱*", "3294218801": "地圖內的瓦爾烽塔周遭擁有*額外1群怪物*", "3350944114": "減少20～27%地圖內的*譫妄迷霧消散速度*", "3371085671": "*傳奇怪物*會擁有1個*額外的詞綴*", "3465791711": "增加15～30%地圖內的*譫妄怪物怪物群大小*", "3520418269": "增加15～25%維里西姆遺物怪物*掉落的維里西姆*", "3550168289": "地圖內含有1名*額外盜賊流亡者*", "3653794255": "探險擁有+30～40%滿溢機率含有*額外一個維里西姆遺物*", "3762913035": "地圖內的*不穩定裂痕*會在穩定後生成1～2名*額外稀有怪物*", "3793155082": "增加25～35%地圖含有的*稀有怪物數量*", "3815617979": "增加70～100%地圖內有含有*阿茲莫里魂靈的機率*", "3836551197": "增加15～30%地圖內掉落的*幻像斷片數量*", "3860150265": "增加40～80%*地圖頭目賦予的經驗*", "3871299443": "地圖中的*維里西姆遺物*擁有+25～35%機率添加一條*額外符文詞綴*", "3873704640": "增加30～40%地圖含有的*魔法怪物*", "3937291366": "有10～25%機率為地圖新增一名*瓦爾烽塔傳奇怪物*", "3962960008": "地圖內的譫妄有15～30%更多機率生成*傳奇頭目*", "3963944561": "地圖中首1～2名*出土的符文怪物會是稀有怪物*", "3979184174": "地圖內的祭祀神壇所*復活的怪物*增加25～40%為*稀有怪物*的機率", "4142653832": "地圖增加15～20%*怪物稀有度*", "4219853180": "增加35～70%地圖內的祭祀神壇*獎勵為預兆的機率*", "4255069232": "增加35～60%*地圖頭目掉落物品的稀有度*", "4256531808": "地圖內的深淵*坑洞*有*兩倍機率含有獎勵*", "4279535856": "增加70～100%地圖內有含有*保險箱的機率*"};
// 2026-12-28 17:25 的行情，第一次打開先顯示；只適用同一個聯盟
const TSEED = { at: 1798449900000, league: '瓦爾克拉斯征服者', d: {"裂痕":{"b":0.17,"n":2051,"a":[[3762913035,1,3.44,1,2,59],[2065500219,0,1.64,0.34,2,42],[4142653832,0,1.63,0.23,1,31],[472809816,1,1.43,0.38,2,37],[2306002879,0,1.34,0.34,1,44],[2778285247,1,1.25,0.34,1,45],[358129101,0,1.21,0.84,2,5],[2889272422,1,1.16,0.23,1,14],[689816330,1,1.04,0.1,0.34,9],[231864447,0,1,0.34,1,25],[57434274,0,0.97,0.23,1,34],[3873704640,0,0.86,0.17,1,19],[2895378479,1,0.86,0.17,0.34,27],[1276056105,0,0.85,0.27,1,32],[2433436306,1,0.85,0.34,1,20],[2017682521,0,0.84,0.34,0.34,6],[3793155082,0,0.78,0.23,1,29],[4279535856,1,0.78,0.34,1,8],[2777224821,1,0.68,0.34,1,14],[1210760818,1,0.58,0.17,0.34,13],[1352729973,1,0.55,0.17,0.34,7],[3815617979,1,0.52,0.1,0.17,6],[1825943485,1,0.52,0.13,0.34,5]],"c":[[2895378479,3762913035,3,9,8],[3762913035,4142653832,2,8,9],[2065500219,57434274,3,3,7],[3762913035,2065500219,1,3,20],[2065500219,472809816,1,3,9],[3762913035,231864447,1,3,10],[472809816,2778285247,2,2,13],[2065500219,2889272422,1,2,6]]},"深淵":{"b":0.3,"n":2434,"a":[[588512487,1,2.16,3,7,7],[2722831300,1,2,1.01,2,77],[2065500219,0,1.63,2,2,50],[944630113,1,1.43,1,2,19],[3550168289,0,1.43,1,3,4],[2789248444,1,1.4,1,2,27],[664606484,1,1.36,2,3,15],[3793155082,0,1.3,1,2,19],[4142653832,0,1.12,1,2,33],[1710200734,1,1.12,1,2,24],[57434274,0,1.1,1,1,24],[267210597,1,1.04,0.27,0.84,4],[2777224821,1,0.99,0.95,2,6],[2017682521,0,0.99,1,1.17,9],[1070816711,1,0.99,1,2,9],[4256531808,1,0.97,0.5,1,11],[243380454,1,0.96,0.67,1,20],[1276056105,0,0.88,1,2,36],[358129101,0,0.88,0.84,1,4],[231864447,0,0.85,1,2,8],[2306002879,0,0.84,1,2,35],[3873704640,0,0.77,0.67,1,16],[2890355696,1,0.76,0.27,0.95,9],[395808938,0,0.75,0.5,0.84,4]],"c":[[1710200734,2065500219,4,5,11],[1276056105,588512487,3,5,4],[2722831300,664606484,3,5,7],[1710200734,2722831300,3,4,13],[2065500219,57434274,3,3,7],[2065500219,4142653832,2,3,9],[2722831300,3793155082,1,3,11],[2722831300,2065500219,2,2,37]]},"譫妄":{"b":0.5,"n":1261,"a":[[3793155082,0,1.87,1,5,13],[3962960008,1,1.62,1,2,47],[2065500219,0,1.52,1,3,34],[3350944114,1,1.37,2,4,11],[1769611692,1,1.3,1,1,9],[900933517,1,1.19,1,3,10],[551040294,1,1.18,1,2,22],[3226351972,1,1.17,1,2,10],[3836551197,1,1.16,1,2,31],[4142653832,0,1.16,1,2,13],[1276056105,0,1.04,1,2,24],[3465791711,1,0.95,0.54,1,19],[2017682521,0,0.86,1,1,13],[3873704640,0,0.85,1,1,12],[231864447,0,0.85,0.54,1,11],[2306002879,0,0.83,1,2,34],[1825943485,1,0.8,1,1,5],[57434274,0,0.78,1,1,33],[689816330,1,0.74,0.17,1,7],[2777224821,1,0.62,1,1,9],[358129101,0,0.6,0.34,1,6]],"c":[[3793155082,3836551197,3,5,4],[2065500219,1769611692,3,4,6],[3873704640,3962960008,1,4,8],[2065500219,57434274,3,3,6],[3836551197,4142653832,2,3,6],[1276056105,3836551197,2,3,6],[3962960008,2065500219,1,3,17]]},"探險":{"b":0.03,"n":6767,"a":[[3653794255,1,18.16,2,7,57],[588512487,1,4.59,1,1,6],[3871299443,1,3.6,1,1,15],[2852112245,1,2.56,0.1,1,21],[779964546,1,2.51,1,2,25],[1109460697,1,2.5,0.34,1,5],[2065500219,0,2.14,0.05,0.84,68],[3793155082,0,1.71,0.1,1,56],[2017682521,0,1.26,0.34,0.67,14],[3873704640,0,1.23,0.05,1,30],[2306002879,0,1.19,0.05,0.34,44],[4142653832,0,1.16,0.05,0.67,39],[2905096233,1,1.02,0.05,1,14],[358129101,0,0.98,0.03,0.17,8],[231864447,0,0.9,0.05,1,21],[57434274,0,0.83,0.05,0.34,51],[267210597,1,0.75,0.34,1,8],[4279535856,1,0.75,0.05,0.1,9],[3520418269,1,0.74,0.05,1,51],[2777224821,1,0.74,0.01,0.34,17],[1083387327,1,0.71,0.03,0.34,7],[1276056105,0,0.68,0.05,0.1,56],[1183698646,1,0.66,0.01,1,13],[395808938,0,0.65,0.01,0.1,6],[3039133122,1,0.58,0.05,0.17,44],[3963944561,1,0.57,0.05,0.17,9],[689816330,1,0.51,0.05,0.1,14],[2839545956,0,0.43,0.01,0.01,6],[1640965354,1,0.35,0.01,0.05,48],[3815617979,1,0.34,0.05,0.05,7],[1825943485,1,0.28,0.01,0.1,9],[181823691,1,0.25,0.01,0.05,12],[1352729973,1,0.25,0.01,0.01,6]],"c":[[3653794255,779964546,10,15,5],[3793155082,3653794255,5,15,25],[2065500219,3653794255,10,14,11],[4142653832,3653794255,10,10,7],[3520418269,3653794255,3,10,14],[57434274,3653794255,2,7,20],[2065500219,779964546,2,2,10]]},"輻照":{"b":0.34,"n":2310,"a":[[588512487,1,8.14,6,9,37],[2065500219,0,1.71,0.94,1,61],[3371085671,1,1.34,0.34,1,14],[3793155082,0,1.26,1,2,24],[267210597,1,1.26,0.97,1,24],[57434274,0,1.22,1,1,21],[3240183538,1,1.2,0.17,1,6],[4142653832,0,1.01,0.64,1,41],[2777224821,1,0.98,0.34,1,56],[1468737867,1,0.91,0.17,1,12],[1352729973,1,0.88,0.34,0.34,11],[2017682521,0,0.87,0.1,0.17,11],[1825943485,1,0.87,0.67,1,22],[3815617979,1,0.79,0.07,0.34,18],[231864447,0,0.77,0.1,1,12],[689816330,1,0.73,0.17,1,35],[2306002879,0,0.7,0.17,1,42],[4279535856,1,0.69,0.1,0.34,15],[1276056105,0,0.56,0.17,0.34,22],[3873704640,0,0.46,0.07,0.1,9]],"c":[[3371085671,588512487,12,12,4],[2065500219,588512487,9,12,15],[588512487,689816330,8,11,4],[4142653832,588512487,6,9,12],[3793155082,588512487,6,8,9],[2306002879,588512487,6,8,10],[2777224821,588512487,5,6,10],[1276056105,588512487,3,5,8]]},"神廟":{"b":0.03,"n":1450,"a":[[3371085671,1,5.39,0.84,1,23],[1940774881,1,4.99,0.6,1,40],[588512487,1,4.14,1,2,13],[3550168289,0,1.98,1,1,6],[2065500219,0,1.46,0.07,0.17,47],[4142653832,0,1.31,0.03,0.17,40],[2017682521,0,1.3,0.07,0.17,18],[267210597,1,1.17,0.03,0.03,7],[3815617979,1,1.01,0.03,0.34,11],[231864447,0,0.98,0.03,0.1,28],[57434274,0,0.94,0.03,0.07,47],[3240183538,1,0.92,0.1,0.17,4],[2839545956,0,0.91,0.03,0.1,7],[2306002879,0,0.85,0.03,0.03,58],[3793155082,0,0.85,0.03,0.1,20],[689816330,1,0.83,0.03,0.07,16],[3873704640,0,0.83,0.03,0.03,19],[3937291366,1,0.8,0.03,0.07,38],[2777224821,1,0.77,0.03,0.07,31],[358129101,0,0.77,0.03,0.03,5],[395808938,0,0.75,0.03,0.03,7],[1359775981,1,0.73,0.03,0.07,35],[890040946,1,0.7,0.03,0.07,43],[1825943485,1,0.63,0.03,0.07,7],[1276056105,0,0.61,0.03,0.03,43],[2514439422,1,0.57,0.03,0.03,18],[632698321,1,0.55,0.03,0.03,33],[1468737867,1,0.49,0.03,0.03,6],[4279535856,1,0.4,0.03,0.03,11]],"c":[[3371085671,890040946,2,3,4],[2017682521,3371085671,1,3,4],[2306002879,588512487,1.34,2,5],[2306002879,3371085671,1.28,2,6],[3371085671,57434274,1,2,7],[3371085671,4142653832,1,2,5],[1276056105,1940774881,1,1,11]]},"總督":{"b":1,"n":723,"a":[[775597083,1,3.76,3,6,12],[358129101,0,2.12,2,3,12],[588512487,1,2.09,4,5,4],[2306002879,0,1.69,1,2,34],[2777224821,1,1.67,2,2,25],[3119172063,1,1.66,1,2,48],[4255069232,1,1.43,1,2,31],[2065500219,0,1.4,0.34,2,48],[267210597,1,1.22,1,1,8],[4279535856,1,1.17,1,1,9],[4142653832,0,1.15,0.67,1,34],[3550168289,0,1.09,1,1,7],[1457896329,1,1,0.34,2,19],[2017682521,0,0.93,0.1,2,15],[57434274,0,0.85,0.34,2,21],[231864447,0,0.83,0.1,2,15],[3240183538,1,0.83,0.1,0.27,4],[395808938,0,0.77,1.01,2,4],[689816330,1,0.72,0.17,1,11],[3793155082,0,0.72,0.23,0.34,15],[1276056105,0,0.59,0.23,1,27],[3860150265,1,0.56,0.3,1,38],[1825943485,1,0.54,0.17,0.67,13],[3873704640,0,0.5,0.3,0.5,17],[3042527515,1,0.5,0.17,0.34,6],[3815617979,1,0.44,0.1,0.34,7]],"c":[[2306002879,2777224821,5,8,4],[2065500219,775597083,3,8,6],[2777224821,3119172063,2,8,5],[2065500219,4142653832,1,4,9],[2065500219,3119172063,1,4,10],[1457896329,2065500219,2,3,10],[1457896329,2306002879,2,3,6],[2065500219,2777224821,2,2,9]]},"祭祀":{"b":0.27,"n":2599,"a":[[120737942,1,12.92,6,7,19],[4219853180,1,4.33,1,1.01,59],[1345835998,1,2.31,0.34,2,25],[4142653832,0,1.23,0.13,1.01,32],[231864447,0,1.15,0.17,1,22],[358129101,0,1.09,0.1,0.34,6],[2017682521,0,1.08,0.1,0.17,21],[2065500219,0,1.04,0.1,0.7,47],[2306002879,0,1.02,0.27,1,40],[57434274,0,1,0.1,0.54,32],[2282052746,1,0.99,0.17,0.54,33],[3873704640,0,0.97,0.1,0.34,20],[1276056105,0,0.9,0.1,1,44],[689816330,1,0.88,0.1,1.01,9],[937291386,1,0.78,0.1,1.17,5],[3979184174,1,0.74,0.1,0.1,14],[159726667,1,0.71,0.1,0.27,33],[28208665,1,0.7,0.1,0.1,11],[3793155082,0,0.7,0.1,0.27,23],[3815617979,1,0.64,0.1,0.1,7],[3240183538,1,0.63,0.1,0.17,7],[4279535856,1,0.63,0.1,1.01,6],[1031644647,1,0.61,0.1,0.17,20],[1825943485,1,0.55,0.1,0.1,10],[2777224821,1,0.53,0.1,0.17,19],[267210597,1,0.42,0.1,0.1,5]],"c":[[120737942,2065500219,5,8,7],[120737942,231864447,6,7,5],[120737942,2306002879,6,7,7],[120737942,57434274,5,6,4],[1345835998,4142653832,3,4,7],[1345835998,2282052746,2,3,6],[1345835998,4219853180,1,3,6],[231864447,4219853180,1,2,10]]}} };
// 熱度：上架 1 天內的件數、1～3 天平均每天還剩幾件；兩者相比就是「過一兩天還有幾成沒賣掉」。12/28 18:29 量的
const THEAT = { at: 1798453740000, league: '瓦爾克拉斯征服者', d: { 裂痕: [576, 1372], 深淵: [781, 1640], 譫妄: [505, 969], 探險: [2269, 3671], 輻照: [763, 1631], 神廟: [450, 1075], 總督: [287, 498], 祭祀: [972, 1622] } };
const theat = d => { const l = TABS.filter(t => d[t]).map(t => { const [a, b] = d[t]; return { t, left: a >= 20 ? Math.max(0, b - a) / 2 / a : null }; }), r = l.filter(x => x.left !== null).sort((x, y) => x.left - y.left); r.forEach((x, i) => { x.rank = i + 1; }); return l; };
const tname = (h, idxName) => TDIC[h] || String(idxName || '沒見過的詞條').replace(/\*/g, '');
const tseed = lg => lg !== TSEED.league ? {} : Object.fromEntries(TABS.map(t => { const s = TSEED.d[t]; return [t, { at: TSEED.at, n: s.n, base: s.b, plain: true,
  af: s.a.map(([h, k, x, lo, mid, n]) => ({ h: String(h), k, x, lo, mid, n })), co: s.c.map(([a, b, lo, mid, n]) => ({ a: [String(a), String(b)], lo, mid, n })) }]; }));
const TSTEP = [{ min: 0, take: 60 }, { min: 1, take: 60 }, { min: 3, take: 30 }]; // 全部、1 神聖石以上、3 神聖石以上；貴的比較少，要另外抽才看得到
function tabQuery(type, { min = 0, hs = [], sort = 'indexed', age } = {}) {
  const q = { query: { status: { option: 'securable' }, type: type + '碑牌', stats: [{ type: 'and', filters: hs.map(h => ({ id: 'explicit.stat_' + h })) }], filters: { type_filters: { filters: { category: { option: 'map.tablet' }, rarity: { option: 'nonunique' } } } } }, sort: sort === 'price' ? { price: 'asc' } : { indexed: 'desc' } };
  if (min) q.query.filters.trade_filters = { filters: { price: { option: 'divine', min } } }; if (age) q.query.filters.trade_filters = { filters: { indexed: { option: age } } }; return q;
}
// 一筆掛單 → 分析用的精簡列
function tabRow(x, rates) {
  const p = x.listing && x.listing.price, r = p && rates[p.currency]; if (!r || !(p.amount > 0)) return null; const m = [];
  for (const e of x.item.explicitMods || []) { const h = String(e.hash || '').split('stat_')[1], t = (e.mods || []).map(z => z.tier).find(Boolean) || ''; if (h && !m.some(z => z[0] === h)) m.push([h, t[0] === 'S' ? 1 : t[0] === 'P' ? 0 : -1]); }
  return { id: x.id, d: p.amount * r, b: p.currency !== 'divine' ? 0 : p.amount >= 3 ? 2 : p.amount >= 1 ? 1 : 0, s: x.listing.account.name, m, t: Date.now() };
}
const wq = (l, p) => { if (!l.length) return null; const a = [...l].sort((x, y) => x[0] - y[0]), T = a.reduce((s, x) => s + x[1], 0) * p; let c = 0; for (const x of a) if ((c += x[1]) >= T - 1e-9) return x[0]; return a[a.length - 1][0]; };
function solve(A, b) { const n = b.length; for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
  for (let r = i + 1; r < n; r++) { const k = A[r][i] / A[i][i]; if (k) { for (let c = i; c < n; c++) A[r][c] -= k * A[i][c]; b[r] -= k * b[i]; } } }
  const x = Array(n); for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; } return x; }
/* rows 分三個價位抽樣，依市集上的實際件數還原比重；倍數＝其他詞條一樣時，有這條的開價約變幾倍 */
function tabAnalyze(rows, tot, prev) {
  const seen = {}, use = []; for (const r of rows) { const k = r.s + r.m.map(z => z[0]).sort().join(); if ((seen[k] = (seen[k] || 0) + 1) <= 2) use.push(r); } // 同一人重複掛的只算兩筆
  const T = [Math.max(0, tot[0] - tot[1]), Math.max(0, tot[1] - tot[2]), tot[2]], cnt = [0, 0, 0]; for (const r of use) cnt[r.b]++; for (const r of use) r.w = T[r.b] / cnt[r.b] || .001;
  const side = {}, n = {}; for (const r of use) for (const [h, k] of r.m) { n[h] = (n[h] || 0) + 1; if (k >= 0) side[h] = k; }
  const hs = Object.keys(n).filter(h => n[h] >= 4), at = Object.fromEntries(hs.map((h, i) => [h, i + 1])), R = use.filter(r => r.m.length), N = hs.length + 1;
  const A = Array.from({ length: N }, () => Array(N).fill(0)), b = Array(N).fill(0), sw = R.reduce((s, r) => s + r.w, 0) || 1, old = Object.fromEntries(((prev && prev.af) || []).map(a => [a.h, Math.log(a.x)]));
  for (const r of R) { const w = r.w / sw * R.length, y = Math.log(Math.max(r.d, .005)), c = [0, ...r.m.map(z => at[z[0]]).filter(Boolean)]; for (const i of c) { b[i] += w * y; for (const j of c) A[i][j] += w; } }
  for (let i = 1; i < N; i++) { const o = old[hs[i - 1]], k = o === undefined ? 2 : 10; A[i][i] += k; b[i] += k * (o || 0); } A[0][0] += 1e-6; // 樣本少時往上次的結果靠，不會亂跳
  const z = R.length ? solve(A, b) : [], q = (l, p) => wq(l.map(r => [r.d, r.w]), p);
  const was = Object.fromEntries(((prev && prev.af) || []).map(a => [a.h, a]));
  const af = hs.map(h => { const l = use.filter(r => r.m.some(m => m[0] === h)), o = was[h], x = +Math.exp(z[at[h]]).toFixed(2); if (o && l.length < 8 && o.n > l.length) return { ...o, x }; return { h, k: side[h] ?? 1, x, lo: q(l, .25), mid: q(l, .5), n: l.length }; }).sort((a, c) => c.x - a.x);
  const pr = {}; for (const r of use) { const m = r.m.map(x => x[0]).sort(); for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) (pr[m[i] + ' ' + m[j]] = pr[m[i] + ' ' + m[j]] || []).push(r); }
  const co = Object.entries(pr).filter(([, l]) => l.length >= 4 && new Set(l.map(r => r.s)).size >= 3).map(([k, l]) => ({ a: k.split(' '), lo: q(l, .25), mid: q(l, .5), n: l.length })).sort((a, c) => c.mid - a.mid || c.lo - a.lo);
  const pl = use.filter(r => !r.m.length), plain = pl.length >= 4; use.forEach(r => { delete r.w; });
  return { n: tot[0], base: plain ? q(pl, .5) : prev ? prev.base : q(use, .25), plain: plain || !!(prev && prev.plain), af, co };
}
// 遊戲裡複製的碑牌文字 → 哪一種、有哪些詞條；不是碑牌就回 null
function tabParse(raw, idx) {
  if (!/碑牌/.test(String(raw).split(/-{6,}/)[0] || '')) return null; const it = parse(raw, idx); if (it.error) return { error: it.error }; if (it.rarity === 'unique') return null;
  const t = TABS.find(x => (it.base + it.name).includes(x + '碑牌')) || TABS.find(x => String(raw).includes(x + '碑牌')); if (!t) return null; const left = String(raw).match(/剩餘\s*(\d+)\s*次/);
  return { t, name: it.name, left: left ? +left[1] : null, hs: [...new Set(it.mods.filter(m => m.type === 'explicit').map(m => (m.hit.explicit || m.hashes)[0].replace('stat_', '')))], unknown: it.unknown };
}

const api = { buildIndex, lookup, parse, plan, similarity, parseMarket, estimate, clean, key, TABS, TT, TSTEP, tname, THEAT, theat, tseed, tabQuery, tabRow, tabAnalyze, tabParse };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
