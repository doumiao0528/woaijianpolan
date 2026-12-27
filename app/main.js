const { app, BrowserWindow, ipcMain, globalShortcut, clipboard, net, shell, screen } = require('electron');
const fs = require('fs'), path = require('path');
const Core = require('./core.js'), Engine = require('./engine.js');
const MOCK = process.env.PRICE_MOCK ? require(process.env.PRICE_MOCK) : null;
const HOST = Engine.HOST, BIG = { width: 780, height: 640 }, ICON = { width: 250, height: 48 };
// 查不到即時匯率時的備用值（2026-12-27 台服）
const FALLBACK = { divine: 1, chaos: 1 / 30.7, exalted: 1 / 728, chance: 1 / 21.8, alch: 1 / 416, regal: 1 / 245, annul: 209 / 728, mirror: 695, 'fracturing-orb': 4.07, 'perfect-exalted-orb': 2.7, 'perfect-chaos-orb': 2.81 };
let win, S = null, collapsed = false, bigBounds = null, iconPos = null, openedAt = null, job = 0, last = null, dragT = null;
app.setPath('userData', path.join(app.getPath('appData'), '豆苗查價')); // 改名後沿用原本的設定
const VER = require('./package.json').version;
const OPT = { dim: true, dimSec: 15, dimTo: 45, unit: 'auto' };
const opt = () => ({ ...OPT, ...((load('settings.json') || {}).opt || {}) });
const mk = new Map(); // 通貨行情快取
const file = n => path.join(app.getPath('userData'), n);
const load = n => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return null; } };
const save = (n, d) => { try { fs.writeFileSync(file(n), JSON.stringify(d)); } catch {} };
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
  S = { ...c, at: Date.now(), idx: Core.buildIndex(c.stats), league: c.leagues.includes(st.league) ? st.league : c.leagues[0], rates: S ? S.rates : { ...FALLBACK }, live: S ? S.live : false, last: S ? S.last : null, slots: Array.isArray(st.slots) && st.slots.length === 3 && st.slots.every(i => c.names[i]) ? st.slots : ['divine', 'exalted', 'chaos'] };
  await refresh();
  return S;
}
async function market(id, force) { // 10 分鐘內不重抓；來源每小時更新一次
  const c = mk.get(id); if (c && Date.now() - c.at < (force ? 5e3 : 6e5)) return c.pairs;
  let pairs = []; try { pairs = Core.parseMarket(await http(`https://poe2db.tw/tw/Economy_${encodeURIComponent(id)}`)); down = false; } catch { down = true; return c ? c.pairs : []; } // 沒連上就不記成「查不到」
  if (!pairs.length && c && c.pairs.length) return c.pairs;
  mk.set(id, { at: Date.now(), pairs }); return pairs;
}
async function refresh(force) {
  const p = await market('divine', force), g = n => (p.find(x => x.quote === n) || {}).now, e = g('崇高石'), c = g('混沌石');
  S.live = !!(e && c); if (e) S.rates.exalted = 1 / e; if (c) S.rates.chaos = 1 / c; S.last = p.length ? Math.max(...p.map(x => x.last)) : null;
}
async function toDiv(id, force) {
  if (id === 'divine') return 1; if (id === 'exalted' || id === 'chaos') return S.rates[id];
  const p = await market(id, force), f = [...p].sort((a, b) => (b.quote === '神聖石') - (a.quote === '神聖石') || b.vol - a.vol)[0]; if (!f) return S.rates[id] || null;
  const v = f.now * ({ 神聖石: 1, 崇高石: S.rates.exalted, 混沌石: S.rates.chaos }[f.quote] || NaN); if (v > 0) S.rates[id] = v; return v || null;
}
const pub = () => ({ leagues: S.leagues, league: S.league, live: S.live, ex: Math.round(1 / S.rates.exalted), chaos: +(1 / S.rates.chaos).toFixed(1), rates: { chaos: S.rates.chaos, exalted: S.rates.exalted }, slots: S.slots, last: S.last, cats: S.cats, opt: opt(), ver: VER });
function fail(e) { return { error: e.message || String(e), verify: !!e.verify }; }

ipcMain.handle('init', async (_, f) => { try { await init(f); return pub(); } catch (e) { return fail(e); } });
ipcMain.handle('league', (_, l) => { if (S && S.leagues.includes(l)) { S.league = l; ofs.clear(); save('settings.json', { ...(load('settings.json') || {}), league: l }); } });
const viewOf = it => { const v = { name: it.name, base: it.base, rarity: it.rarity, cat: it.cat, ilvl: it.ilvl, corrupted: it.corrupted, unknown: it.unknown, work: it.work, mods: it.mods.map(m => ({ text: m.text, src: m.src, type: m.type, on: m.on })) };
  if (it.ask) v.ask = { ...it.ask, name: S.names[it.ask.cur] || it.ask.cur, div: S.rates[it.ask.cur] ? it.ask.amount * S.rates[it.ask.cur] : null }; return v; };
const setOff = (it, off) => { if (Array.isArray(off)) it.mods.forEach((m, i) => { m.on = !off.includes(i); }); };
const ctxOf = my => ({ transport: http, league: S.league, rates: S.rates, names: S.names, idx: S.idx, note: t => my === job && say('note', t), dead: () => my !== job, pool: last && last.pool, cache: last && last.cache });
ipcMain.handle('query', async (_, raw, off, fresh) => {
  const my = ++job; raw = String(raw).slice(0, 8000);
  try {
    await init(); const it = Core.parse(raw, S.idx, S.bases); if (it.error) return { error: it.error }; setOff(it, off);
    if (!last || last.raw !== raw || fresh) last = { raw, it, pool: new Map(), cache: new Map() }; last.it = it; const view = viewOf(it); if (!off) say('item', view);
    const res = await Engine.run(it, ctxOf(my)); if (my !== job) return { stale: true }; last.url = res.url; last.steps = res.steps;
    const p = pub(); delete p.cats; return { item: view, ...res, ...p };
  } catch (e) { return my !== job || e.stale ? { stale: true } : fail(e); }
});
// 勾選改變時：先用手上已有的掛單立刻重排，不連網路
ipcMain.handle('rerank', (_, off) => { if (!last || !S) return null; job++; setOff(last.it, off); const p = pub(); delete p.cats; return { item: viewOf(last.it), ...Engine.rank(last.it, [...last.pool.values()], ctxOf(job)), steps: last.steps || [], url: last.url, ...p }; });
ipcMain.handle('div', async (_, id) => { try { await init(); if (!S.names[id]) return null; return await toDiv(id); } catch { return null; } });
ipcMain.handle('shortcut', () => { try { return process.platform === 'win32' && shell.writeShortcutLink(path.join(app.getPath('desktop'), '我愛撿破爛.lnk'), { target: process.execPath, cwd: path.dirname(process.execPath), description: '我愛撿破爛', icon: process.execPath, iconIndex: 0 }); } catch { return false; } });
ipcMain.handle('marks', (_, m) => { // 記號只存在自己電腦
  if (m && typeof m === 'object') save('marks.json', { names: m.names || {}, list: (Array.isArray(m.list) ? m.list : []).slice(0, 300) }); return load('marks.json') || { names: {}, list: [] }; });
ipcMain.handle('stop', () => { job++; last = null; });
ipcMain.handle('opt', (_, o) => { const n = { ...opt(), ...Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => k in OPT && typeof v === typeof OPT[k])) }; save('settings.json', { ...(load('settings.json') || {}), opt: n }); return n; });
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
const restart = () => { const st = load('settings.json') || {}; st.bounds = collapsed ? bigBounds : win.getBounds(); save('settings.json', st); app.relaunch(); app.exit(0); };
const diskVer = () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version; } catch { return VER; } };
ipcMain.handle('update', async (_, apply) => { let v = diskVer(), err = null;
  if (v === VER) { try { if (!apply || !online) await checkOnline(); if (apply && online) { await install(online); v = diskVer(); } } catch (e) { err = e.message === 'write' ? '寫不進程式資料夾，請把整個資料夾移到桌面再試' : apply ? '更新沒下載完整，程式維持原樣，等一下再試' : '現在連不上更新來源'; } }
  if (apply && !err && v !== VER) restart(); return { cur: VER, next: v !== VER ? v : online ? online.version : null, notes: online && String(online.notes || '').slice(0, 60), err }; });
ipcMain.handle('ratio', async (_, ids, force) => { try { const before = S && S.last; await init(); await refresh(force);
  if (Array.isArray(ids) && ids.length === 3 && ids.every(i => S.names[i])) { S.slots = ids; save('settings.json', { ...(load('settings.json') || {}), slots: ids }); }
  const d = []; for (const i of S.slots) d.push(await toDiv(i, force)); return { slots: S.slots, values: d.map(x => x && d[0] ? d[0] / x : null), live: S.live, last: S.last, same: before === S.last, down }; } catch (e) { return fail(e); } });
// 成交價先回傳；別人的開價另外排隊抓，不拖住畫面
ipcMain.handle('currency', async (_, id, force) => { try { await init(); if (!S.names[id]) return { error: '找不到這種通貨。' }; const [, pairs] = await Promise.all([refresh(force), market(id, force)]), c = ofs.get(id);
  return { id, name: S.names[id], down: !mk.has(id), pairs: pairs.map(p => ({ ...p, hours: p.hours.slice(-24) })).sort((a, b) => b.vol - a.vol), offers: c && Date.now() - c.at < 3e5 && !(force && Date.now() - c.at > 2e4) ? c : null, rates: { chaos: S.rates.chaos, exalted: S.rates.exalted } }; } catch (e) { return fail(e); } });
const ofs = new Map(); let ofJob = 0, ofBlock = 0;
ipcMain.handle('offers', async (_, id) => { const my = ++ofJob, dead = () => { if (my !== ofJob) throw Object.assign(new Error('stale'), { stale: true }); }, wait = s => { dead(); say('offwait', { id, s }); };
  try { await init(); if (!S.names[id]) return { list: [], at: Date.now() };
    for (let n = 0; n < 3; n++) {
      while (Date.now() < ofBlock) { wait(Math.ceil((ofBlock - Date.now()) / 1000)); await new Promise(r => setTimeout(r, 1000)); } dead();
      try { const list = await Engine.listings(id, { transport: (u, o) => { dead(); return http(u, { ...o, raw429: true }); }, league: S.league, rates: S.rates, names: S.names, wait }); const c = { list, at: Date.now() }; ofs.set(id, c); return my === ofJob ? c : { stale: true }; }
      catch (e) { if (!e.after) throw e; ofBlock = Date.now() + e.after * 1000 + 500; }
    } return { list: [], err: '市集現在查太多次，晚點再按更新。' };
  } catch (e) { return e.stale ? { stale: true } : { list: [], err: e.message }; } });
ipcMain.handle('offstop', () => { ofJob++; });
ipcMain.handle('drag', (_, on) => { // 小圖示拖曳：跟著滑鼠移動，放開時回報有沒有真的移動
  if (on) { const c = screen.getCursorScreenPoint(), b = win.getBounds(); let moved = false; clearInterval(dragT);
    dragT = setInterval(() => { const n = screen.getCursorScreenPoint(), dx = n.x - c.x, dy = n.y - c.y; if (Math.abs(dx) + Math.abs(dy) > 4) moved = true; if (moved) win.setBounds({ x: b.x + dx, y: b.y + dy, ...ICON }); dragT.moved = moved; }, 10); return; }
  const mv = !!(dragT && dragT.moved); clearInterval(dragT); dragT = null; if (mv) { const b = win.getBounds(), a = screen.getDisplayMatching(b).workArea; iconPos = { x: Math.max(a.x, Math.min(b.x, a.x + a.width - ICON.width)), y: Math.max(a.y, Math.min(b.y, a.y + a.height - ICON.height)) }; win.setBounds({ ...iconPos, ...ICON }); } return mv; });
ipcMain.handle('clip', () => clipboard.readText().slice(0, 8000));
ipcMain.handle('copy', (_, t) => clipboard.writeText(String(t)));
ipcMain.handle('open', (_, u) => { if (/^https:\/\/pathofexile\.tw\/trade2\//.test(u)) shell.openExternal(u); });
ipcMain.handle('verify', () => { const w = new BrowserWindow({ width: 1000, height: 760, title: '台服市集', autoHideMenuBar: true, webPreferences: { sandbox: true } }); w.loadURL(`${HOST}/trade2/search/poe2`); });
ipcMain.handle('collapse', (_, v) => setCollapsed(v)); ipcMain.handle('quit', () => app.quit());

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
  win.on('close', () => { const st2 = load('settings.json') || {}; st2.bounds = collapsed ? bigBounds : win.getBounds(); save('settings.json', st2); });
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { win.showInactive(); setCollapsed(false); } });
  app.whenReady().then(() => {
    create();
    const k1 = globalShortcut.register('F8', () => { setCollapsed(false); win.showInactive(); say('hot', clipboard.readText().slice(0, 8000)); });
    const k2 = globalShortcut.register('F9', () => setCollapsed(!collapsed));
    let told = VER; setInterval(() => { const v = diskVer(); if (v !== told) { told = v; if (v !== VER) say('newver', v); } }, 4000);
    const look = () => checkOnline().then(o => o && say('newver', o.version, o.notes)).catch(() => {}); setTimeout(look, process.env.PRICE_FEED ? 800 : 6000); setInterval(look, 3 * 36e5);
    win.webContents.once('did-finish-load', () => say('keys', { k1, k2 }));
  });
  app.on('window-all-closed', () => app.quit()); app.on('will-quit', () => globalShortcut.unregisterAll());
}
