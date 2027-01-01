/* AVL OS apps layer: AVL Store (600+ apps), installed apps, real app windows, notifications.
   Loaded after the main script; shares its globals (el, $, call, NATIVE, APPS, NAMES, wins, openApp, sget, sset, toast, esc, ico). */
(function () {
const byId = {}; STORE.forEach(a => byId[a.id] = a);
const KEY = a => (a.k === 'web' ? 'w:' : 'n:') + a.id;
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
/* ---- migrate ids from the first store ---- */
(function () { const m = sget('avl.apps', {}), map = { yt: 'w-youtube', wa: 'w-whatsapp', gv: 'w-google-voice', ig: 'w-instagram', sp: 'w-spotify', gm: 'w-gmail', mp: 'w-google-maps', cl: 'w-claude', wk: 'w-wikipedia', dc: 'w-google-docs', am: 'w-amazon' }; let ch = false; for (const k in map) if (m[k]) { m[map[k]] = 1; delete m[k]; ch = true; } if (ch) sset('avl.apps', m); })();
let webIn = sget('avl.apps', {}), custom = sget('avl.custom', []), pins = sget('avl.pins', []), pkgOK = new Set(); const busy = {};
custom.forEach(a => byId[a.id] = a);
const saveApps = () => { sset('avl.apps', webIn); sset('avl.custom', custom); sset('avl.pins', pins); };
const isIn = a => a.k === 'web' ? !!webIn[a.id] || custom.some(c => c.id === a.id) : a.k === 'win' ? custom.some(c => c.id === a.id) : pkgOK.has(a.p);
const installed = () => [...STORE, ...custom].filter(isIn);
const GBMB = kb => kb >= 1048576 ? (kb / 1048576).toFixed(1) + ' GB' : kb >= 1024 ? Math.round(kb / 1024) + ' MB' : kb + ' KB';
const KIND = a => a.k === 'web' ? 'App window' : a.k === 'win' ? 'Windows app' : 'Linux app';

/* ---- icons ---- */
P.appinst = '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>';
function appIcon(a, cls) {
  const l = esc((a.n || '?').trim()[0].toUpperCase());
  const img = a.k === 'web' && host(a.u) ? '<img alt="" src="https://www.google.com/s2/favicons?domain=' + host(a.u) + '&sz=64" onerror="this.remove()">' : '';
  return '<span class="ai ' + (cls || '') + '" style="--c:' + (a.col || '#22d3ee') + '">' + l + img + '</span>';
}
window.appIco = (k) => { const e = APPS[k]; return e && e.app ? appIcon(e.app) : ''; };

/* ---- registering installed apps as real AVL apps ---- */
function regApp(a) {
  const k = KEY(a); NAMES[k] = a.n;
  const goog = a.k === 'web' && NATIVE && /(^|\.)(google\.com|gmail\.com|youtube\.com)$/.test(host(a.u));
  if (goog) APPS['ww:' + a.id] = { t: a.n, w: 1080, h: 700, app: a, f: webAppBody };
  APPS[k] = (a.k === 'web' && !goog) ? { t: a.n, w: 1080, h: 700, app: a, f: webAppBody } : { t: a.n, native: true, app: a };
  return k;
}
function unreg(a) { const k = KEY(a); delete NAMES[k]; delete APPS[k]; pins = pins.filter(x => x !== k); if (PB[k]) { PB[k].remove(); delete PB[k]; } }
function syncReg() {
  const should = new Set(installed().map(KEY));
  Object.keys(APPS).filter(k => /^[wn]:/.test(k) && !should.has(k)).forEach(k => { const a = APPS[k].app; if (wins[k]) wins[k].el.querySelectorAll('.wh button')[2].click(); unreg(a); });
  installed().forEach(regApp);
  applyPins();
}
function applyPins() {
  pins.forEach(k => { if (!APPS[k] || PB[k]) return; const t = el('button', 'tb', ico(k)); t.title = NAMES[k]; t.onclick = () => openApp(k); PB[k] = t; $('#tasks').append(t); });
}
function pinApp(k, on) { pins = pins.filter(x => x !== k); if (on) pins.push(k); if (!on && PB[k] && !wins[k] && !CORE_PIN.includes(k)) { PB[k].remove(); delete PB[k]; } saveApps(); applyPins(); }
const CORE_PIN = ['files', 'yadu', 'store', 'settings', 'terminal'];
const pinned = k => CORE_PIN.includes(k) || pins.includes(k);

/* ---- notifications ---- */
const nc = el('div'); nc.id = 'notes'; document.body.append(nc);
function notify(o) {
  const d = el('div', 'note', '<div class="nt">' + esc(o.t || '') + '</div>' + (o.d ? '<div class="nd">' + esc(o.d) + '</div>' : ''));
  if (o.btns && o.btns.length) { const r = el('div', 'nb'); o.btns.forEach(([l, f]) => { const b = el('button', 'pill', l); b.onclick = () => { d.remove(); f(); }; r.append(b); }); d.append(r); }
  const x = el('button', 'nx', '✕'); x.onclick = () => d.remove(); d.append(x); nc.append(d);
  setTimeout(() => d.remove(), o.ms || 9000); while (nc.children.length > 4) nc.firstChild.remove();
}
window.notify = notify;

/* ---- app windows for websites (no browser chrome) ---- */
const AUTHH = /(^|\.)(accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com|appleid\.apple\.com|github\.com|facebook\.com|auth0\.com|okta\.com|google\.com)$/;
const root2 = h => h.split('.').slice(-2).join('.');
function webAppBody(b, rec, arg) {
  const app = this.app; b.style.overflow = 'hidden'; const view = el('div', 'view'); b.append(view);
  let wv; if (NATIVE) { wv = document.createElement('webview'); wv.setAttribute('partition', 'persist:app-' + app.id.replace(/[^a-z0-9-]/gi, '')); wv.setAttribute('allowpopups', ''); } else wv = document.createElement('iframe');
  const msg = el('div', 'vmsg'); view.append(wv, msg); const go = u => { msg.style.display = 'none'; if (NATIVE && wv.loadURL && wv.getWebContentsId) { try { wv.loadURL(u); return; } catch (e) {} } wv.src = u; }; wv.src = arg || app.u;
  if (NATIVE) {
    wv.addEventListener('dom-ready', () => { rec.wcid = wv.getWebContentsId(); rec.ready = true; });
    wv.addEventListener('did-start-loading', () => { msg.style.display = 'none'; });
    wv.addEventListener('did-fail-load', e => { if (!e.isMainFrame || e.errorCode === -3) return; msg.innerHTML = '<div style="font-size:20px;color:var(--tx)">' + esc(app.n) + ' can’t connect</div><div class="sm">' + esc(e.errorDescription || '') + '</div><div class="sm">Check your internet connection (Settings → Network).</div>'; msg.style.display = 'flex'; });
  }
  const wc = rec.el.querySelector('.wc'), mk = (t, svg, f) => { const x = document.createElement('button'); x.title = t; x.innerHTML = svg; x.onclick = f; wc.insertBefore(x, wc.firstChild); return x; };
  mk('Refresh', '<svg viewBox="0 0 10 10"><path d="M8.5 5A3.5 3.5 0 112.6 2.4M2.6.5v2h2"/></svg>', () => { if (NATIVE && wv.reload) wv.reload(); else wv.src = wv.src; });
  mk('Back', '<svg viewBox="0 0 10 10"><path d="M6 1L2 5l4 4"/></svg>', () => { if (NATIVE && wv.canGoBack && wv.canGoBack()) wv.goBack(); });
  rec.nav = u => go(u);
  rec.popup = u => { let h = ''; try { h = new URL(u).hostname; } catch (e) { return; } if (!/^https?:/.test(u)) return; const ah = host(app.u); if (root2(h) === root2(ah) || AUTHH.test(h)) go(u); else openApp('yadu', u); };
}
if (NATIVE) window.avl.on('popup', (id, url) => { for (const k in wins) if (wins[k].wcid === id && wins[k].popup) return wins[k].popup(url); openApp('yadu', url); });

/* ---- Linux apps ---- */
async function launchNative(app) {
  if (app.k === 'web') { const r = await call('chromeApp', app.u); if (r && r.ok) { toast('Opening ' + app.n + '…'); return null; }
    notify({ t: app.n + ' needs Chrome to sign in', d: 'Google does not allow sign-in inside other apps. Install Google Chrome once and ' + app.n + ' will open in it.', ms: 20000, btns: [['Get Chrome', () => getApp(byId['d-google-chrome'] || { p: 'google-chrome-stable', id: 'x', n: 'Chrome' })], ['Open anyway', () => openApp('ww:' + app.id)]] }); return null; }
  if (app.k === 'win') { const r = await call('winOpen', app.f); if (!r || !r.ok) notify({ t: app.n, d: (r && r.msg) || 'This app could not be opened.' }); else toast('Opening ' + app.n + '…'); return null; }
  if (!NATIVE) { toast('Linux apps only run inside AVL OS.'); return null; }
  if (!pkgOK.has(app.p)) { toast(app.n + ' is not installed.'); return null; }
  toast('Opening ' + app.n + '…'); const r = await call('appLaunch', app.p);
  if (!r || !r.ok) notify({ t: app.n, d: (r && r.msg) || 'This app could not be opened.' }); return null;
}
window.launchNative = launchNative;
async function refreshPkgs() {
  if (!NATIVE) { syncApps(); return; }
  const names = [...new Set([...STORE].filter(a => a.p).map(a => a.p))]; const r = await call('pkgInstalled', names);
  if (r && r.ok) { pkgOK = new Set(r.list); }
  const w = await call('winApps'); if (w && w.ok) {
    const keep = custom.filter(c => c.k !== 'win'); const hid = new Set(sget('avl.winhid', []));
    w.list.forEach(x => { const id = 'x-' + x.file.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(36); if (hid.has(id)) return; const o = { id, n: x.name, c: 'Windows', d: 'Windows app', k: 'win', f: x.file, col: '#60a5fa' }; byId[id] = o; keep.push(o); });
    custom = keep; saveApps();
  }
  syncApps();
}
function poll(a, what) {
  let seen = false, t0 = Date.now(); const k = KEY(a);
  const iv = setInterval(async () => {
    const r = await call('pkgState', a.p); if (!r) return; if (r.state === 'RUN') seen = true;
    if (r.state === 'RUN') { busy[a.id] = { text: r.text }; redraw(); }
    else if (seen || Date.now() - t0 > 8000) {
      if (r.state === 'DONE' || (!seen && Date.now() - t0 > 8000 && r.state === 'DONE')) {
        clearInterval(iv); delete busy[a.id]; await refreshPkgs();
        if (what === 'install') notify({ t: a.n + ' is ready', d: 'Installed. Open it from Start, the desktop or the AVL Store.', btns: [['Open', () => openApp(KEY(a))]] }); else notify({ t: a.n + ' was removed' });
      } else if (r.state === 'FAIL') { clearInterval(iv); delete busy[a.id]; redraw(); notify({ t: (what === 'install' ? 'Could not install ' : 'Could not remove ') + a.n, d: r.text, ms: 15000 }); }
      else if (!seen && Date.now() - t0 > 20000) { clearInterval(iv); delete busy[a.id]; redraw(); notify({ t: a.n, d: 'The installer did not start.' }); }
    }
  }, 1500);
}
async function getApp(a) {
  if (isIn(a) || busy[a.id]) return;
  if (a.p === 'google-chrome-stable') { if (!NATIVE) { toast('Chrome can only be installed inside AVL OS.'); return; } openApp('yadu', 'https://www.google.com/chrome/'); notify({ t: 'Get Chrome from the Chrome website', d: 'Click “Download Chrome”, then press Install on the download notification.', ms: 15000 }); return; }
  if (a.k === 'web') { webIn[a.id] = 1; saveApps(); syncApps(); redraw(); notify({ t: a.n + ' added', d: 'It opens in its own window, like a normal app.', btns: [['Open', () => openApp(KEY(a))]] }); return; }
  if (!NATIVE) { toast('Linux apps can only be installed inside AVL OS.'); return; }
  busy[a.id] = { text: 'Starting…' }; redraw();
  const r = a.k === 'deb' ? await call('pkgDeb', a.p) : await call('pkgInstall', a.p, a.sz || 0);
  if (!r || !r.ok) { delete busy[a.id]; redraw(); toast('Could not start the installer.'); return; }
  poll(a, 'install');
}
async function removeApp(a) {
  if (a.k === 'win') { await call('winRemove', a.f); custom = custom.filter(c => c.id !== a.id); saveApps(); syncApps(); redraw(); notify({ t: a.n + ' was removed' }); return; }
  if (a.k === 'web') { delete webIn[a.id]; custom = custom.filter(c => c.id !== a.id); saveApps(); syncApps(); redraw(); notify({ t: a.n + ' was removed' }); return; }
  if (!NATIVE) return; busy[a.id] = { text: 'Removing…' }; redraw(); const r = await call('pkgRemove', a.p); if (r && r.ok) poll(a, 'remove'); else { delete busy[a.id]; redraw(); }
}
window.installDebFile = async function (full, name) {
  if (!NATIVE) return; const r = await call('pkgDebFile', full); if (!r || !r.ok) { notify({ t: 'Could not install ' + name }); return; }
  notify({ t: 'Installing ' + name + '…', d: 'This can take a minute.', ms: 6000 }); let seen = false, t0 = Date.now();
  const iv = setInterval(async () => { const s = await call('pkgState', r.name); if (!s) return; if (s.state === 'RUN') seen = true;
    if ((seen || Date.now() - t0 > 8000) && s.state === 'DONE') { clearInterval(iv); await refreshPkgs(); notify({ t: name + ' installed', d: 'Look for it in Start → All apps.' }); }
    else if (s.state === 'FAIL') { clearInterval(iv); notify({ t: 'Could not install ' + name, d: s.text, ms: 15000 }); } }, 1500);
};
/* ---- Windows apps via Wine ---- */
window.runWindows = async function (full, name) {
  if (!NATIVE) { toast('Windows apps can only run inside AVL OS.'); return; }
  const s = await call('winSupport');
  const go = async () => { const r = await call('winRun', full); if (!r || !r.ok) { notify({ t: 'Could not run ' + name, d: (r && r.msg) || '', ms: 12000 }); return; }
    notify({ t: 'Starting ' + name + '…', d: 'Windows apps can take a few seconds to open. Installed ones show up in Start → All apps.', ms: 8000 });
    let n = 0; const iv = setInterval(async () => { await refreshPkgs(); if (++n > 20) clearInterval(iv); }, 15000); };
  if (s && s.wine) { go(); return; }
  const w = byId['p-wine'] || { id: 'p-wine', n: 'Windows App Support', k: 'pkg', p: 'wine64', sz: 420000 };
  notify({ t: 'Setting up Windows app support', d: 'AVL OS installs this once (internet needed). Then ' + name + ' will start automatically.', ms: 10000 });
  const r = await call('pkgInstall', w.p, w.sz || 0); if (!r || !r.ok) { notify({ t: 'Could not start setup' }); return; }
  let seen = false, t0 = Date.now();
  const iv = setInterval(async () => { const st = await call('pkgState', w.p); if (!st) return; if (st.state === 'RUN') seen = true;
    if (st.state === 'DONE' && (seen || Date.now() - t0 > 8000)) { clearInterval(iv); await refreshPkgs(); go(); }
    else if (st.state === 'FAIL') { clearInterval(iv); notify({ t: 'Could not set up Windows apps', d: st.text, ms: 15000 }); }
    else if (!seen && Date.now() - t0 > 20000) { clearInterval(iv); notify({ t: 'Windows app setup did not start' }); } }, 1500);
};
if (NATIVE) window.avl.on('download', (f, st, full) => {
  if (st !== 'completed') { notify({ t: 'Download failed', d: f }); return; }
  const btns = []; if (/\.deb$/i.test(f)) btns.push(['Install', () => installDebFile(full, f)]); if (/\.(exe|msi)$/i.test(f)) btns.push(['Run', () => runWindows(full, f)]); btns.push(['Open Files', () => openApp('files')]);
  notify({ t: 'Download complete', d: f + ' is in Downloads.', btns, ms: 12000 });
});

/* ---- install any website as an app (Yadu button) ---- */
window.installSite = function (t) {
  if (!t || !/^https?:/.test(t.url || '')) { toast('Open a website first.'); return; }
  const h = host(t.url); const known = STORE.find(a => a.k === 'web' && host(a.u) === h);
  if (known) { if (isIn(known)) { toast(known.n + ' is already installed.'); return; } getApp(known); return; }
  if (custom.some(c => c.id === 'c-' + h)) { toast('Already installed.'); return; }
  let n = (t.title || h).split(/\s[-|–—·]\s/)[0].trim() || h; if (n.length > 28) n = h;
  const cols = ['#22d3ee', '#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#22c55e'], a = { id: 'c-' + h, n, c: 'My apps', d: h, k: 'web', u: new URL(t.url).origin + '/', col: cols[h.length % cols.length] };
  custom.push(a); byId[a.id] = a; saveApps(); syncApps(); notify({ t: n + ' installed', d: 'It now opens in its own window from Start and the desktop.', btns: [['Open', () => openApp(KEY(a))]] });
};

/* ---- app context menu (Start, desktop, store) ---- */
const am = el('div'); am.id = 'actx'; document.body.append(am);
addEventListener('pointerdown', e => { if (!e.target.closest('#actx')) am.style.display = 'none'; }, true);
window.appMenu = function (e, k) {
  e.preventDefault(); e.stopPropagation(); am.innerHTML = ''; const a = APPS[k] && APPS[k].app;
  const it = (l, f) => { const b = el('button', '', l); b.onclick = () => { am.style.display = 'none'; f(); }; am.append(b); };
  it('Open', () => { $('#menu').style.display = 'none'; openApp(k); });
  it(pinned(k) && !CORE_PIN.includes(k) ? 'Unpin from taskbar' : 'Pin to taskbar', () => { if (CORE_PIN.includes(k)) toast('Already on the taskbar.'); else pinApp(k, !pins.includes(k)); });
  if (a) it('Uninstall', () => removeApp(a));
  am.style.display = 'block'; am.style.left = Math.min(e.clientX, innerWidth - 200) + 'px'; am.style.top = Math.max(4, Math.min(e.clientY, innerHeight - am.offsetHeight - 70)) + 'px';
};

/* ---- desktop icons ---- */
window.sync = function () {
  $('#desk').innerHTML = '';
  DESK.filter(id => NAMES[id]).forEach(id => { const b = el('button', 'ic', '<div class="tile">' + ico(id) + '</div>' + NAMES[id]); b.onclick = () => openApp(id); b.oncontextmenu = e => appMenu(e, id); $('#desk').append(b); });
  installed().forEach(a => { const k = KEY(a); const b = el('button', 'ic', '<div class="tile">' + appIcon(a, 'big') + '</div>' + esc(a.n)); b.onclick = () => openApp(k); b.oncontextmenu = e => appMenu(e, k); $('#desk').append(b); });
};
function syncApps() { syncReg(); window.sync(); redraw(); }
window.syncApps = syncApps;

/* ---- native windows (Linux apps) in the taskbar ---- */
const ntb = {};
async function pollWins() {
  const r = await call('winList'); if (!r || !r.ok) return; const seen = new Set();
  r.list.forEach(w => {
    seen.add(w.id); let b = ntb[w.id];
    if (!b) { b = el('button', 'tb run', '<span class="ai" style="--c:#22d3ee">' + esc((w.title || w.cls)[0] || '?').toUpperCase() + '</span>'); b.onclick = () => { if (b.classList.contains('act')) call('winAct', w.id, 'minimize'); else call('winAct', w.id, 'activate'); setTimeout(pollWins, 250); }; $('#tasks').append(b); ntb[w.id] = b; }
    b.title = w.title || w.cls; b.classList.toggle('act', w.id === r.active);
  });
  Object.keys(ntb).forEach(id => { if (!seen.has(id)) { ntb[id].remove(); delete ntb[id]; } });
}
if (NATIVE) setInterval(pollWins, 2000);

/* ---- AVL Store ---- */
let redraw = () => {};
APPS.store = { t: 'AVL Store', w: 780, h: 620, f(b, rec, arg) {
  let cat = 'All', q = typeof arg === 'string' ? arg : '', tab = 'discover', limit = 40;
  b.style.overflow = 'hidden'; const top = el('div', 'st-top'), s = el('input'); s.placeholder = 'Search ' + STORE.length + ' apps'; s.value = q; s.spellcheck = false;
  const tabs = el('div', 'st-tabs'), cb = el('div', 'cat'), ls = el('div', 'st-list'); top.append(s, tabs); b.append(top, cb, ls);
  const catsAll = () => ['All', ...[...new Set([...STORE, ...custom].map(x => x.c))].sort()];
  const draw = () => {
    tabs.innerHTML = ''; [['discover', 'Discover'], ['installed', 'Installed (' + installed().length + ')']].forEach(([k, l]) => { const x = el('button', tab === k ? 'on' : '', l); x.onclick = () => { tab = k; limit = 40; draw(); }; tabs.append(x); });
    cb.innerHTML = ''; catsAll().forEach(c => { const x = el('button', c === cat ? 'on' : '', c); x.onclick = () => { cat = c; limit = 40; draw(); }; cb.append(x); });
    ls.innerHTML = ''; const ql = q.trim().toLowerCase(); const pool = (tab === 'installed' ? installed() : [...STORE, ...custom]);
    const hits = pool.filter(a => (cat === 'All' || a.c === cat) && (!ql || (a.n + ' ' + a.d + ' ' + a.c).toLowerCase().includes(ql)));
    hits.sort((x, y) => { if (ql) { const sx = x.n.toLowerCase().startsWith(ql) ? 0 : 1, sy = y.n.toLowerCase().startsWith(ql) ? 0 : 1; if (sx !== sy) return sx - sy; } return x.n.localeCompare(y.n); });
    if (!hits.length) ls.append(el('div', 'mute', tab === 'installed' ? 'Nothing installed yet. Get an app from Discover.' : 'No apps found. Try another word.'));
    hits.slice(0, limit).forEach(a => {
      const r = el('div', 'app srow', appIcon(a, 'big') + '<div class="si"><b>' + esc(a.n) + '</b><div class="mute sm">' + esc(a.d) + '</div><div class="mute sm">' + KIND(a) + ' · ' + esc(a.c) + (a.sz ? ' · ' + GBMB(a.sz) : '') + '</div></div>');
      const act = el('div', 'sa'), inn = isIn(a), bz = busy[a.id];
      if (bz) { act.append(el('div', 'sm mute sbusy', esc(bz.text))); }
      else if (inn) { const o = el('button', 'pill', 'Open'); o.onclick = () => openApp(KEY(a)); const u = el('button', 'pill off', 'Uninstall'); u.onclick = () => removeApp(a); act.append(o, u); }
      else { const g = el('button', 'pill', 'Get'); g.onclick = () => getApp(a); act.append(g); }
      r.append(act); r.oncontextmenu = e => { if (inn) appMenu(e, KEY(a)); }; ls.append(r);
    });
    if (hits.length > limit) { const m = el('button', 'pill off smore', 'Show more (' + (hits.length - limit) + ')'); m.onclick = () => { limit += 60; draw(); }; ls.append(m); }
  };
  redraw = draw; s.oninput = () => { q = s.value; limit = 40; draw(); }; rec.nav = a => { if (typeof a === 'string') { q = a; s.value = a; limit = 40; draw(); } }; rec.close = () => { redraw = () => {}; };
  draw(); refreshPkgs();
} };
NAMES.store = 'AVL Store';

/* ---- styles ---- */
const st = document.createElement('style'); st.textContent = `
.ai{width:1.5em;height:1.5em;border-radius:7px;display:inline-grid;place-items:center;background:color-mix(in srgb,var(--c) 22%,#0f1a24);color:var(--c);font-weight:700;font-size:.85em;position:relative;overflow:hidden;vertical-align:middle;flex:none;line-height:1}
.ai img{position:absolute;inset:14%;width:72%;height:72%;object-fit:contain;background:#fff;border-radius:5px}
.ai.big{width:44px;height:44px;font-size:20px;border-radius:12px}
.tile .ai.big{width:48px;height:48px;font-size:21px;border-radius:12px;border:0}
.tb .ai{font-size:15px;width:22px;height:22px}.wt .ai{margin-right:6px}
#menu .tile .ai.big,#menu .sm-app .ai{width:30px;height:30px;font-size:14px;border-radius:8px}
.st-top{display:flex;gap:12px;align-items:center;padding:12px 16px 8px}.st-top input{flex:1;min-width:0}
.st-tabs{display:flex;gap:6px}.st-tabs button{padding:6px 12px;border-radius:8px;color:var(--mute)}.st-tabs button.on{background:var(--acd);color:var(--ac)}
.st-list{flex:1;overflow:auto;padding-bottom:12px}.srow .si{flex:1;min-width:0}.srow .si .sm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.srow .sa{display:flex;gap:8px;align-items:center;flex:none}.sbusy{max-width:150px;text-align:right}.smore{margin:8px auto;display:block}
#notes{position:fixed;right:16px;bottom:86px;width:340px;z-index:9000;display:flex;flex-direction:column;gap:8px;pointer-events:none}
.note{pointer-events:auto;position:relative;background:#101a24;border:1px solid var(--line);border-radius:12px;padding:12px 34px 12px 14px;box-shadow:0 10px 30px #0008;animation:nin .2s ease-out}
.note .nt{font-weight:600}.note .nd{color:var(--mute);font-size:12.5px;margin-top:2px}.note .nb{display:flex;gap:8px;margin-top:8px}.note .nx{position:absolute;top:8px;right:10px;color:var(--mute);font-size:12px}
@keyframes nin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
#actx{position:fixed;z-index:9500;display:none;min-width:190px;background:#101a24;border:1px solid var(--line);border-radius:10px;padding:5px;box-shadow:0 10px 30px #000a}
#actx button{display:block;width:100%;text-align:left;padding:8px 12px;border-radius:7px}#actx button:hover{background:var(--panel2)}
`; document.head.append(st);

/* ---- Files: open pictures, videos, documents, apps ---- */
const EXT = e => (e.match(/\.([^.\/]+)$/) || [, ''])[1].toLowerCase();
const KINDOF = n => { const e = EXT(n); if (/^(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/.test(e)) return 'img'; if (/^(mp4|webm|mkv|mov|avi|ogv|m4v)$/.test(e)) return 'video'; if (/^(mp3|wav|ogg|flac|m4a|opus|aac)$/.test(e)) return 'audio'; if (e === 'pdf') return 'pdf';
  if (/^(txt|md|json|csv|log|js|ts|py|c|h|cpp|java|css|xml|yml|yaml|ini|conf|cfg|sh|html?)$/.test(e)) return 'text'; if (e === 'deb') return 'deb'; if (/^(exe|msi)$/.test(e)) return 'win'; if (e === 'appimage') return 'appimage'; return 'other'; };
const furl = p => 'file://' + encodeURI(p).replace(/[?#]/g, c => encodeURIComponent(c));
const vk = {}; 
function viewerBody(file, kind) { return function (b) {
  b.style.cssText += ';background:#05080d;display:flex;flex-direction:column;overflow:hidden';
  const u = furl(file), tb = el('div', 'tool', '<span class="mute" style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">' + esc(file) + '</span>'), v = el('div'); v.style.cssText = 'flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:auto;position:relative'; b.append(tb, v);
  if (kind === 'img') { const i = document.createElement('img'); i.src = u; i.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain'; let z = 1; const fit = el('button', 'pill', 'Fit'), full = el('button', 'pill', '100%'); tb.append(fit, full);
    fit.onclick = () => { z = 1; i.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain'; }; full.onclick = () => { i.style.cssText = 'max-width:none;max-height:none'; v.style.alignItems = 'flex-start'; v.style.justifyContent = 'flex-start'; };
    i.onerror = () => { v.innerHTML = '<div class="mute">This picture could not be shown.</div>'; }; v.append(i); }
  else if (kind === 'video' || kind === 'audio') { const m = document.createElement(kind); m.src = u; m.controls = true; m.autoplay = true; m.style.cssText = 'max-width:100%;max-height:100%;width:' + (kind === 'video' ? '100%' : '80%'); m.onerror = () => { v.innerHTML = '<div class="mute">AVL OS cannot play this file format yet.</div>'; }; v.append(m); }
  else if (kind === 'pdf') { const w = document.createElement('webview'); w.setAttribute('plugins', ''); w.src = u; w.style.cssText = 'position:absolute;inset:0'; v.append(w); }
  else { const t = document.createElement('textarea'); t.readOnly = true; t.spellcheck = false; t.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;background:#070b11;color:#d7e3ee;border:0;padding:14px;font:12px/1.5 Monospace;resize:none;outline:0'; v.style.display = 'block'; v.append(t);
    call('readFile', file).then(r => { t.value = r && r.ok ? r.text : 'This file is too large or cannot be read.'; }); }
}; }
window.openFile = async function (file, name) {
  name = name || file.split('/').pop(); const kind = KINDOF(name);
  if (!NATIVE) { toast('Open files inside AVL OS.'); return; }
  if (kind === 'deb') return window.installDebFile(file, name);
  if (kind === 'win') return window.runWindows(file, name);
  if (/\.html?$/i.test(name)) { openApp('yadu', furl(file)); return; }
  if (['img', 'video', 'audio', 'pdf', 'text'].includes(kind)) {
    const k = 'v:' + file; if (!APPS[k]) { APPS[k] = { t: name, w: kind === 'text' ? 720 : 860, h: 560, app: { n: name, k: 'view', col: '#a78bfa' }, f: viewerBody(file, kind) }; NAMES[k] = name; }
    openApp(k); return;
  }
  const r = await call('fileOpen', file); if (!r || !r.ok) notify({ t: 'Could not open ' + name, d: (r && r.msg) || '', ms: 9000 }); else toast('Opening ' + name + '…');
};
P.fimg = '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/>';
P.fapp = '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9l6 3-6 3z"/>';
APPS.files = { t: 'Files', w: 760, h: 500, f(b) {
  let dir = null, sel = null, home = null; const root = el('div'); root.style.cssText = 'display:flex;flex:1;min-height:0;flex-direction:column'; b.append(root);
  const ICON = { img: 'fimg', video: 'fapp', audio: 'fapp', pdf: 'notes', text: 'notes', deb: 'fapp', win: 'fapp', appimage: 'fapp', other: 'notes' };
  async function go(d) { if (!NATIVE) { root.innerHTML = '<div class="row mute" style="margin:16px">Files only works inside AVL OS.</div>'; return; }
    const r = await call('list', d); if (!r || !r.ok) { toast((r && r.err) || 'Cannot open this folder'); return; } dir = r.dir; if (!home) home = dir; sel = null; draw(r.items); }
  function draw(items) {
    root.innerHTML = ''; const tool = el('div', 'tool'); const mk = (l, f) => { const x = el('button', 'pill', l); x.onclick = f; tool.append(x); return x; };
    mk('↑ Up', () => go(dir.replace(/\/[^/]*$/, '') || '/')); mk('Home', () => go(home)); ['Downloads', 'Pictures', 'Documents', 'Videos', 'Music'].forEach(n => mk(n, () => go((home || '') + '/' + n)));
    const path = el('span', 'mute', esc(dir || '')); path.style.cssText = 'margin-left:8px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1'; tool.append(path); root.append(tool);
    const g = el('div', 'fold'); const sorted = (items || []).slice().sort((x, y) => (y.dir ? 1 : 0) - (x.dir ? 1 : 0) || x.name.localeCompare(y.name)).filter(i => !i.name.startsWith('.'));
    sorted.forEach(it => { const full = dir.replace(/\/$/, '') + '/' + it.name, kd = it.dir ? 'dir' : KINDOF(it.name);
      const tile = kd === 'img' ? '<div class="tile" style="overflow:hidden;padding:0"><img loading="lazy" style="width:100%;height:100%;object-fit:cover" src="' + furl(full) + '" onerror="this.remove()"></div>' : '<div class="tile">' + ico(it.dir ? 'files' : ICON[kd]) + '</div>';
      const f = el('button', 'fi' + (sel === it.name ? ' sel' : ''), tile + esc(it.name)); f.title = it.name + (it.dir ? '' : ' — ' + it.size + ' bytes');
      f.onclick = () => { sel = it.name; g.querySelectorAll('.fi').forEach(x => x.classList.remove('sel')); f.classList.add('sel'); };
      f.ondblclick = () => { if (it.dir) go(full); else window.openFile(full, it.name); };
      f.onkeydown = e => { if (e.key === 'Enter') f.ondblclick(); }; g.append(f); });
    if (!sorted.length) g.innerHTML = '<span class="mute">This folder is empty.</span>'; root.append(g);
    const hint = el('div', 'mute sm', 'Double-click a file to open it — pictures, videos, PDFs, text, apps (.deb, .exe, .AppImage).'); hint.style.cssText = 'padding:6px 14px;border-top:1px solid var(--line)'; root.append(hint);
  }
  go(null);
} };

/* ---- go ---- */
syncApps(); refreshPkgs();
})();
