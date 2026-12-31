const { app, BrowserWindow, ipcMain, globalShortcut, clipboard, net, shell, screen, desktopCapturer, nativeImage, protocol, session } = require('electron');
protocol.registerSchemesAsPrivileged([{ scheme: 'temple', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const fs = require('fs'), path = require('path');
const Core = require('./core.js'), Engine = require('./engine.js');
const MOCK = process.env.PRICE_MOCK ? require(process.env.PRICE_MOCK) : null;
const HOST = Engine.HOST, BIG = { width: 780, height: 640 }, ICON = { width: 250, height: 48 };
// 查不到即時匯率時的備用值（2026-12-27 台服）
const FALLBACK = { divine: 1, chaos: 1 / 30.7, exalted: 1 / 728, chance: 1 / 21.8, alch: 1 / 416, regal: 1 / 245, annul: 209 / 728, mirror: 695, 'fracturing-orb': 4.07, 'perfect-exalted-orb': 2.7, 'perfect-chaos-orb': 2.81 };
let win, S = null, collapsed = false, bigBounds = null, iconPos = null, openedAt = null, job = 0, last = null, dragT = null;
app.setPath('userData', path.join(app.getPath('appData'), '豆苗查價')); // 改名後沿用原本的設定
const VER = require('./package.json').version;
const OPT = { dim: true, dimSec: 15, dimTo: 45, unit: 'auto', weak: '', soft: false, ck: false };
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
ipcMain.handle('bar', (_, w) => { ICON.width = Math.max(150, Math.min(460, Math.ceil(+w || 250))); if (collapsed && !dragT) { const b = win.getBounds(); if (b.width !== ICON.width) win.setBounds({ x: b.x, y: b.y, ...ICON }); } });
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
ipcMain.handle('drag', (_, on) => { // 小圖示拖曳：跟著滑鼠移動，放開時回報有沒有真的移動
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
function ovHide() { clearTimeout(ovT); clearInterval(ovW); if (ov && !ov.isDestroyed()) ov.destroy(); ov = null; }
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
  await ov.webContents.executeJavaScript(`document.body.innerHTML=${JSON.stringify(html)};0`).catch(() => {}); clearTimeout(ovT); if (msg) ovT = setTimeout(ovHide, 2500);
}
let ovQ = Promise.resolve(); ipcMain.handle('scanshow', (_, p) => { ovQ = ovQ.then(() => p ? ovShow(p) : ovHide()).catch(() => {}); return ovQ; });
async function scan() {
  if (ovBusy) return; ovBusy = true; const shown = !!ov;
  try { ovD = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()); const f = ovD.scaleFactor, sz = { width: Math.round(ovD.size.width * f), height: Math.round(ovD.size.height * f) }; let img;
    const mine = !collapsed && win.isVisible() && win.getBounds().x < ovD.bounds.x + ovD.bounds.height * 1.16 ? win.getOpacity() : 0; // 自己的視窗擋到清單就先透明一下
    if (ov && !ov.isDestroyed()) ov.setOpacity(0); if (mine) win.setOpacity(0); if (shown || mine) await sleep(90);
    try { if (process.env.PRICE_SHOT) img = nativeImage.createFromPath(process.env.PRICE_SHOT); else { const l = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: sz }); const s = l.find(x => x.display_id === String(ovD.id)) || l[0]; img = s && s.thumbnail; } } finally { if (mine) win.setOpacity(mine); if (ov && !ov.isDestroyed()) ov.setOpacity(1); }
    if (!img || img.isEmpty()) { await ovShow({ msg: '抓不到畫面，遊戲請用「無邊框視窗」' }); return; }
    const a = img.getSize(), c = img.crop({ x: 0, y: 0, width: Math.min(a.width, Math.round(a.height * .87)), height: a.height }), g = c.getSize(); say('scan', { w: g.width, h: g.height, buf: c.toBitmap(), shown });
  } catch { await ovShow({ msg: '抓不到畫面，再按一次 F10' }); } finally { ovBusy = false; }
}
// 神廟規劃：獨立視窗，內容都在程式裡，整個視窗禁止連網。截圖要自己按 Ctrl+Alt+F8，按一次截一張
let tw = null, tBusy = false; const TKEY = 'Control+Alt+F8', TM = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml', webp: 'image/webp' };
let aTree = null; ipcMain.handle('atree', () => aTree || (aTree = JSON.parse(require('zlib').brotliDecompressSync(Buffer.from(Engine.ATREE, 'base64')).toString('utf8'))));
let tSes = null; function tSession() { if (tSes) return tSes; const s = session.fromPartition('persist:temple'), F = JSON.parse(require('zlib').brotliDecompressSync(Buffer.from(Engine.TEMPLE, 'base64')).toString('utf8'));
  s.protocol.handle('temple', q => { const n = decodeURIComponent(new URL(q.url).pathname).slice(1) || 'index.html', x = Object.hasOwn(F, n) ? F[n] : null, t = n.split('.').pop(); return x === null ? new Response('', { status: 404 }) : new Response(t === 'webp' ? Buffer.from(x, 'base64') : x, { headers: { 'Content-Type': TM[t] + (t === 'webp' ? '' : '; charset=utf-8') } }); });
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(temple|blob|data|devtools):/.test(d.url) })); s.setPermissionRequestHandler((_, k, cb) => cb(false)); return tSes = s; }
ipcMain.handle('temple', () => { try {
  if (tw && !tw.isDestroyed()) { if (tw.isMinimized()) tw.restore(); tw.show(); setCollapsed(true); return true; }
  const a = screen.getDisplayMatching(win.getBounds()).workArea, w = Math.min(1500, Math.round(a.width * .94)), h = Math.min(980, Math.round(a.height * .94)), ses = tSession();
  tw = new BrowserWindow({ width: w, height: h, x: a.x + ((a.width - w) >> 1), y: a.y + ((a.height - h) >> 1), minWidth: 760, minHeight: 520, title: '神廟規劃', icon: path.join(__dirname, 'icon.ico'), autoHideMenuBar: true, backgroundColor: '#091216', show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const me = tw, k = globalShortcut.register(TKEY, once(tShot)); me.on('unresponsive', () => log('神廟規劃沒有回應')); me.removeMenu(); me.webContents.on('will-navigate', e => e.preventDefault()); me.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  me.once('ready-to-show', () => { me.show(); setCollapsed(true); }); me.on('closed', () => { if (k) globalShortcut.unregister(TKEY); tw = null; if (win && !win.isDestroyed()) setCollapsed(false); }); me.loadURL('temple://app/index.html' + (k ? '' : '#manual')); return true;
} catch (e) { return false; } });
async function tShot() {
  if (tBusy || !tw || tw.isDestroyed()) return; tBusy = true;
  try { const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), f = d.scaleFactor, o = win.isVisible() ? win.getOpacity() : 0; let img; ovHide();
    if (o) { win.setOpacity(0); await sleep(90); } try { if (process.env.PRICE_SHOT) img = nativeImage.createFromPath(process.env.PRICE_SHOT); else { const l = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * f), height: Math.round(d.size.height * f) } }), s = l.find(x => x.display_id === String(d.id)) || l[0]; img = s && s.thumbnail; } } finally { if (o) win.setOpacity(o); }
    if (!img || img.isEmpty() || !tw || tw.isDestroyed()) return; if (tw.isMinimized()) tw.restore(); tw.show(); tw.moveTop(); tw.focus();
    await tw.webContents.executeJavaScript(`(async () => { const m = document.querySelector('dialog[open]'); if (m && !m.onpaste) { const x = m.querySelector('[data-back]'); x ? x.click() : m.close(); await new Promise(r => setTimeout(r, 80)); } const t = document.querySelector('[data-tab="build"]'); if (document.getElementById('build').hidden) t.click(); const u = Uint8Array.from(atob('${img.toPNG().toString('base64')}'), c => c.charCodeAt(0)), d = new DataTransfer(); d.items.add(new File([u], 'temple.png', { type: 'image/png' })); (document.querySelector('dialog[open]') || document).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); return 1; })()`);
  } catch {} finally { tBusy = false; }
}
let KH = null; function keys() { // F8／F9／F10 會被整個佔用，和語音軟體打架時可以改成 Ctrl＋F8／F9／F10
  KH ??= { F8: once(() => { setCollapsed(false); win.showInactive(); say('hot', clipboard.readText().slice(0, 8000)); }), F9: once(() => setCollapsed(!collapsed)), F10: once(scan) };
  const p = opt().ck ? 'Control+' : '', r = {}; for (const n in KH) { globalShortcut.unregister(n); globalShortcut.unregister('Control+' + n); } ['F8', 'F9', 'F10'].forEach((n, i) => { r['k' + (i + 1)] = globalShortcut.register(p + n, KH[n]); }); return r; }
const big = a => ({ width: Math.min(BIG.width, a.width), height: Math.min(BIG.height, a.height) }); // 固定大小，螢幕太小才縮
function setCollapsed(v) {
  if (v === collapsed) return; collapsed = v; const b = win.getBounds();
  if (v) { bigBounds = b; const same = iconPos && openedAt && openedAt.x === b.x && openedAt.y === b.y; if (!same) iconPos = { x: b.x + b.width - ICON.width, y: b.y };
    win.setBounds({ ...iconPos, ...ICON }); }
  else { iconPos = { x: b.x, y: b.y }; const a = screen.getDisplayMatching(b).workArea, g = big(a), c = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
    openedAt = { x: c(b.x + b.width - g.width, a.x, a.x + a.width - g.width), y: c(b.y, a.y, a.y + a.height - g.height) };
    win.setBounds({ ...openedAt, ...g }); openedAt = { x: win.getBounds().x, y: win.getBounds().y }; }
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
    const K = keys(); if (process.env.PRICE_SHOT) { global.__scan = scan; global.__tshot = tShot; }
    let told = VER; setInterval(() => { const v = diskVer(); if (v !== told) { told = v; if (v !== VER) say('newver', v); } }, 4000);
    const look = () => checkOnline().then(o => o && say('newver', o.version, o.notes)).catch(() => {}); setTimeout(look, process.env.PRICE_FEED ? 800 : 6000); setInterval(look, 3 * 36e5);
    win.webContents.once('did-finish-load', () => say('keys', K));
  });
  app.on('window-all-closed', () => app.quit()); app.on('will-quit', () => { globalShortcut.unregisterAll(); log('關閉'); clean(); });
}
