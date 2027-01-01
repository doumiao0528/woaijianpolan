const { app, BrowserWindow, ipcMain, globalShortcut, clipboard, net, shell, screen, desktopCapturer, nativeImage, protocol, session } = require('electron');
protocol.registerSchemesAsPrivileged([{ scheme: 'temple', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const fs = require('fs'), path = require('path');
const Core = require('./core.js'), Engine = require('./engine.js');
const MOCK = process.env.PRICE_MOCK ? require(process.env.PRICE_MOCK) : null;
const HOST = Engine.HOST, BIG = { width: 780, height: 640 }, ICON = { width: 250, height: 48 };
// 查不到即時匯率時的備用值（2026-12-27 台服）
const FALLBACK = { divine: 1, chaos: 1 / 30.7, exalted: 1 / 728, chance: 1 / 21.8, alch: 1 / 416, regal: 1 / 245, annul: 209 / 728, mirror: 695, 'fracturing-orb': 4.07, 'perfect-exalted-orb': 2.7, 'perfect-chaos-orb': 2.81 };
let win, S = null, collapsed = false, bigBounds = null, iconPos = null, iconW = 250, pin = null, openedAt = null, job = 0, last = null, dragT = null;
app.setPath('userData', path.join(app.getPath('appData'), '豆苗查價')); // 改名後沿用原本的設定
const VER = require('./package.json').version;
const OPT = { dim: true, dimSec: 15, dimTo: 45, unit: 'auto', weak: '', soft: false, ck: false, gd: false };
const opt = () => ({ ...OPT, ...((load('settings.json') || {}).opt || {}) });
const mk = new Map(); // 通貨行情快取
const file = n => path.join(app.getPath('userData'), n);
const load = n => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return null; } };
const save = (n, d) => { try { fs.writeFileSync(file(n), JSON.stringify(d)); } catch {} };
// 問題紀錄：只記程式自己的狀況，存在自己電腦，最多約 60 KB
const os = require('os'), log = t => { try { const f = file('log.txt'); let old = ''; try { old = fs.readFileSync(f, 'utf8'); } catch {} if (old.length > 6e4) old = old.slice(-3e4); fs.writeFileSync(f, old + `${new Date().toLocaleString('zh-TW', { hour12: false })}  ${t}\n`); } catch {} };
const clean = () => { try { fs.unlinkSync(file('running')); } catch {} };
if (opt().soft) app.disableHardwareAcceleration(); // 相容模式：不用顯示卡畫視窗，要在程式準備好之前設定
app.on('child-process-gone', (_, d) => { if (d.reason === 'clean-exit') return; log(`背景程式停了：${d.type} ${d.reason} ${d.exitCode}`); if (d.type === 'GPU' && !opt().soft) { save('settings.json', { ...(load('settings.json') || {}), opt: { ...opt(), soft: true } }); log('顯示卡那邊出錯，下次打開會改用相容模式'); } });
app.on('render-process-gone', (_, w, d) => { if (d.reason === 'clean-exit') return; log(`畫面停了：${d.reason} ${d.exitCode}`); if (win && !win.isDestroyed() && w === win.webContents && Date.now() - reAt > 6e4) { reAt = Date.now(); w.reload(); } }); let reAt = 0;
process.on('uncaughtExceptionMonitor', e => log('錯誤：' + String(e && e.stack || e).split(os.homedir()).join('~').slice(0, 600)));
const low = () => { for (const p of app.getAppMetrics()) try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {} }; // 讓遊戲和語音先用處理器
// 按住不放時系統會一直重送同一個鍵，只認第一下
const once = fn => { let t = 0; return () => { const n = Date.now(), hold = n - t < 350; t = n; if (!hold) fn(); }; };
const say = (ch, d) => win && !win.isDestroyed() && win.webContents.send(ch, d);

async function http(url, opts = {}, retry = 1) {
  if (MOCK) return MOCK(url, opts);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), url.includes('poe2db') ? 8000 : 20000);
  let r; try { r = await net.fetch(url, { ...opts, signal: ctl.signal, headers: { 'Content-Type': 'application/json', Accept: '*/*' } }); }
  catch (e) { throw new Error('連不上市集。請確認網路，等一下再試。'); } finally { clearTimeout(t); }
  if (r.status === 429) {
    const w = +(r.headers.get('retry-after') || 10); if (opts.raw429) throw Object.assign(new Error('429'), { after: Math.min(w, 600) });
    if (retry && w <= 60) { say('note', `市集要求暫停 ${w} 秒，會自動繼續…`); await new Promise(x => setTimeout(x, w * 1000 + 300)); return http(url, opts, 0); }
    throw new Error(`查太快了，市集要求休息約 ${Math.ceil(w / 60)} 分鐘再查。`);
  }
  if (url.includes('poe2db')) { if (r.status === 404) return ''; if (!r.ok) throw new Error('rates'); return r.text(); }
  const body = await r.text(); let j = null; try { j = JSON.parse(body); } catch {}
  if (r.status === 403 || r.status === 503 || !j) { const e = new Error('市集要先確認你不是機器人。按下面的「開啟市集網頁」，自己完成驗證後再查一次。'); e.verify = true; throw e; }
  if (j.error && j.error.code === 2) throw Object.assign(new Error('這件的條件太多，市集不收。請取消勾選幾條不重要的詞綴，會自動再查。'), { complex: true });
  if (j.error) throw new Error(`市集回覆：${j.error.message || r.status}`);
  return j;
}
// 資料每 6 小時重整一次；重整失敗就沿用手上的，不讓整個程式停擺
let initing = null, down = false;
function init(force) {
  if (S && !force && Date.now() - S.at < 6 * 36e5) return Promise.resolve(S);
  if (!initing) initing = build(force).catch(e => { if (!S) throw e; S.at = Date.now() - 5.5 * 36e5; return S; }).finally(() => { initing = null; });
  return initing;
}
async function build(force) {
  let c = force ? null : load('data.json');
  if (!c || c.v !== 2 || Date.now() - c.at > 24 * 36e5) {
    say('note', '第一次啟動，下載詞綴資料…');
    const get = n => http(`${HOST}/api/trade2/data/${n}`);
    const [stats, stat, items, leagues] = [await get('stats'), await get('static'), await get('items'), await get('leagues')];
    c = { at: Date.now(), stats, v: 2, cats: stat.result.filter(g => g.label && g.entries.length).map(g => ({ label: g.label, items: g.entries.filter(e => e.id !== 'sep').map(e => ({ id: e.id, name: e.text, img: e.image || '' })) })),
      names: Object.fromEntries(stat.result.flatMap(g => g.entries).filter(e => e.id !== 'sep').map(e => [e.id, e.text])),
      bases: [...new Set(items.result.flatMap(g => g.entries.map(e => e.type)).filter(Boolean))], leagues: leagues.result.map(l => l.id) };
    save('data.json', c);
  }
  const st = load('settings.json') || {};
  c = { ...c, names: { ...c.names, ...Object.fromEntries(Core.LIN.map(x => [x.id, x.name])) }, cats: [...c.cats.filter(g => g.label !== '血脈輔助寶石'), { label: '血脈輔助寶石', items: Core.LIN }] };
  S = { ...c, at: Date.now(), idx: Core.buildIndex(c.stats), league: c.leagues.includes(st.league) ? st.league : c.leagues[0], rates: S ? S.rates : { ...FALLBACK }, live: S ? S.live : false, last: S ? S.last : null, slots: Array.isArray(st.slots) && st.slots.length === 3 && st.slots.every(i => c.names[i]) ? st.slots : ['divine', 'exalted', 'chaos'] };
  await refresh();
  return S;
}
/* 官方通貨交易所每小時成交：一小時一個檔、約 40 KB，抓過就存著，留最近 48 小時（比漲跌要用） */
let cx = null, cxJob = null, cxTry = 0;
const cxOk = () => cx && Object.keys(cx.h).some(h => cx.h[h] && Date.now() / 1000 - h < 4 * 3600);
async function cxGet(h) { const u = `https://webtw.poecdn.com/api/currency-exchange/poe2/${h}`; if (MOCK) return MOCK(u);
  const c = new AbortController(), t = setTimeout(() => c.abort(), 12000); try { const r = await net.fetch(u, { signal: c.signal }); if (r.status === 404) return { markets: [] }; if (!r.ok) throw new Error('cx'); return JSON.parse(await r.text()); } finally { clearTimeout(t); } }
function cxSync(force) {
  if (!cx) { const f = load('cx.json'); cx = f && f.v === 1 && f.h ? f : { v: 1, h: {} }; }
  const now = Math.floor(Date.now() / 36e5) * 3600, miss = []; for (let d = 1; d <= 48; d++) if (!((now - d * 3600) in cx.h)) miss.push(now - d * 3600);
  if (!miss.length || Date.now() - cxTry < (force ? 5e3 : 6e4)) return cxJob || Promise.resolve();
  if (!cxJob) { cxTry = Date.now(); cxJob = (async () => { let got = 0; await Promise.all([0, 1, 2, 3, 4].map(async () => { while (miss.length) { const h = miss.shift(); try { const x = Core.cxHour(await cxGet(h)); if (!x) continue; const none = !Object.keys(x).length; if (none && now - h <= 7200) continue; cx.h[h] = x; got++; } catch {} } })); // 剛結束的那小時可能還沒出來，下次再抓
    for (const h of Object.keys(cx.h)) if (h < now - 48 * 3600) delete cx.h[h]; if (got) save('cx.json', cx); })().finally(() => { cxJob = null; }); }
  return cxJob;
}
const cxHas = new Set(Object.values(Core.CXR));
async function market(id, force) { // 先看官方每小時成交；對照表沒有、或官方連不上，才用 poe2db
  if (cxHas.has(id)) { await cxSync(force); if (cxOk()) { const pairs = Core.cxPairs(cx.h, S.league, id); mk.set(id, { at: 0, pairs }); down = false; return pairs; } if (id.startsWith('lin-')) { down = true; return []; } }
  const c = mk.get(id); if (c && Date.now() - c.at < (force ? 5e3 : 6e5)) return c.pairs;
  let pairs = []; try { pairs = Core.parseMarket(await http(`https://poe2db.tw/tw/Economy_${encodeURIComponent(id)}`)); down = false; } catch { down = true; return c ? c.pairs : []; } // 沒連上就不記成「查不到」
  if (!pairs.length && c && c.pairs.length) return c.pairs;
  mk.set(id, { at: Date.now(), pairs }); return pairs;
}
async function refresh(force) {
  const p = await market('divine', force), g = n => (p.find(x => x.quote === n) || {}).now, e = g('崇高石'), c = g('混沌石');
  S.live = !!(e && c); if (e) S.rates.exalted = 1 / e; if (c) S.rates.chaos = 1 / c; S.last = p.length ? Math.max(...p.map(x => x.last)) : null;
}
const qr = p => ({ 神聖石: 1, 崇高石: S.rates.exalted, 混沌石: S.rates.chaos }[p.quote] || 0);
async function toDiv(id, force) {
  if (id === 'divine') return 1; if (id === 'exalted' || id === 'chaos') return S.rates[id];
  const p = await market(id, force), f = [...p].sort((a, b) => b.vol * b.now * qr(b) - a.vol * a.now * qr(a) || b.vol - a.vol)[0]; // 用成交總值最大的那種買賣，最準
  if (!f) return S.rates[id] || null;
  const v = f.now * qr(f); if (v > 0) S.rates[id] = v; return v || null;
}
const pub = () => ({ leagues: S.leagues, league: S.league, live: S.live, ex: Math.round(1 / S.rates.exalted), chaos: +(1 / S.rates.chaos).toFixed(1), rates: { chaos: S.rates.chaos, exalted: S.rates.exalted }, slots: S.slots, last: S.last, cats: S.cats, opt: opt(), ver: VER });
function fail(e) { return { error: e.message || String(e), verify: !!e.verify }; }

ipcMain.handle('init', async (_, f) => { try { await init(f); return pub(); } catch (e) { return fail(e); } });
ipcMain.handle('league', (_, l) => { if (S && S.leagues.includes(l)) { S.league = l; ofs.clear(); mk.clear(); refresh(); save('settings.json', { ...(load('settings.json') || {}), league: l }); } });
const viewOf = it => { const v = { name: it.name, base: it.base, rarity: it.rarity, cat: it.cat, ilvl: it.ilvl, corrupted: it.corrupted, unknown: it.unknown, work: it.work, mods: it.mods.map(m => ({ text: m.text, src: m.src, type: m.type, on: m.on })) };
  if (it.ask) v.ask = { ...it.ask, name: S.names[it.ask.cur] || it.ask.cur, div: S.rates[it.ask.cur] ? it.ask.amount * S.rates[it.ask.cur] : null }; return v; };
const setOff = (it, off) => { if (Array.isArray(off)) it.mods.forEach((m, i) => { m.on = !off.includes(i); }); };
const ctxOf = my => ({ transport: http, league: S.league, rates: S.rates, names: S.names, idx: S.idx, note: t => my === job && say('note', t), dead: () => my !== job, pool: last && last.pool, cache: last && last.cache });
let busyQ = 0; // 查裝備時，碑牌的抓取先讓路
ipcMain.handle('query', async (_, raw, off, fresh) => {
  const my = ++job; raw = String(raw).slice(0, 8000); busyQ++;
  try {
    await init(); const it = Core.parse(raw, S.idx, S.bases); if (it.error) return { error: it.error }; setOff(it, off);
    if (!last || last.raw !== raw || fresh) last = { raw, it, pool: new Map(), cache: new Map() }; last.it = it; const view = viewOf(it); if (!off) say('item', view);
    const res = await Engine.run(it, ctxOf(my)); if (my !== job) return { stale: true }; last.url = res.url; last.steps = res.steps;
    const p = pub(); delete p.cats; return { item: view, ...res, ...p };
  } catch (e) { return my !== job || e.stale ? { stale: true } : fail(e); } finally { busyQ--; }
});
// 勾選改變時：先用手上已有的掛單立刻重排，不連網路
ipcMain.handle('rerank', (_, off) => { if (!last || !S) return null; job++; setOff(last.it, off); const p = pub(); delete p.cats; return { item: viewOf(last.it), ...Engine.rank(last.it, [...last.pool.values()], ctxOf(job)), steps: last.steps || [], url: last.url, ...p }; });
ipcMain.handle('div', async (_, id) => { try { await init(); if (!S.names[id]) return null; return await toDiv(id); } catch { return null; } });
ipcMain.handle('worth', async (_, id) => { try { await init(); if (!S.names[id]) return null; const v = await toDiv(id); if (!v) return null; const p = id === 'divine' ? [] : await market(id); return { v, vol: id === 'divine' ? 1e9 : p.reduce((t, x) => t + (+x.vol || 0), 0) }; } catch { return null; } });
// 技能寶石不能在通貨交易所買賣，改看市集：同等級、沒汙染、沒品質的最便宜 10 件，每個賣家只算一次，取中間值
const ga = new Map(); ipcMain.handle('gemask', async (_, name, lv) => { try { await init(); if (!S.bases.includes(name)) return null; const k = S.league + name + (lv || ''), c = ga.get(k); if (c && Date.now() - c.at < 18e5) return c.r; const lg = S.league, dead = () => { if (lg !== S.league) throw new Error('stale'); }, no = () => {};
  const j = await tsearch({ query: { status: { option: 'securable' }, type: name, stats: [], filters: { type_filters: { filters: { category: { option: 'gem' }, quality: { max: 0 } } }, misc_filters: { filters: { corrupted: { option: 'false' }, ...(lv ? { gem_level: { min: +lv, max: +lv } } : {}) } } } }, sort: { price: 'asc' } }, dead, no); let r = null;
  if (j.result && j.result.length) { const f = await tfetch(j.result.slice(0, 10), j.id, dead, no), by = new Map(); for (const x of f.result || []) { const p = x && x.listing && x.listing.price, v = p && S.rates[p.currency] ? p.amount * S.rates[p.currency] : 0, a = x && x.listing && x.listing.account.name; if (v && !by.has(a)) by.set(a, v); } const l = [...by.values()].sort((a, b) => a - b); if (l.length) r = { v: l[l.length >> 1], vol: j.total, ask: 1 }; }
  ga.set(k, { at: Date.now(), r }); return r; } catch { return null; } });
// 更新內容只在換版本後跳一次；第一次安裝的人（沒有設定檔）不跳
const ST0 = load('settings.json'); ipcMain.handle('seen', (_, done) => { const st = load('settings.json') || {}; if (done || !ST0) { if (st.seen !== VER) save('settings.json', { ...st, seen: VER }); return null; } return st.seen === VER ? null : st.seen || '0.0.0'; });
ipcMain.handle('shortcut', () => { try { return process.platform === 'win32' && shell.writeShortcutLink(path.join(app.getPath('desktop'), '我愛撿破爛.lnk'), { target: process.execPath, cwd: path.dirname(process.execPath), description: '我愛撿破爛', icon: process.execPath, iconIndex: 0 }); } catch { return false; } });
ipcMain.handle('marks', (_, m) => { // 記號只存在自己電腦
  if (m && typeof m === 'object') save('marks.json', { names: m.names || {}, list: (Array.isArray(m.list) ? m.list : []).slice(0, 300) }); return load('marks.json') || { names: {}, list: [] }; });
ipcMain.handle('stop', () => { job++; last = null; });
ipcMain.handle('opt', (_, o) => { const n = { ...opt(), ...Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => k in OPT && typeof v === typeof OPT[k])) }; save('settings.json', { ...(load('settings.json') || {}), opt: n }); if (o && 'ck' in o) keys(); return n; });
ipcMain.handle('bar', (_, w) => { ICON.width = Math.max(150, Math.min(460, Math.ceil(+w || 250))); if (dragT) { iconW = ICON.width; return; } const mid = (x, w0, a) => { const c = pin && pin.x === x ? pin.c : x + w0 / 2, n = Math.max(a.x, Math.min(Math.round(c - ICON.width / 2), a.x + a.width - ICON.width)); pin = { x: n, c }; return n; }; // 變長變短都以中間為準，不超出螢幕
  if (collapsed) { const b = win.getBounds(); if (b.width !== ICON.width) { win.setBounds({ x: mid(b.x, b.width, screen.getDisplayMatching(b).workArea), y: b.y, ...ICON }); } } else if (iconPos && iconW !== ICON.width) iconPos.x = mid(iconPos.x, iconW, screen.getDisplayMatching({ ...iconPos, ...ICON }).workArea); iconW = ICON.width; });
// 線上更新：只從固定的公開空間抓，逐檔核對指紋，全部正確才寫入
const FEED = process.env.PRICE_FEED || 'https://raw.githubusercontent.com/doumiao0528/woaijianpolan/main/app/', NAMES = ['core.js', 'engine.js', 'main.js', 'preload.js', 'ui.js', 'index.html', 'face.png', 'icon.ico', 'package.json'];
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
let online = null;
async function grab(n) { const c = new AbortController(), t = setTimeout(() => c.abort(), 20000); try { const r = await net.fetch(FEED + n, { signal: c.signal, cache: 'no-store' }); if (!r.ok) throw new Error(String(r.status)); return Buffer.from(await r.arrayBuffer()); } finally { clearTimeout(t); } }
async function checkOnline() { const j = JSON.parse((await grab(`latest.json?t=${Date.now()}`)).toString('utf8')); online = /^\d+\.\d+\.\d+$/.test(j.version) && newer(j.version, VER) && newer(j.version, diskVer()) ? j : null; return online; }
async function install(j) {
  const list = Object.keys(j.files || {}); if (!list.length || !list.includes('package.json') || list.some(n => !NAMES.includes(n))) throw new Error('bad list');
  const got = {}; for (const n of list) { const b = await grab(`${n}?v=${j.version}`); if (require('crypto').createHash('sha256').update(b).digest('hex') !== j.files[n]) throw new Error('hash'); got[n] = b; }
  if (JSON.parse(got['package.json'].toString('utf8')).version !== j.version) throw new Error('version');
  const old = {}; for (const n of list) try { old[n] = fs.readFileSync(path.join(__dirname, n)); } catch {}
  try { for (const n of [...list.filter(n => n !== 'package.json'), 'package.json']) fs.writeFileSync(path.join(__dirname, n), got[n]); }
  catch (e) { for (const n in old) try { fs.writeFileSync(path.join(__dirname, n), old[n]); } catch {} throw new Error('write'); }
}
const restart = () => { const st = load('settings.json') || {}; st.bounds = collapsed ? bigBounds : win.getBounds(); save('settings.json', st); clean(); app.relaunch(); app.exit(0); };
ipcMain.handle('again', () => { log('重開以套用設定'); restart(); }); ipcMain.handle('diag', async () => { let g = ''; try { const i = await app.getGPUInfo('basic'); g = (i.gpuDevice || []).map(d => `${d.vendorId}:${d.deviceId} ${d.driverVersion || ''}${d.active ? ' 使用中' : ''}`).join('、'); } catch {} let l = ''; try { l = fs.readFileSync(file('log.txt'), 'utf8').slice(-8000); } catch {}
  const m = app.getAppMetrics(); clipboard.writeText(`我愛撿破爛 ${VER}\nWindows ${os.release()}｜${(os.cpus()[0] || {}).model || ''}｜記憶體 ${Math.round(os.totalmem() / 2 ** 30)} GB\n顯示卡 ${g}\n相容模式 ${opt().soft ? '開' : '關'}｜螢幕 ${screen.getAllDisplays().map(d => `${d.size.width}x${d.size.height}@${d.scaleFactor}`).join('、')}\n程式用掉記憶體 ${Math.round(m.reduce((s, x) => s + x.memory.workingSetSize, 0) / 1024)} MB\n\n${l}`); return true; });
const diskVer = () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version; } catch { return VER; } };
ipcMain.handle('update', async (_, apply) => { let v = diskVer(), err = null;
  if (v === VER) { try { if (!apply || !online) await checkOnline(); if (apply && online) { await install(online); v = diskVer(); } } catch (e) { err = e.message === 'write' ? '寫不進程式資料夾，請把整個資料夾移到桌面再試' : apply ? '更新沒下載完整，程式維持原樣，等一下再試' : '現在連不上更新來源'; } }
  if (apply && !err && v !== VER) restart(); return { cur: VER, next: v !== VER ? v : online ? online.version : null, notes: online && String(online.notes || '').slice(0, 60), err }; });
ipcMain.handle('ratio', async (_, ids, force) => { try { const before = S && S.last; await init(); await refresh(force);
  if (Array.isArray(ids) && ids.length === 3 && ids.every(i => S.names[i])) { S.slots = ids; save('settings.json', { ...(load('settings.json') || {}), slots: ids }); }
  const d = []; for (const i of S.slots) d.push(await toDiv(i, force)); return { slots: S.slots, values: d.map(x => x && d[0] ? d[0] / x : null), live: S.live, last: S.last, same: before === S.last, down }; } catch (e) { return fail(e); } });
// 成交價先回傳；別人的開價另外排隊抓，不拖住畫面
ipcMain.handle('currency', async (_, id, force) => { try { await init(); if (!S.names[id]) return { error: '找不到這種通貨。' }; const [, pairs] = await Promise.all([refresh(force), market(id, force)]), c = ofs.get(id);
  return { id, name: S.names[id], sell: cxOk() ? Core.cxSell(cx.h, S.league, id) : null, down: !mk.has(id), pairs: pairs.map(p => ({ ...p, hours: p.hours.slice(-24) })).sort((a, b) => b.vol - a.vol), offers: c && Date.now() - c.at < 3e5 && !(force && Date.now() - c.at > 2e4) ? c : null, rates: { chaos: S.rates.chaos, exalted: S.rates.exalted } }; } catch (e) { return fail(e); } });
const ofs = new Map(); let ofJob = 0, ofBlock = 0;
ipcMain.handle('offers', async (_, id) => { const my = ++ofJob, dead = () => { if (my !== ofJob) throw Object.assign(new Error('stale'), { stale: true }); }, wait = s => { dead(); say('offwait', { id, s }); };
  try { await init(); if (!S.names[id]) return { list: [], at: Date.now() }; if (id.startsWith('lin-')) return { list: [], err: '血脈寶石只能在遊戲內的通貨交易所買賣，市集沒有掛單。' };
    for (let n = 0; n < 3; n++) {
      while (Date.now() < ofBlock) { wait(Math.ceil((ofBlock - Date.now()) / 1000)); await new Promise(r => setTimeout(r, 1000)); } dead();
      try { const list = await Engine.listings(id, { transport: (u, o) => { dead(); return http(u, { ...o, raw429: true }); }, league: S.league, rates: S.rates, names: S.names, wait }); const c = { list, at: Date.now() }; ofs.set(id, c); return my === ofJob ? c : { stale: true }; }
      catch (e) { if (!e.after) throw e; ofBlock = Date.now() + e.after * 1000 + 500; }
    } return { list: [], err: '市集現在查太多次，晚點再按更新。' };
  } catch (e) { return e.stale ? { stale: true } : { list: [], err: e.message }; } });
ipcMain.handle('movers', async () => { try { await init(); await cxSync(); return cxOk() ? { ...Core.cxMovers(cx.h, S.league), at: Math.max(...Object.keys(cx.h).map(Number)) * 1000 + 36e5 } : { l: [], down: true }; } catch { return { l: [], down: true }; } });
ipcMain.handle('atlas', () => ({ ...Core.ATL, w: Core.ATL.w.filter(x => x[1] && x[3]).map(x => [x[1], x[3].split(' ')]), dic: Object.fromEntries([...new Set(Object.values(Core.ATL.m).flatMap(m => m.s.flatMap(s => s.b.flatMap(b => b.h))))].map(h => [h, Core.tname(h)])), kd: Core.tabKind(), ref: Core.AREF, pn: Core.APN }));
ipcMain.handle('wayparse', (_, raw) => Core.wayParse(raw));
// 記號追蹤：自己按才查，一次 10 件；查不到就是下架了（可能賣掉、也可能收回去）
let aliving = false; ipcMain.handle('alive', async (_, ids) => { if (aliving) return { busy: true }; aliving = true; const out = {}; try { await init(); ids = (Array.isArray(ids) ? ids : []).filter(x => /^[0-9a-f]{64}$/.test(x)).slice(0, 100); for (let i = 0; i < ids.length; i += 10) { const part = ids.slice(i, i + 10), j = await tcall(`${HOST}/api/trade2/fetch/${part.join(',')}?realm=poe2`, null, Engine.fGate, () => {}, () => {}); if (!Array.isArray(j.result)) throw new Error('市集回的資料不對，等一下再試。'); const got = new Map(j.result.filter(x => x && x.id).map(x => [x.id, x])); for (const id of part) { const x = got.get(id), p = x && x.listing && x.listing.price; out[id] = x ? { on: 1, amount: p ? p.amount : null, cur: p ? p.currency : null, curName: p ? S.names[p.currency] || p.currency : null } : { on: 0 }; } } return { r: out }; } catch (e) { return { r: out, err: e.message, verify: !!e.verify }; } finally { aliving = false; } });
ipcMain.handle('offstop', () => { ofJob++; });
/* ---- 碑牌行情：點到才抓，停在那種碑牌就每 10 分鐘更新；只用 24 小時內抓到的掛單 ---- */
let tbs = null, tbJob = 0, cbJob = 0; const M = 6e4, OPEN = 30 * M, LIVE = 10 * M, CB = 30 * M, KEEP = 24 * 36e5, tseen = new Map(), sleep = ms => new Promise(r => setTimeout(r, ms));
function tbOf() { if (!tbs) { const f = load('tablets.json'); tbs = f && f.v === 1 && f.L ? f : { v: 1, L: {} }; } if (!tbs.L[S.league]) tbs.L[S.league] = Core.tseed(S.league); return tbs.L[S.league]; }
const tpub = (t, d) => d ? { t, at: d.at, n: d.n, base: d.base, plain: d.plain, old: Date.now() - d.at > OPEN, af: d.af.map(a => ({ ...a, name: Core.tname(a.h, tstat(a.h)) })), co: d.co, cb: d.cb || {} } : { t, none: true, old: true };
let tst = null; const tstat = h => { if (!tst) { tst = {}; for (const g of S.stats.result) for (const e of g.entries) { const k = e.id.split('stat_')[1]; if (k && !tst[k]) tst[k] = Core.clean(e.text).replace(/\n/g, ' '); } } return tst[h]; };
async function tcall(url, body, gate, dead, say2) { // 共用查價的限速；被市集要求暫停就倒數，不硬闖
  for (let n = 0; n < 3; n++) {
    while (busyQ > 0) { dead(); say2('先讓裝備查價跑完'); await sleep(400); }
    while (Date.now() < ofBlock) { dead(); say2(`市集要求等 ${Math.ceil((ofBlock - Date.now()) / 1000)} 秒`); await sleep(1000); }
    await gate(s => { dead(); say2(`等 ${s} 秒，避免查太快`); }); dead();
    try { return await http(url, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), raw429: true }); } catch (e) { if (!e.after) throw e; ofBlock = Date.now() + e.after * 1000 + 500; }
  } throw new Error('市集現在查太多次，晚點再更新。');
}
const tsearch = (q, dead, s) => tcall(`${HOST}/api/trade2/search/poe2/${encodeURIComponent(S.league)}`, q, Engine.sGate, dead, s);
const tfetch = (ids, id, dead, s) => tcall(`${HOST}/api/trade2/fetch/${ids.join(',')}?query=${id}&realm=poe2`, null, Engine.fGate, dead, s);
const tjob = () => { const my = ++tbJob, lg = S.league; return () => { if (my !== tbJob || lg !== S.league) throw Object.assign(new Error('stale'), { stale: true }); }; };
ipcMain.handle('tabs', async () => { try { await init(); const L = tbOf(); const h = heatPub(); heat(); return { list: Core.TABS.map(t => tpub(t, L[t])), heat: h }; } catch (e) { return fail(e); } });
let heating = false, hFast = false; const heatPub = () => { tbs.H = tbs.H || {}; const h = tbs.H[S.league] || (S.league === Core.THEAT.league ? Core.THEAT : null); return h ? { at: h.at, l: Core.theat(h.d) } : null; };
async function heat(go) { // 三小時量一次，每 30 秒才查一下，不搶查價的次數；自己按的就不等
  if (go) hFast = true; if (heating) return; const now = heatPub(); if (!go && now && Date.now() - now.at < 3 * 36e5) return; heating = true; let n = 0, bad = null; const tell = () => say('tabheat', { p: n }); const lg = S.league, d = {}, dead = () => { if (lg !== S.league) throw new Error('stale'); };
  try { for (const t of Core.TABS) { const v = []; for (const age of ['1day', '3days']) { for (let i = 0; i < 60 && !hFast; i++) { dead(); await sleep(process.env.PRICE_MOCK ? 20 : 500); } tell(); v.push((await tsearch(Core.tabQuery(t, { age }), dead, () => {})).total); n++; } d[t] = v; } tbs.H[lg] = { at: Date.now(), d }; save('tablets.json', tbs); } catch (e) { bad = e; } finally { heating = false; const f = hFast; hFast = false; say('tabheat', { h: heatPub(), done: true, go: f, err: bad && bad.message !== 'stale' ? (bad.verify ? '市集要你先驗證，按「開啟市集網頁」' : bad.message) : '', verify: !!(bad && bad.verify) }); }
}
ipcMain.handle('heatnow', async () => { try { await init(); tbOf(); heat(true); } catch (e) { return fail(e); } });
ipcMain.handle('tabget', async (_, t, force, auto) => {
  try { await init(); const L = tbOf(); if (!Core.TABS.includes(t)) return { error: '沒有這種碑牌。' }; heatPub(); heat(); if (L[t] && !force && Date.now() - L[t].at < (auto ? LIVE : OPEN)) return tpub(t, L[t]);
    const dead = tjob(), got = [], tot = []; let step = 0; const ALL = Core.TSTEP.length + Core.TSTEP.reduce((s, x) => s + x.take / 10, 0), tell = w => say('tabnote', { t, p: Math.round(step / ALL * 100), w });
    if (!S.rates.chance) await toDiv('chance').catch(() => {});
    for (const st of Core.TSTEP) { tell(); const r = await tsearch(Core.tabQuery(t, { min: st.min }), dead, tell); step++; tot.push(r.total); const ids = r.result.slice(0, st.take);
      for (let i = 0; i < st.take; i += 10) { const part = ids.slice(i, i + 10), need = part.filter(x => !tseen.has(x)); tell(); if (need.length) for (const x of (await tfetch(need, r.id, dead, tell)).result) { const w = x && Core.tabRow(x, S.rates); if (w) tseen.set(x.id, w); } got.push(...part.map(x => tseen.get(x)).filter(Boolean)); step++; } }
    dead(); const now = Date.now(), m = new Map(((L[t] && L[t].rows) || []).filter(r => now - r.t < KEEP).map(r => [r.id, r])); for (const r of got) m.set(r.id, r); const rows = [...m.values()].sort((a, b) => b.t - a.t).slice(0, 450); if (tseen.size > 3000) tseen.clear();
    if (rows.length < 20) throw new Error('市集上這種碑牌太少，算不出行情。'); const o = L[t], pr = !o ? null : o.pr && now - o.pr.at < KEEP ? o.pr : { at: now, af: o.af }; // 樣本少時參考的底，一天換一次，不會自己越算越偏
    L[t] = { at: now, ...Core.tabAnalyze(rows, tot, o && { ...o, af: pr.af }), rows, pr, cb: Object.fromEntries(Object.entries((o && o.cb) || {}).filter(([, c]) => now - c.at < CB)) }; save('tablets.json', tbs); return tpub(t, L[t]);
  } catch (e) { return e.stale ? { stale: true } : { t, ...fail(e) }; } });
// 組合補查：市集會照價格排好，直接取第 25%、50% 那幾件；全中的不到 5 件，就拿掉最不加價的一條再查
ipcMain.handle('tabcombo', async (_, t, hs) => {
  try { await init(); const L = tbOf(), d = L[t]; hs = (Array.isArray(hs) ? hs : []).map(String).filter(h => /^\d+$/.test(h)).slice(0, 4); if (!d || !hs.length) return { stale: true };
    const my = ++cbJob, lg = S.league, dead = () => { if (my !== cbJob || lg !== S.league) throw Object.assign(new Error('stale'), { stale: true }); }, tell = w => say('tabnote', { t, cb: true, w }), X = Object.fromEntries(d.af.map(a => [a.h, a.x])); let use = [...hs].sort((a, b) => (X[b] || 1) - (X[a] || 1));
    for (;;) { const k = [...use].sort().join(' '); d.cb = d.cb || {}; let c = d.cb[k];
      if (!c || Date.now() - c.at > CB) { tell(); const r = await tsearch(Core.tabQuery(t, { hs: use, sort: 'price' }), dead, tell), n = r.total, ids = r.result; c = { at: Date.now(), n, lo: null, mid: null };
        if (ids.length) { const i1 = Math.ceil(n * .25) - 1, i2 = Math.ceil(n * .5) - 1, cap = i => Math.max(0, Math.min(ids.length - 1, i)), ix = [...new Set([0, i1 - 1, i1, i1 + 1, i2 - 1, i2, i2 + 1].map(cap))], f = await tfetch(ix.map(i => ids[i]), r.id, dead, tell);
          const pr = ix.map((i, j) => { const x = f.result.find(z => z && z.id === ids[i]), w = x && Core.tabRow(x, S.rates); return w && [i, w.d]; }).filter(Boolean), near = i => pr.length ? [...pr].sort((a, b) => Math.abs(a[0] - i) - Math.abs(b[0] - i))[0][1] : null;
          c.lo = near(cap(i1)); c.mid = near(cap(i2)); c.over = i2 >= ids.length; } d.cb[k] = c; save('tablets.json', tbs); }
      dead(); if (c.n >= 5 && c.mid != null || use.length === 1) return { t, hs, use, ...c }; use = use.slice(0, -1); }
  } catch (e) { return e.stale ? { stale: true } : { t, hs, ...fail(e) }; } });
ipcMain.handle('tabparse', async (_, raw) => { try { await init(); const r = Core.tabParse(String(raw).slice(0, 8000), S.idx); if (r && r.hs) r.names = r.hs.map(h => Core.tname(h, tstat(h))); return r; } catch (e) { return fail(e); } });
ipcMain.handle('drag', (_, on) => { // 小橫條拖曳：跟著滑鼠移動，放開時回報有沒有真的移動
  if (on) { const c = screen.getCursorScreenPoint(), b = win.getBounds(); let moved = false; clearInterval(dragT);
    dragT = setInterval(() => { const n = screen.getCursorScreenPoint(), dx = n.x - c.x, dy = n.y - c.y; if (Math.abs(dx) + Math.abs(dy) > 4) moved = true; if (moved) win.setBounds({ x: b.x + dx, y: b.y + dy, ...ICON }); dragT.moved = moved; }, 10); return; }
  const mv = !!(dragT && dragT.moved); clearInterval(dragT); dragT = null; if (mv) { const b = win.getBounds(), a = screen.getDisplayMatching(b).workArea; iconPos = { x: Math.max(a.x, Math.min(b.x, a.x + a.width - ICON.width)), y: Math.max(a.y, Math.min(b.y, a.y + a.height - ICON.height)) }; win.setBounds({ ...iconPos, ...ICON }); } return mv; });
ipcMain.handle('clip', () => clipboard.readText().slice(0, 8000));
ipcMain.handle('copy', (_, t) => clipboard.writeText(String(t)));
const SRCU = new Set(Object.values(Core.ATL.src).map(x => x[1])); ipcMain.handle('open', (_, u) => { if (/^https:\/\/pathofexile\.tw\/trade2\//.test(u) || SRCU.has(u)) shell.openExternal(u); });
ipcMain.handle('verify', () => { const w = new BrowserWindow({ width: 1000, height: 760, title: '台服市集', autoHideMenuBar: true, webPreferences: { sandbox: true } }); w.loadURL(`${HOST}/trade2/search/poe2`); });
ipcMain.handle('collapse', (_, v) => setCollapsed(v)); ipcMain.handle('quit', () => app.quit());

/* ---- 探險獎勵：按一次 F10 看一次畫面，圖只在記憶體裡，讀完就丟；價格用一個滑鼠點得穿的透明小窗標在清單旁邊 ---- */
let ov = null, ovD = null, ovT = null, ovW = null, ovBusy = false;
const OVH = `<!doctype html><meta charset="utf-8"><style>*{margin:0;box-sizing:border-box}body{overflow:hidden;font-family:"Microsoft JhengHei UI","Noto Sans CJK TC",sans-serif;font-variant-numeric:tabular-nums;-webkit-user-select:none}.l{position:absolute;display:flex;align-items:center;gap:.45em;white-space:nowrap;transform:translateY(-50%);padding:0 .75em;height:1.8em;border-radius:.9em;background:#1a2420f7;border:1.5px solid #35593f;color:#ece8de;font-weight:700}.hi{color:#8fe6a6}.mid{color:#ffe08a}.n,.w{color:#a9b3bd;font-weight:400;border-color:#343c45;background:#14171bf0}.best{background:#28c45a;color:#06250f;border-color:#8fe6a6;padding-left:.35em}.best i{font-style:normal;font-size:.78em;background:#06250f;color:#8fe6a6;border-radius:.8em;padding:.15em .6em}.f{position:absolute;border:3px solid #28c45a;border-radius:8px}.c{height:100%;display:flex;align-items:center;justify-content:center}.l small{font-size:.8em;font-weight:400;color:#c6ccc6}.m{display:flex;align-items:center;gap:.5em;white-space:nowrap;padding:.35em 1em .35em .4em;border-radius:1.4em;background:#1a2420f7;border:1.5px solid #3f9a5a;color:#ece8de;font-weight:600}.m img{height:1.7em}</style><body></body>`;
let face = null; const faceSrc = () => face ??= (() => { try { return 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'face.png')).toString('base64'); } catch { return ''; } })();
let tbOn = null; function tpBar(d) { const j = d ? JSON.stringify(d) : null; if (j === tbOn) return; tbOn = j; say('temple', d || null); } // 小橫條上的神廟進度
function ovHide() { clearTimeout(ovT); clearInterval(ovW); if (ov && !ov.isDestroyed()) ov.destroy(); ov = null; tpBar(null); }
/* 官方規定按一次鍵只能看一次畫面，所以不能盯著清單有沒有關。改看滑鼠：碰到清單右上的關閉鈕就收，離開清單 3 秒也收 */
const ZONE = { list: { x: [0, 1000], y: [40, 1045], c: [743, 70], w: 1080 }, well: { x: [440, 1660], y: [200, 1060], c: [996, 296], w: 1660 } };
function ovWatch(k, z) { clearInterval(ovW); const b = ovD.bounds; let was = 0, t = Date.now(), last = '';
  ovW = setInterval(() => { const c = screen.getCursorScreenPoint(), x = (c.x - b.x) / k, y = (c.y - b.y) / k, now = Date.now(), pos = x + ',' + y, inside = x >= z.x[0] && x < z.x[1] && y >= z.y[0] && y < z.y[1];
    if (Math.hypot(x - z.c[0], y - z.c[1]) < 30) return ovHide(); if (ov && ov.wait) { t = now; if (was) was = now; last = pos; return; } if (inside) was = now; if (pos !== last) { last = pos; if (inside) t = now; } if (inside ? now - t > 12000 : was ? now - was > 3000 : now - t > 9000) ovHide(); }, 100); }
async function ovShow(p) {
  if (!ovD || p.up && !(ov && !ov.isDestroyed())) return; const b = ovD.bounds, k = b.height / 1440, msg = !!p.msg, kind = msg ? 'msg' : p.well ? 'well' : 'list', z = ZONE[kind], W = Math.min(b.width, Math.round((msg ? 1000 : z.w) * k)), H = Math.round((msg ? 110 : 1060) * k);
  if (ov && !ov.isDestroyed() && ov.kind !== kind) ovHide();
  if (!ov || ov.isDestroyed()) { const w = ov = new BrowserWindow({ x: msg ? b.x + Math.round((b.width - W) / 2) : b.x, y: msg ? b.y + Math.round((b.height - H) / 2) : b.y, width: W, height: H, frame: false, transparent: true, hasShadow: false, focusable: false, skipTaskbar: true, resizable: false, alwaysOnTop: true, show: false, webPreferences: { sandbox: true, contextIsolation: true } });
    w.kind = kind; w.setIgnoreMouseEvents(true); w.setAlwaysOnTop(true, 'screen-saver'); await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(OVH)); if (ov !== w || w.isDestroyed()) return; w.showInactive(); if (!msg) ovWatch(k, z); }
  ov.wait = !!p.wait;
  const n = v => Math.round(v * k * 10) / 10, esc = s => String(s).slice(0, 60).replace(/[<>&"]/g, '');
  const html = msg ? `<div class="c"><div class="m" style="font-size:${n(26)}px"><img src="${faceSrc()}">${esc(p.msg)}</div></div>` : p.rows.slice(0, 40).map(x => `${x.best ? `<div class="f" style="left:${n(64)}px;width:${n(664)}px;top:${n(x.y - 27)}px;height:${n(54)}px"></div>` : ''}<div class="l ${/^(hi|mid|lo|n|w)$/.test(x.c) ? x.c : ''}${x.best ? ' best' : ''}" style="left:${n(p.well ? 1200 : 796)}px;top:${n(x.y)}px;font-size:${n(22)}px">${x.best ? '<i>最值</i>' : ''}${esc(x.t)}${x.s ? `<small>${esc(x.s)}</small>` : ''}</div>`).join('');
  await ov.webContents.executeJavaScript(`document.body.innerHTML=${JSON.stringify(html)};0`).catch(() => {}); clearTimeout(ovT); if (msg) ovT = setTimeout(ovHide, p.msg === '正在看畫面…' ? 2e4 : 2500);
}
let ovQ = Promise.resolve(); ipcMain.handle('scanshow', (_, p) => { ovQ = ovQ.then(() => p ? ovShow(p) : ovHide()).catch(() => {}); return ovQ; });
async function scan() {
  if (ovBusy) return; ovBusy = true; const shown = !!ov; shotOut = !!(ov && !ov.isDestroyed() && ov.kind === 'tp' && ov.out && !ov.min); shotNo = false;
  try { ovD = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()); const f = ovD.scaleFactor, sz = { width: Math.round(ovD.size.width * f), height: Math.round(ovD.size.height * f) }; let img;
    const mine = win.isVisible() && screen.getDisplayMatching(win.getBounds()).id === ovD.id ? win.getOpacity() : 0; // 自己的視窗擋到清單就先透明一下
    if (ov && !ov.isDestroyed()) ov.setOpacity(0); if (mine) win.setOpacity(0); if (shown || mine) await sleep(90);
    try { if (process.env.PRICE_SHOT) img = nativeImage.createFromPath(process.env.PRICE_SHOT); else { const l = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: sz }); const s = l.find(x => x.display_id === String(ovD.id)) || l[0]; img = s && s.thumbnail; } } finally { if (mine) win.setOpacity(mine); if (ov && !ov.isDestroyed()) ov.setOpacity(1); }
    if (!img || img.isEmpty()) { await ovShow({ msg: '抓不到畫面，遊戲請用「無邊框視窗」' }); return; }
    shotImg = img; setTimeout(() => { if (shotImg === img) shotImg = null; }, 15e3); if ((ov && !ov.isDestroyed() && ov.kind === 'tp' || Date.now() - tpAt < 3e5) && (await tLive(img).catch(() => false) || (shotNo = true, false))) { shotImg = null; return; }
    const a = img.getSize(), c = img.crop({ x: 0, y: 0, width: Math.min(a.width, Math.round(a.height * .87)), height: a.height }), g = c.getSize(); say('scan', { w: g.width, h: g.height, buf: c.toBitmap(), shown });
  } catch { await ovShow({ msg: '抓不到畫面，再按一次 F10' }); } finally { ovBusy = false; }
}
// 神廟規劃：獨立視窗，內容都在程式裡，整個視窗禁止連網。截圖要自己按 Ctrl+Alt+F8，按一次截一張
let tw = null, tBusy = false; const TKEY = 'Control+Alt+F8', TM = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml', webp: 'image/webp' };
let aTree = null; ipcMain.handle('atree', () => aTree || (aTree = JSON.parse(require('zlib').brotliDecompressSync(Buffer.from(Engine.ATREE, 'base64')).toString('utf8'))));
let tSes = null; function tSession() { if (tSes) return tSes; const s = session.fromPartition('persist:temple'), F = JSON.parse(require('zlib').brotliDecompressSync(Buffer.from(Engine.TEMPLE, 'base64')).toString('utf8'));
  s.protocol.handle('temple', q => { const n = decodeURIComponent(new URL(q.url).pathname).slice(1) || 'index.html', x = Object.hasOwn(F, n) ? F[n] : null, t = n.split('.').pop(); return x === null ? new Response('', { status: 404 }) : new Response(t === 'webp' ? Buffer.from(x, 'base64') : x, { headers: { 'Content-Type': TM[t] + (t === 'webp' ? '' : '; charset=utf-8') } }); });
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(temple|blob|data|devtools):/.test(d.url) })); s.setPermissionRequestHandler((_, k, cb) => cb(false)); return tSes = s; }
let tLoad = null, tIdle = 0;
function tMake() { // 隱藏的規劃視窗：F10 用它讀圖和計算；按「打開完整版」才顯示
  const a = screen.getDisplayMatching(win.getBounds()).workArea, w = Math.min(1500, Math.round(a.width * .94)), h = Math.min(980, Math.round(a.height * .94)), ses = tSession();
  const me = tw = new BrowserWindow({ width: w, height: h, x: a.x + ((a.width - w) >> 1), y: a.y + ((a.height - h) >> 1), minWidth: 760, minHeight: 520, title: '神廟規劃', icon: path.join(__dirname, 'icon.ico'), autoHideMenuBar: true, backgroundColor: '#14171b', show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  me.on('unresponsive', () => log('神廟規劃沒有回應')); me.removeMenu(); me.webContents.on('will-navigate', e => e.preventDefault()); me.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  me.on('closed', () => { if (tw !== me) return; const seen = me.seen; if (me.key) globalShortcut.unregister(TKEY); tw = null; tLoad = null; if (seen && win && !win.isDestroyed()) setCollapsed(false); });
  const go = n => me.loadURL('temple://app/index.html').catch(async e => { if (me.isDestroyed()) throw e; log('神廟規劃載入失敗，' + (n ? '再試一次' : '先關掉')); if (!n) { me.destroy(); throw e; } await sleep(400); return go(n - 1); });
  tLoad = go(2); return tLoad; } // 偶爾會載入失敗：自動重試，還是不行就關掉，下次按 F10 重新開
function tFront() { if (tw.isMinimized()) tw.restore(); if (!tw.seen) { tw.seen = true; tw.key = globalShortcut.register(TKEY, once(tShot)); if (!tw.key) tw.webContents.executeJavaScript("document.querySelector('#drop p').innerHTML='快捷鍵被占用。請按 <kbd>Win + Shift + S</kbd><br>框住整個遊戲，再回來按 <kbd>Ctrl V</kbd>'").catch(() => {}); } tw.show(); setCollapsed(true); }
ipcMain.handle('temple', async () => { try { if (!tw || tw.isDestroyed()) tMake(); await tLoad; ovHide(); tFront(); return true; } catch (e) { return false; } });
/* ---- F10 看神廟：讀一次畫面，把每一步直接標在遊戲上，不用切視窗。只標示，不幫忙點 ---- */
let tpNext = null, tpPick = false, tpBad = 0, tpAt = 0, shotImg = null, shotOut = false, shotNo = false;
const plain = t => String(t || '').replace(/看這幾格[\s\S]*$/, '').replace(/\s*[A-I][1-9]\s*/g, '').replace(/再截圖/g, '再按 F10').replace(/，再匯入新截圖/g, '，再按 F10');
async function tPaste(img) { await tw.webContents.executeJavaScript(`(async () => { const m = document.querySelector('dialog[open]'); if (m && !m.onpaste) { const x = m.querySelector('[data-back]'); x ? x.click() : m.close(); await new Promise(r => setTimeout(r, 80)); } const t = document.querySelector('[data-tab="build"]'); if (document.getElementById('build').hidden) t.click(); const u = Uint8Array.from(atob('${img.toPNG().toString('base64')}'), c => c.charCodeAt(0)), d = new DataTransfer(); d.items.add(new File([u], 'temple.png', { type: 'image/png' })); (document.querySelector('dialog[open]') || document).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); return 1; })()`); }
async function tLive(img) { // 回傳 false＝畫面上沒有神廟主控台
  const was = ov && !ov.isDestroyed() && ov.kind === 'tp';
  if (!was) await ovShow({ msg: '正在看畫面…' }).catch(() => {}); else ov.webContents.executeJavaScript("{const t=document.getElementById('next');if(t){t.className='s';t.textContent='正在核對…'}};0").catch(() => {});
  if (!tw || tw.isDestroyed()) tMake(); await tLoad; clearTimeout(tIdle); tIdle = setTimeout(() => { if (tw && !tw.isDestroyed() && !tw.seen) tw.destroy(); }, 6e5);
  const r = await Promise.race([sleep(4e4).then(() => ({ problem: 'slow' })), tw.webContents.executeJavaScript(`(async () => { const u = Uint8Array.from(atob('${img.toPNG().toString('base64')}'), c => c.charCodeAt(0)); return await liveShot(new File([u], 'temple.png', { type: 'image/png' })); })()`)]);
  const p = r && r.problem; if (p === 'noboard') { tpAt = 0; ovHide(); return false; } tpAt = Date.now(); if (!collapsed) setCollapsed(true);
  if (p) { const n = { blank: '抓不到畫面，遊戲請用「無邊框視窗」', sacrificial: '有紅色獻祭卡，先在遊戲裡處理，再按 F10', busy: '還在算，等一下', slow: '這次算太久了，再按一次 F10', error: '這次沒讀成功，再按一次 F10' }[p]; if (n) { ovHide(); await ovShow({ msg: n }); return true; }
    if (p === 'solve' || p === 'pick' || p === 'access') tpBad = 0; else if (++tpBad >= 2 && !process.env.PRICE_NOWIN) { tpBad = 0; ovHide(); tFront(); await tPaste(img); return true; } await tpShow(r, img.getSize()); return true; }
  tpBad = 0; if (r.event === 'wait' && !was) r.event = 'back'; await tpShow(r, img.getSize()); return true;
}
const TPCSS = `.b{position:absolute;background:#14171bf2;border:1.5px solid #35593f;border-radius:.7em;color:#ece8de;line-height:1.45}.b b{font-weight:700}.b p{margin:0}.b .s{color:#a9b3bd;font-size:.86em}.b .y{color:#ffe08a}.b .r{color:#ffab99}.b .g{color:#8fe6a6}
.n{display:flex;align-items:center;gap:.7em;padding:.5em 1em .5em .6em;transform:translateX(-50%);width:max-content;box-shadow:0 .3em 1.2em #000a}.n .c{display:grid;place-items:center;min-width:3em;height:2.3em;padding:0 .5em;border-radius:.5em;background:#28c45a;color:#06250f;font-weight:800;font-size:1.1em}.n.w{border-color:#5d5533}.n.w .c{background:#ffe08a;color:#2a2204}.n.x{border-color:#7a4238}.n.x .c{background:#ff8b78;color:#33100a}.n .i{width:2.5em;height:2.3em;flex:none}.n b{font-size:1.16em}.n.long{white-space:normal;width:max-content}
.pl{padding:.6em .8em}.pl .t{display:flex;justify-content:space-between;gap:.6em;font-weight:700;color:#8fe6a6;margin-bottom:.25em}.pl .t i{font-style:normal;color:#a9b3bd;font-weight:400}.pl ol{list-style:none;padding:0;margin:0}.pl li{display:flex;align-items:center;gap:.5em;height:1.95em;color:#a9b3bd;padding:0 .3em;border-radius:.4em}.pl li.now{color:#fff;font-weight:700;background:#1f7a3c55}.pl li.ok{color:#8fe6a6}.pl li.ok img,.pl li.ok svg{opacity:.5}.pl em{font-style:normal;font-weight:800;width:1.5em;height:1.5em;line-height:1.5em;text-align:center;border-radius:50%;background:#333c45;color:#c0c9d1;font-size:.86em;flex:none}.pl .now em{background:#28c45a;color:#06250f}.pl .ok em{background:#1f7a3c;color:#fff}.pl li svg,.pl li img,.pl li i{width:1.8em;height:1.7em;flex:none}.pl p{margin-top:.35em}.pl small{margin-left:auto;font-weight:400;font-size:.84em;color:#ffe08a}.pl .ok small{display:none}.pl li.w{height:auto;align-items:flex-start;padding:.22em .3em;color:#ece8de}.pl li.w em{background:#1f7a3c;color:#fff;margin-top:.05em}

body.mini>svg,body.mini>.b{display:none}
@keyframes out{0%{opacity:0;transform:translateX(-50%) scale(.9)}12%,80%{opacity:1;transform:translateX(-50%)}100%{opacity:0;transform:translateX(-50%)}}@keyframes in{from{opacity:0}to{opacity:1}}@keyframes pop{0%{opacity:0;transform:scale(.4)}18%{opacity:1;transform:scale(1.12)}28%,80%{opacity:1;transform:none}100%{opacity:0}}.first{animation:out 1.3s both}.then{animation:in .25s 1.25s both}.pop{animation:pop 1.3s both;transform-box:fill-box;transform-origin:center}`;
// F9：標示收進小橫條，不會整個消失；再按一次回來
function tpMin(v) { ov.min = v; ov.born = Date.now(); ov.webContents.executeJavaScript(`document.body.classList.toggle('mini',${v});0`).catch(() => {}); tpBar(v ? { t: ov.tag || '', k: (opt().ck ? 'Ctrl+' : '') + 'F9' } : null); }
ipcMain.handle('tpopen', () => { if (ov && !ov.isDestroyed() && ov.kind === 'tp') tpMin(false); });
async function tpShow(r, sz) {
  const G = r.geo, D = ovD.bounds; if (!G) { ovHide(); return ovShow({ msg: '棋盤被東西擋住了，關掉提示框再按 F10' }); }
  const pk = r.problem === 'pick' && r.rw && r.rw.access; if (pk && tpPick) r = { ...r, problem: undefined, cur: null, list: [] }; else if (!r.tail) tpPick = !!pk; // 連按兩次都沒有點亮的卡，就當作放完了
  const k = D.width / G.width, g = G.g, u = g.dx * k / 52, esc = s => String(s).slice(0, 130).replace(/[<>&"]/g, ''), f = v => Math.round(v * 10) / 10, at = i => [(g.x + (i % 9 - Math.floor(i / 9)) * g.dx) * k, (g.y + (i % 9 + Math.floor(i / 9)) * g.dy) * k], dx = g.dx * k, dy = g.dy * k, X = g.x * k, Y = g.y * k;
  const dia = (x, y, w, h, a) => `<path d="M${f(x)} ${f(y - h)}L${f(x + w)} ${f(y)}L${f(x)} ${f(y + h)}L${f(x - w)} ${f(y)}Z" ${a}/>`;
  const road = (m, w, c) => [[1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b], j) => m & 1 << j ? `<path d="M0 0L${f(a * w)} ${f(b * w * .86)}" stroke="${c}" stroke-width="${f(w * .34)}" stroke-linecap="round"/>` : '').join('');
  const ic = (s, c = '') => s.mask ? `<svg class="${c}" viewBox="-24 -22 48 44">${dia(0, 0, 22, 20, 'fill="#10181b" stroke="#af8b48" stroke-width="2"')}${road(s.mask, 11, '#ffdb88')}</svg>` : s.img ? `<img class="${c}" src="${s.img}">` : `<i class="${c}"></i>`;
  const q = r.problem, s = q || r.run ? null : r.cur, L = r.list || [], N = L.length, no = L.findIndex(x => !x.done) + 1, nm = l => (l || []).map(x => x.name).join('、'), left = [...new Set(r.left || [])].map(esc).join('、'), o = r.order || {};
  let svg = '', ban = '', first = '', list = '', todo = []; const note = (c, cls, html, icon = '', x = '') => `<div class="b n ${cls} ${x}" style="left:${f(X)}px;top:${f(Math.max(4, Y - 2.3 * dy))}px;max-width:${f(10.3 * dx)}px"><span class="c">${c}</span>${icon}<div>${html}</div></div>`;
  if (q) { for (const i of (r.cells || []).slice(0, 81)) { const [x, y] = at(i); svg += dia(x, y, dx * .9, dy * .9, `fill="none" stroke="#ff8b78" stroke-width="${f(3 * u)}"`); }
    for (const [l, n] of [[G.hand, r.cards], [G.inventory, r.meds]]) for (const n1 of n || []) { const c = l[n1]; if (c && c.x) svg += dia(c.x * k, c.y * k, c.size * .5 * k, c.size * .45 * k, `fill="none" stroke="${q === 'access' ? '#28c45a' : '#ff8b78'}" stroke-width="${f(4 * u)}"`); }
    const many = (r.cells || []).length > 20; ban = q === 'access' ? note('獎勵', '', '<b>先點「皇家通道室」，再按 F10</b><p class="s">下趟打女王要用，這間一定要放</p>') : q === 'pick' && r.rw && r.rw.access ? note('選放', '', '<b>想再放，就點一張卡讓格子亮起來，再按 F10</b><p class="s">不想放、或每張都沒有亮格：再按一次 F10，就是放完了</p>') : q === 'pick' ? note('選房', '', '<b>先點一張獎勵卡，讓能放的格子亮起來</b><p class="s">有皇家通道室就先點它，再按 F10</p>') : q === 'solve' ? note('等等', 'x', `<b>先別放</b><p class="s">${esc(plain(r.msg) || '這手牌算不出安全的位置。')}</p>`, '', 'long') : note('?', 'x', `<b>${q === 'cards' ? '紅框的牌看不清楚' : q === 'cells' ? `紅框的 ${r.cells.length} 格看不清楚` : '這次沒讀清楚'}</b><p class="s">${many ? '棋盤可能被別的視窗擋住了。' : ''}把滑鼠移到棋盤外面，再按一次 F10</p>`); }
  else if (r.tail) { const w = r.rw || {}; ban = note('領獎', '', `<b class="g">${w.loot && w.loot.length ? `去領 ${esc(w.loot.join('、'))}，領完離開神廟` : '東西撿完，就離開神廟'}</b><p class="s" id="next">都做完了，再按一次 F10 結束這趟</p>`); }
  else if (r.run) ban = note('進行中', '', `<b>${esc(o.kind === 'exit' ? '這趟可以直接關閉神廟' : plain(o.title))}</b><p class="s">${esc(plain(o.steps))}</p>${o.kind === 'architect' ? '<p class="s">打贏後打開獎勵台，點一張候選房，再按 F10</p>' : ''}`, '', 'long');
  else {
    const ok = r.ok || [], off = r.off || [], flash = ok.length > 0, then = flash ? 'then' : '';
    if (flash) { first = note('✓', '', `<b class="g">${ok.length > 1 ? `這 ${ok.length} 步都放對了` : '放對了'}</b><p class="s">${esc(nm(ok))}</p>`, '', 'first'); for (const a of ok) { const [x, y] = at(a.i); svg += `<g class="pop"><circle cx="${f(x)}" cy="${f(y)}" r="${f(20 * u)}" fill="#28c45a" stroke="#06250f" stroke-width="${f(3 * u)}"/><path d="M${f(x - 9 * u)} ${f(y + u)}l${f(6.5 * u)} ${f(7 * u)}l${f(12 * u)} ${f(-14 * u)}" fill="none" stroke="#fff" stroke-width="${f(5 * u)}" stroke-linecap="round" stroke-linejoin="round"/></g>`; } }
    for (const a of off) { const [x, y] = at(a.i); svg += dia(x, y, dx * .96, dy * .96, `fill="none" stroke="#ff8b78" stroke-width="${f(3 * u)}"`); }
    if (s && s.re) { const c = G.inventory[s.from]; if (c && c.x) svg += `<g class="${then}">${dia(c.x * k, c.y * k, c.size * .5 * k, c.size * .44 * k, `fill="none" stroke="#28c45a" stroke-width="${f(4 * u)}"`)}</g>`;
      ban = note('重骰', 'w', `<b>先用右邊綠框的聖徽，把手牌重骰</b><p>${esc(s.why)}</p><p class="s">現在開廟要花 6 顆水晶，這趟卻打不到王。重骰不花水晶，換完再按 F10 重新規劃</p>`, ic(s, 'i'), then + ' long'); }
    else if (s) { const [x, y] = at(s.i), c = (s.item ? G.inventory : G.hand)[s.from]; svg += `<g class="${then}"><g id="s0">`; if (c && c.x) { const cx = c.x * k, cy = c.y * k, w = c.size * .5 * k, M = cx < x ? 1 : -1, P = `M${f(cx + M * w * 1.1)} ${f(cy)}C${f((cx + x) / 2)} ${f(cy)} ${f((cx + x) / 2)} ${f(y)} ${f(x - M * dx * 1.05)} ${f(y)}`; svg += `<path d="${P}" fill="none" stroke="#28c45a" stroke-width="${f(2.5 * u)}" stroke-dasharray="${f(9 * u)} ${f(8 * u)}" opacity=".6"/>` + dia(cx, cy, w, w * .88, `fill="none" stroke="#28c45a" stroke-width="${f(4 * u)}"`); }
      svg += dia(x, y, dx * .97, dy * .97, `fill="none" stroke="#5dff92" stroke-width="${f(4 * u)}"`) + '</g></g>';
      const what = s.opt ? `用聖徽「${esc(s.name)}」點綠框` : r.optional ? `可以多放：「${esc(s.name)}」放到綠框` : r.reward ? `選「${esc(s.name)}」，放到綠框` : s.item && !s.src ? `用聖徽「${esc(s.name)}」，點綠框` : `把「${esc(s.name)}」放到綠框`, sub = s.opt ? '<p class="s" id="next">保住整條路，下趟少補幾格。不想用就直接運行神廟</p>' : { wait: '<p class="y" id="next">還沒看到這一步放好。放好再按 F10</p>', rerolled: '<p class="s" id="next">手牌換好了，已經用新牌重新規劃。放好按 F10 確認</p>', swap: '<p class="y" id="next">剛剛那格不能放，已經換一格。放好按 F10 確認</p>', off: `<p class="r" id="next">「${esc(nm(off))}」放到別格了（紅框），已重新規劃</p>`, replan: '<p class="y" id="next">棋盤跟計畫不一樣，已經重新規劃。放好按 F10 確認</p>' }[r.event] || `<p class="s" id="next">${r.nearKey ? '下趟去鑰匙房會順路接通，可以領。不想放就關掉主控台' : r.optional ? '留著以後領。不想放就關掉主控台' : r.holds ? '建議放：佔住遠處，下次建築師比較會刷在路旁邊' : r.reward ? '放好後點下一張卡，再按 F10' : '放好按 F10 確認'}</p>`;
      ban = note(s.opt ? '選用' : r.optional ? '選放' : r.reward ? '獎勵' : `${no}／${N}`, r.event === 'wait' ? 'w' : r.event === 'off' ? 'x' : '', `<b>${what}</b>${sub}`, ic(s, 'i'), then); }
    else if (r.reward) { const w = r.rw || {}; ban = note('✓', '', `<b class="g">獎勵房放到這裡就好，關掉主控台</b><p class="s">${w.loot && w.loot.length ? `先去領 ${esc(w.loot.join('、'))}，離開就會消失。` : ''}關掉後按 F10，告訴我你關好了</p>`, '', 'long'); }
    else if (r.finished) { const gain = r.loot && r.loot.length ? `領 ${r.loot.join('、')}，離開就會消失` : '';
      todo = o.kind === 'architect' ? ['按「運行神廟」進去', '沿路清怪，清到門會開就好', '打建築師', '開獎勵台，點皇家通道室，按 F10'] : o.kind === 'queen' ? ['按「運行神廟」進去', '沿路清怪，走到皇家通道室', '等多里亞尼說完話，女王的門才開', '打女王', '撿「阿茲里的聖徽」，放到房間中央領獎', '出來，按「關閉神廟」'] : o.kind === 'wait' ? [] : ['按「運行神廟」進去', '這趟沒有王要打，可以直接出來', '按「關閉神廟」', '水晶滿 6 顆，再開主控台按 F10'];
      if (gain && o.kind !== 'wait') todo.splice(o.kind === 'queen' ? 5 : o.kind === 'architect' ? 4 : 2, 0, gain);
      const t = { architect: ['都放好了，這趟去打建築師', '按「運行神廟」進去，照右邊一步一步做'], queen: ['都放好了，這趟去打女王', '按「運行神廟」進去，照右邊一步一步做'], wait: ['都放好了，但先別進去', esc(plain(o.steps))] }[o.kind] || ['都放好了，這趟只鋪路、不打王', '路還沒接到王，這手牌只能鋪到這裡。想撿聖徽可以順路清怪，趕時間就直接出來'];
      if (r.inside) ban = note('進行中', '', `<b>${{ architect: '這趟打建築師', queen: '這趟打女王' }[o.kind] || '這趟只鋪路、不打王'}</b><p class="s" id="next">${o.kind === 'architect' ? '打贏後開獎勵台，點皇家通道室，按 F10' : '都做完了，再按一次 F10 結束這趟'}</p>`); else
      ban = note('✓', '', `<b class="g">${t[0]}</b><p class="s">${t[1]}</p>`, '', then + ' long'); }
    else ban = note('等等', 'w', `<b>${r.why ? '這手牌先別放' : esc(plain(r.goal))}</b>${r.why ? `<p>${esc(r.why)}</p><p class="s">點一張牌讓能放的格子亮起來，再按 F10，我照亮的格子再找一次</p>` : `<p class="s">${esc(plain(r.tip))}</p>`}`, '', then + ' long');
    if (N && !r.reward && !(N === 1 && L[0].re)) list = `<div class="b pl" style="left:${f(Math.min(D.width - 5.4 * dx, X + 5.3 * dx))}px;top:${f(Math.max(4, Y - 2.3 * dy))}px;width:${f(5.3 * dx)}px"><div class="t"><span>${esc(o.title ? plain(o.title) : plain(r.goal))}</span><i>共 ${N} 步</i></div><ol>${L.slice(0, 9).map((x, n) => `<li class="${x.done ? 'ok' : n === no - 1 ? 'now' : ''}"><em>${x.done ? '✓' : n + 1}</em>${ic(x)}<span>${esc(x.name)}</span>${x.opt && !x.re ? '<small>選用</small>' : ''}</li>`).join('')}</ol>${left ? `<p class="s">不用放：${left}</p>` : ''}${r.warn && r.warn[0] && !r.why && no <= 1 ? `<p class="s y">${esc(plain(r.warn[0]))}</p>` : ''}<p class="s">順序已固定，F10 只核對。F9 縮小</p></div>`;
  }
  if (todo.length) list = `<div class="b pl" style="left:${f(Math.min(D.width - 6.1 * dx, X + 5.3 * dx))}px;top:${f(Math.max(4, Y - 2.3 * dy))}px;width:${f(6 * dx)}px"><div class="t"><span>接下來</span><i>${r.inside ? '已經進神廟' : '牌都放好了'}</i></div><ol>${todo.map((x, n) => `<li class="${r.inside && !n ? 'ok' : 'w'}"><em>${r.inside && !n ? '✓' : n + 1}</em><span>${esc(x)}</span></li>`).join('')}</ol>${left ? `<p class="s">不用放：${left}</p>` : ''}<p class="s">${r.inside ? 'F9 縮小' : '進去後忘了就按 F10。F9 縮小'}</p></div>`;
  if (r.reward && r.rw && q !== 'access' && (r.rw.access || !r.rw.offer)) { const old = tpNext && tpNext.r.tail && tpNext.r.rw; tpNext = { r: { geo: G, reward: true, tail: true, rw: { ...r.rw, loot: r.rw.loot && r.rw.loot.length ? r.rw.loot : old && old.loot || [] } }, sz, end: true, at: Date.now() }; } // 鑰匙房放好後，隨時都可以關主控台收尾
  else if (!q && !r.run && r.finished && (!s || s.opt && !s.re)) tpNext = { r: { ...r, cur: null, ok: [], off: [], inside: true }, sz, end: !['architect', 'wait'].includes(o.kind), at: Date.now() }; else if (!q || q === 'access') tpNext = null;
  if (r.reward && r.rw) { const w = r.rw, now = !w.access && (w.offer || q === 'access') ? 0 : s || q === 'pick' ? 1 : r.tail ? 3 : 2, rows = [[w.access, '皇家通道室', w.access ? '' : '必放'], ...w.placed.map(n => [true, n, '']), [now > 1, '其他獎勵房', '可以不放'], [now > 2, '關掉主控台，按 F10', ''], [false, '領獎勵，離開神廟', '做完按 F10']]; if (!w.access && !w.offer && q !== 'access') rows.shift(); let hit = false;
    list = `<div class="b pl" style="left:${f(Math.min(D.width - 5.4 * dx, X + 5.3 * dx))}px;top:${f(Math.max(4, Y - 2.3 * dy))}px;width:${f(5.3 * dx)}px"><div class="t"><span>打完建築師</span></div><ol>${rows.map(([d, t, x], n) => { const c = d ? 'ok' : hit ? '' : (hit = true, 'now'); return `<li class="${c}"><em>${d ? '✓' : n + 1}</em><span>${esc(t)}</span>${x ? `<small>${x}</small>` : ''}</li>`; }).join('')}</ol><p class="s">F9 縮小</p></div>`; }
  const KN = opt().ck ? 'Ctrl+' : '', html = `<style>${TPCSS}.b{font-size:${f(Math.max(12, 15.5 * u))}px}</style><svg width="${D.width}" height="${D.height}" style="position:absolute;inset:0">${svg}</svg>${first}${ban}${list}`.split(/(src="[^"]*")/).map((x, n) => n % 2 ? x : x.replace(/\bF(9|10)\b/g, KN + 'F$1')).join('');
  if (ov && !ov.isDestroyed() && ov.kind !== 'tp') ovHide();
  if (!ov || ov.isDestroyed()) { const o = ov = new BrowserWindow({ x: D.x, y: D.y, width: D.width, height: D.height, frame: false, transparent: true, hasShadow: false, focusable: false, skipTaskbar: true, resizable: false, enableLargerThanScreen: true, alwaysOnTop: true, show: false, webPreferences: { sandbox: true, contextIsolation: true } }); o.kind = 'tp'; o.setIgnoreMouseEvents(true); o.setAlwaysOnTop(true, 'screen-saver'); await o.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(OVH)); if (ov !== o || o.isDestroyed()) return; o.showInactive(); }
  await ov.webContents.executeJavaScript(`document.body.classList.remove('mini');document.body.innerHTML=${JSON.stringify(html)};0`).catch(() => {});
  clearTimeout(ovT); clearInterval(ovW); const t0 = Date.now(); ov.min = false; ov.born = t0; ov.out = !!(r.tail || r.inside); tpBar(null); ov.tag = s && !s.re && N ? `${no}／${N}` : s && s.re ? '先重骰' : r.reward ? r.tail ? '領獎勵' : '選獎勵房' : { architect: '打建築師', queen: '打女王' }[o.kind] || ''; let last = "", t = t0, held = false, on = 0, gone = false; const cx = X + 5 * dx, cy = 30 * u, pick = [...(G.hand || []), ...(G.inventory || [])].filter(c => c && c.x), [sx, sy] = s ? at(s.i) : [0, 0];
  // 不看畫面，只看滑鼠：碰到主控台右上的關閉鈕就收；拿過牌、停過綠框再離開，就把綠框收掉，免得擋住剛放好的牌
  ovW = setInterval(() => { const c = screen.getCursorScreenPoint(), x = c.x - D.x, y = c.y - D.y, p = x + ',' + y, now = Date.now(); if (p !== last) { last = p; t = now; }
    if (s && !s.re && !gone) { if (pick.some(c => Math.hypot(x - c.x * k, y - c.y * k) < c.size * .6 * k)) held = true; const over = Math.abs(x - sx) / dx + Math.abs(y - sy) / dy < .9; if (over) on ||= now; else if (on) { if (held && now - on > 140) { gone = true; ov.webContents.executeJavaScript(`{const h=document.getElementById('s0'),x=document.getElementById('next');if(h)h.remove();if(x&&${!r.reward}){x.className='y';x.textContent='放好了就按 ${opt().ck ? 'Ctrl+' : ''}F10，確認有沒有放對'}};0`).catch(() => {}); } on = 0; } }
    if (!r.tail && !r.inside && Math.hypot(x - cx, y - cy) < 24 * u) { if (r.reward && tpNext && tpNext.r.tail) { clearInterval(ovW); tpShow(tpNext.r, tpNext.sz).catch(() => {}); } else ovHide(); return; }
    if (now - t > 6e5 || now - t0 > 15 * 6e4) { ovHide(); return; } if (!ov.min && (r.run || r.finished || r.tail) && now - ov.born > 25e3) tpMin(true); }, 60);
}
ipcMain.handle('scantemple', async () => { const i = shotImg; shotImg = null; if (!i) return true; try { if (!shotNo && await tLive(i)) return true;
  if (tpNext && Date.now() - tpNext.at < 18e5) { // 畫面上沒有主控台：清單開著時按＝做完了；收著時按＝再看一次
    if (shotOut && tpNext.end) { tpNext = null; await ovShow({ msg: '這趟完成了！下一趟打開神廟主控台，再按 F10' }); return true; }
    tpNext.at = Date.now(); await tpShow(tpNext.r, tpNext.sz); return true; } return false; }
  catch (e) { log('神廟：' + String(e && e.message).slice(0, 200)); ovHide(); await ovShow({ msg: '這次沒讀成功，再按一次 F10' }); return true; } });
async function tShot() {
  if (tBusy || !tw || tw.isDestroyed()) return; tBusy = true;
  try { const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), f = d.scaleFactor, o = win.isVisible() ? win.getOpacity() : 0; let img; ovHide();
    if (o) { win.setOpacity(0); await sleep(90); } try { if (process.env.PRICE_SHOT) img = nativeImage.createFromPath(process.env.PRICE_SHOT); else { const l = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * f), height: Math.round(d.size.height * f) } }), s = l.find(x => x.display_id === String(d.id)) || l[0]; img = s && s.thumbnail; } } finally { if (o) win.setOpacity(o); }
    if (!img || img.isEmpty() || !tw || tw.isDestroyed()) return; if (tw.isMinimized()) tw.restore(); tw.show(); tw.moveTop(); tw.focus();
    await tPaste(img);
  } catch {} finally { tBusy = false; }
}
let KH = null; function keys() { // F8／F9／F10 會被整個佔用，和語音軟體打架時可以改成 Ctrl＋F8／F9／F10
  KH ??= { F8: once(() => { setCollapsed(false); win.showInactive(); say('hot', clipboard.readText().slice(0, 8000)); }), F9: once(() => { if (ov && !ov.isDestroyed() && ov.kind === 'tp' && (collapsed || !ov.min)) tpMin(!ov.min); else setCollapsed(!collapsed); }), F10: once(scan) };
  const p = opt().ck ? 'Control+' : '', r = {}; for (const n in KH) { globalShortcut.unregister(n); globalShortcut.unregister('Control+' + n); } ['F8', 'F9', 'F10'].forEach((n, i) => { r['k' + (i + 1)] = globalShortcut.register(p + n, KH[n]); }); return r; }
const big = a => ({ width: Math.min(BIG.width, a.width), height: Math.min(BIG.height, a.height) }); // 固定大小，螢幕太小才縮
function setCollapsed(v) {
  if (v === collapsed) return; collapsed = v; const b = win.getBounds();
  if (v) { bigBounds = b; const same = iconPos && openedAt && openedAt.x === b.x && openedAt.y === b.y; if (!same) iconPos = { x: Math.round(b.x + (b.width - ICON.width) / 2), y: b.y }; // 往上收在視窗上緣中間
    win.setBounds({ ...iconPos, ...ICON }); }
  else { iconPos = { x: b.x, y: b.y }; const a = screen.getDisplayMatching(b).workArea, g = big(a), c = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
    const mx = b.x + b.width / 2, my = b.y + b.height / 2; // 左右以小橫條置中、從它的上緣往下展開，碰到螢幕邊才推回來
    openedAt = { x: c(Math.round(mx - g.width / 2), a.x, a.x + a.width - g.width), y: c(b.y, a.y, a.y + a.height - g.height) };
    win.setBounds({ ...openedAt, ...g }); openedAt = { x: win.getBounds().x, y: win.getBounds().y }; say('from', [Math.round(mx - openedAt.x), Math.round(my - openedAt.y)]); }
  say('collapsed', v);
}
function create() {
  const a = screen.getPrimaryDisplay().workArea, st = (load('settings.json') || {}).bounds;
  const ok = st && screen.getAllDisplays().some(d => st.x >= d.workArea.x - 20 && st.x < d.workArea.x + d.workArea.width - 80 && st.y >= d.workArea.y - 5 && st.y < d.workArea.y + d.workArea.height - 60);
  const wa = ok ? screen.getDisplayMatching(st).workArea : a, g = big(wa), px = ok ? st.x : a.x + a.width - g.width - 20, py = ok ? st.y : a.y + 40;
  win = new BrowserWindow({ ...g, x: Math.max(wa.x, Math.min(px, wa.x + wa.width - g.width)), y: Math.max(wa.y, Math.min(py, wa.y + wa.height - g.height)), resizable: false, frame: false, transparent: true, hasShadow: false, alwaysOnTop: true, fullscreenable: false, maximizable: false, title: '我愛撿破爛', icon: path.join(__dirname, 'icon.ico'), show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.setAlwaysOnTop(true, 'screen-saver'); win.loadFile('index.html'); win.once('ready-to-show', () => win.showInactive());
  win.webContents.on('will-navigate', e => e.preventDefault()); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('close', () => { if (tw && !tw.isDestroyed()) tw.destroy(); ovHide(); const st2 = load('settings.json') || {}; st2.bounds = collapsed ? bigBounds : win.getBounds(); save('settings.json', st2); });
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { win.showInactive(); setCollapsed(false); } });
  app.whenReady().then(() => {
    create();
    let bad = false; try { bad = fs.existsSync(file('running')); fs.writeFileSync(file('running'), '1'); } catch {} log(`打開 ${VER}${opt().soft ? '（相容模式）' : ''}${bad ? '，上次沒有正常關閉' : ''}`);
    win.on('unresponsive', () => log('視窗沒有回應')); win.on('responsive', () => log('視窗恢復了')); setTimeout(low, 3000); app.on('web-contents-created', () => setTimeout(low, 1500));
    const K = keys(); if (process.env.PRICE_SHOT) { global.__scan = scan; global.__tshot = tShot; global.__f9 = KH.F9; }
    let told = VER; setInterval(() => { const v = diskVer(); if (v !== told) { told = v; if (v !== VER) say('newver', v); } }, 4000);
    const look = () => checkOnline().then(o => o && say('newver', o.version, o.notes)).catch(() => {}); setTimeout(look, process.env.PRICE_FEED ? 800 : 6000); setInterval(look, 3 * 36e5);
    win.webContents.once('did-finish-load', () => say('keys', K));
  });
  app.on('window-all-closed', () => app.quit()); app.on('will-quit', () => { globalShortcut.unregisterAll(); log('關閉'); clean(); });
}
