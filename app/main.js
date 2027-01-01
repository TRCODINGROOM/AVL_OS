// AVL OS desktop shell. Runs full screen as the only app of the AVL OS live system.
const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

if (process.argv.includes('--vm') || process.env.AVL_SOFT === '1') app.disableHardwareAcceleration();
app.userAgentFallback = app.userAgentFallback.replace(/ Electron\/\S+/, '').replace(/ avl-os-desktop\/\S+/, '');
let win = null;
const HOME = os.homedir();

function run(cmd, args, opt = {}) {
  return new Promise((res) => execFile(cmd, args, { timeout: opt.timeout || 8000, maxBuffer: 4e6, env: { ...process.env, LC_ALL: 'C', ...(opt.env || {}) }, cwd: opt.cwd }, (err, out, errout) =>
    res({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(out || ''), err: String(errout || (err && err.killed ? 'timed out' : '')) })));
}
const splitNm = (line) => { const out = []; let cur = ''; for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '\\' && line[i + 1]) { cur += line[++i]; } else if (c === ':') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
const PKGRE = /^[a-z0-9][a-z0-9+.-]{0,80}$/;
function spawnRoot(args) { const { spawn } = require('child_process'); const c = spawn('sudo', ['-n', '/usr/local/bin/avl-pkg', ...args], { detached: true, stdio: 'ignore' }); c.on('error', () => {}); c.unref(); }
const MAC = /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/i;

const api = {
  async info() {
    const nets = os.networkInterfaces(), ips = [];
    for (const k of Object.keys(nets)) for (const a of nets[k]) if (!a.internal && a.family === 'IPv4') ips.push(k + ' ' + a.address);
    const bat = await run('bash', ['-c', 'cat /sys/class/power_supply/BAT*/capacity 2>/dev/null | head -1']);
    const vt=await run('systemd-detect-virt'); const virt=vt.code===0?vt.out.trim():'';
    return { virt, host: os.hostname(), cpus: os.cpus().length, cpuModel: (os.cpus()[0] || {}).model || '', memTotal: Math.round(os.totalmem() / 1048576), memFree: Math.round(os.freemem() / 1048576), kernel: os.release(), uptime: Math.round(os.uptime()), ips, battery: bat.out.trim() ? parseInt(bat.out, 10) : null, home: HOME };
  },
  async netStatus() {
    const r = await run('nmcli', ['-t', '-f', 'DEVICE,TYPE,STATE,CONNECTION', 'dev']);
    const devs = r.out.split('\n').filter(Boolean).map(splitNm).map(([device, type, state, conn]) => ({ device, type, state, conn }));
    const w = await run('nmcli', ['radio', 'wifi']);
    return { ok: r.code === 0, devs, wifiRadio: w.out.trim() === 'enabled', hasWifi: devs.some((d) => d.type === 'wifi') };
  },
  async wifiList() {
    const r = await run('nmcli', ['-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'dev', 'wifi', 'list', '--rescan', 'auto'], { timeout: 15000 });
    const seen = new Set(), list = [];
    for (const l of r.out.split('\n').filter(Boolean)) { const [use, ssid, sig, sec] = splitNm(l); if (!ssid || seen.has(ssid)) continue; seen.add(ssid); list.push({ ssid, signal: +sig || 0, secure: !!sec && sec !== '--', active: use === '*' }); }
    list.sort((a, b) => (b.active - a.active) || (b.signal - a.signal));
    return { ok: r.code === 0, list, err: r.err };
  },
  async wifiPower(on) { await run('rfkill', ['unblock', 'wifi']); const r = await run('nmcli', ['radio', 'wifi', on ? 'on' : 'off']); return { ok: r.code === 0, err: r.err }; },
  async wifiConnect(ssid, pw) {
    const args = ['dev', 'wifi', 'connect', String(ssid)]; if (pw) args.push('password', String(pw));
    const r = await run('nmcli', args, { timeout: 40000 }); return { ok: r.code === 0, msg: (r.out + r.err).trim() };
  },
  async btStatus() {
    const r = await run('bluetoothctl', ['show']); const rf = await run('rfkill', ['list', 'bluetooth']);
    const has = r.code === 0 && /Controller/.test(r.out);
    return { has, powered: /Powered: yes/.test(r.out), blocked: /Soft blocked: yes/.test(rf.out), name: ((r.out.match(/Alias: (.*)/) || [])[1] || '') };
  },
  async btPower(on) { await run('rfkill', ['unblock', 'bluetooth']); const r = await run('bluetoothctl', ['power', on ? 'on' : 'off']); return { ok: r.code === 0, msg: (r.out + r.err).trim() }; },
  async btScan() { await run('bluetoothctl', ['--timeout', '6', 'scan', 'on'], { timeout: 12000 }); return api.btDevices(); },
  async btDevices() {
    const r = await run('bluetoothctl', ['devices']); const list = [];
    for (const l of r.out.split('\n')) { const m = l.match(/^Device ([0-9A-F:]{17}) (.*)$/i); if (m) { const i = await run('bluetoothctl', ['info', m[1]]); list.push({ mac: m[1], name: m[2], connected: /Connected: yes/.test(i.out), paired: /Paired: yes/.test(i.out) }); } }
    return { ok: true, list };
  },
  async btConnect(mac) {
    if (!MAC.test(mac)) return { ok: false, msg: 'bad address' };
    await run('bluetoothctl', ['--agent', 'NoInputNoOutput', 'pair', mac], { timeout: 25000 }); await run('bluetoothctl', ['trust', mac]);
    const r = await run('bluetoothctl', ['connect', mac], { timeout: 20000 }); return { ok: /successful/i.test(r.out), msg: (r.out + r.err).trim().split('\n').pop() };
  },
  async btDisconnect(mac) { if (!MAC.test(mac)) return { ok: false }; const r = await run('bluetoothctl', ['disconnect', mac], { timeout: 10000 }); return { ok: r.code === 0 }; },
  async volGet() { const r = await run('pactl', ['get-sink-volume', '@DEFAULT_SINK@']); const m = r.out.match(/(\d+)%/); const mu = await run('pactl', ['get-sink-mute', '@DEFAULT_SINK@']); return { ok: !!m, vol: m ? +m[1] : 0, muted: /yes/.test(mu.out) }; },
  async volSet(v) { v = Math.max(0, Math.min(150, v | 0)); const r = await run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', v + '%']); return { ok: r.code === 0 }; },
  async hostTime() {
    const g = await run('vmware-rpctool', ['info-get guestinfo.avl.tz'], { timeout: 4000 });
    const tz = (g.out || '').trim();
    const r = await run('vmware-toolbox-cmd', ['stat', 'hosttime'], { timeout: 5000 });
    return { ok: r.code === 0, text: (r.out || '').trim(), tz: g.code === 0 ? tz : '', now: Date.now() };
  },
  async bootInfo() {
    let cmd = ''; try { cmd = fs.readFileSync('/proc/cmdline', 'utf8'); } catch (_) {}
    let cfg = ''; try { cfg = fs.readFileSync('/boot/grub/grub.cfg', 'utf8'); } catch (_) {}
    return { live: /boot=casper/.test(cmd), installed: fs.existsSync('/etc/avl-installed'), hasWindows: /menuentry "Windows"/.test(cfg), efi: fs.existsSync('/sys/firmware/efi') };
  },
  async installInfo() {
    const b = await api.bootInfo();
    const r = await run('lsblk', ['-J', '-b', '-p', '-o', 'NAME,SIZE,TYPE,MODEL,RM,FSTYPE,PTTYPE,MOUNTPOINTS,LABEL,PARTTYPE'], { timeout: 8000 });
    let j = { blockdevices: [] }; try { j = JSON.parse(r.out); } catch (_) {}
    const ESPT = 'c12a7328-f81f-11d2-ba4b-00a0c93ec93b'; const disks = [];
    for (const d of j.blockdevices || []) {
      if (d.type !== 'disk' || /\/(loop|ram|sr|fd|zram)/.test(d.name)) continue;
      const ch = d.children || []; const mnts = [d.mountpoints || [], ...ch.map((c) => c.mountpoints || [])].flat().filter(Boolean);
      const medium = ch.some((c) => c.fstype === 'iso9660') || d.fstype === 'iso9660' || mnts.some((m) => /^\/(cdrom|run\/live)/.test(m));
      let free = 0; const pr = await run('parted', ['-s', '-m', d.name, 'unit', 'B', 'print', 'free'], { timeout: 8000 });
      for (const l of (pr.out || '').split('\n')) { const f = l.split(':'); if (f[4] === 'free;') free = Math.max(free, parseInt(f[3], 10) || 0); }
      disks.push({ path: d.name, name: d.name.replace('/dev/', ''), size: +d.size, model: (d.model || '').trim(), rm: !!d.rm && d.rm !== '0', pttype: d.pttype || '', medium, inUse: mnts.length > 0, free,
        hasEsp: ch.some((c) => (c.parttype || '').toLowerCase() === ESPT), hasNtfs: ch.some((c) => c.fstype === 'ntfs' || c.fstype === 'BitLocker'),
        parts: ch.map((c) => ({ name: c.name.replace('/dev/', ''), size: +c.size, fs: c.fstype || '', label: c.label || '' })) });
    }
    return { live: b.live, installed: b.installed, efi: b.efi, disks };
  },
  async installStart(disk, mode) {
    if (!/^\/dev\/(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+|mmcblk\d+)$/.test(String(disk)) || !['erase', 'free'].includes(mode)) return { ok: false, msg: 'bad request' };
    const { spawn } = require('child_process'); const c = spawn('sudo', ['-n', '/usr/local/bin/avl-install', disk, mode, '--yes'], { detached: true, stdio: 'ignore' }); c.unref(); return { ok: true };
  },
  async installLog() {
    let log = ''; try { log = fs.readFileSync('/var/log/avl-install.log', 'utf8'); } catch (_) {}
    let st = ''; try { st = fs.readFileSync('/run/avl-install.status', 'utf8').trim(); } catch (_) {}
    const stages = [...log.matchAll(/^STAGE (\d+)\|(.*)$/gm)]; const last = stages[stages.length - 1];
    return { stage: last ? +last[1] : 0, text: last ? last[2] : 'Starting…', done: st === 'DONE', fail: st.startsWith('FAIL') ? st.slice(5) : '', tail: log.split('\n').slice(-14).join('\n') };
  },
  /* ---- AVL Store: install / remove / launch apps ---- */
  async pkgInstalled(list) {
    const names = (Array.isArray(list) ? list : []).filter((n) => PKGRE.test(String(n)));
    if (!names.length) return { ok: true, list: [] };
    const r = await run('dpkg-query', ['-W', '-f=${Package} ${db:Status-Abbrev}\n', ...names], { timeout: 15000 });
    const got = []; for (const l of r.out.split('\n')) { const m = l.match(/^(\S+) ii/); if (m) got.push(m[1]); }
    return { ok: true, list: got };
  },
  async pkgInstall(pkg, sz) { if (!PKGRE.test(String(pkg))) return { ok: false }; spawnRoot(['install', String(pkg), String(sz | 0)]); return { ok: true }; },
  async pkgDeb(pkg) { if (!PKGRE.test(String(pkg))) return { ok: false }; spawnRoot(['deb', String(pkg)]); return { ok: true }; },
  async pkgDebFile(file) { const f = path.resolve(String(file)); if (!/\.deb$/.test(f) || !f.startsWith(path.join(HOME, 'Downloads') + path.sep)) return { ok: false }; spawnRoot(['debfile', f]); return { ok: true, name: 'file-' + path.basename(f).replace(/[^a-zA-Z0-9.\n]/g, '_') }; },
  async pkgRemove(pkg) { if (!PKGRE.test(String(pkg))) return { ok: false }; spawnRoot(['remove', String(pkg)]); return { ok: true }; },
  async pkgState(name) { try { const t = fs.readFileSync('/run/avl-pkg/' + String(name).replace(/[^a-zA-Z0-9.+_-]/g, '') + '.state', 'utf8').trim(); return { state: t.split(' ')[0], text: t.slice(t.indexOf(' ') + 1) }; } catch (_) { return { state: '', text: '' }; } },
  async appLaunch(pkg) {
    if (!PKGRE.test(String(pkg))) return { ok: false, msg: 'bad name' };
    const r = await run('dpkg', ['-L', pkg], { timeout: 8000 });
    const files = r.out.split('\n').filter((f) => /^\/usr\/share\/applications\/[^/]+\.desktop$/.test(f));
    let best = null;
    for (const f of files) {
      let t = ''; try { t = fs.readFileSync(f, 'utf8'); } catch (_) { continue; }
      const sec = t.split(/\n\[/)[0]; const g = (k) => ((sec.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1] || '').trim();
      if (/^true$/i.test(g('NoDisplay')) || !g('Exec')) continue;
      best = { file: f, name: g('Name'), exec: g('Exec'), term: /^true$/i.test(g('Terminal')) }; break;
    }
    if (!best) return { ok: false, msg: 'This app has no window to open.' };
    let ex = best.exec.replace(/%%/g, '\u0001').replace(/%[a-zA-Z]/g, '').replace(/\u0001/g, '%').trim();
    if (['code', 'discord', 'slack-desktop', 'google-chrome-stable'].includes(pkg)) ex = ex.replace(/^(\S+)/, '$1 --no-sandbox');
    if (['google-chrome-stable', 'code', 'discord'].includes(pkg)) ex = ex.replace(/^(\S+)/, '$1 --password-store=basic');
    if (best.term) { if (!fs.existsSync('/usr/bin/xterm')) return { ok: false, msg: 'This is a terminal app and no terminal window is installed.' }; ex = 'xterm -fa Monospace -fs 11 -bg "#070b11" -fg "#d7e3ee" -e ' + ex; }
    const { spawn } = require('child_process'); const env = { ...process.env, AVL_SOFT: '' }; delete env.ELECTRON_DISABLE_SECURITY_WARNINGS;
    const c = spawn('bash', ['-c', 'exec ' + ex], { detached: true, stdio: 'ignore', env, cwd: HOME }); c.on('error', () => {}); c.unref();
    return { ok: true, name: best.name };
  },
  /* ---- Windows apps (Wine) ---- */
  async winSupport() { return { ok: true, wine: fs.existsSync('/usr/bin/wine') || fs.existsSync('/usr/bin/wine64') || fs.existsSync('/usr/lib/wine/wine64') }; },
  async winRun(file) {
    const f = path.resolve(String(file)); const dl = path.join(HOME, 'Downloads') + path.sep;
    if (!/\.(exe|msi)$/i.test(f) || !f.startsWith(dl) || !fs.existsSync(f)) return { ok: false, msg: 'Only .exe or .msi files from Downloads can be run.' };
    const bin = ['/usr/bin/wine', '/usr/bin/wine64'].find((p) => fs.existsSync(p)); if (!bin) return { ok: false, msg: 'Windows app support is not installed yet.' };
    const { spawn } = require('child_process'); const env = { ...process.env, WINEDEBUG: '-all', WINEDLLOVERRIDES: 'mscoree,mshtml=d' }; delete env.ELECTRON_DISABLE_SECURITY_WARNINGS;
    const args = /\.msi$/i.test(f) ? ['msiexec', '/i', f] : ['start', '/unix', f];
    const c = spawn(bin, args, { detached: true, stdio: 'ignore', env, cwd: path.dirname(f) }); c.on('error', () => {}); c.unref(); return { ok: true };
  },
  async winApps() {
    const base = path.join(HOME, '.local/share/applications/wine'); const out = [];
    const walk = (d, depth) => { let ls = []; try { ls = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
      for (const e of ls) { const p = path.join(d, e.name); if (e.isDirectory() && depth < 4) walk(p, depth + 1); else if (e.isFile() && e.name.endsWith('.desktop')) {
        let t = ''; try { t = fs.readFileSync(p, 'utf8'); } catch (_) { continue; } const sec = t.split(/\n\[/)[0]; const g = (k) => ((sec.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1] || '').trim();
        if (/^true$/i.test(g('NoDisplay')) || !g('Exec') || !g('Name')) continue; if (/^(uninstall|readme|help|manual)\b/i.test(g('Name'))) continue; out.push({ name: g('Name'), file: p }); } } };
    walk(base, 0); return { ok: true, list: out.slice(0, 200) };
  },
  async winOpen(file) {
    const f = path.resolve(String(file)); const base = path.join(HOME, '.local/share/applications/wine') + path.sep; if (!f.startsWith(base) || !f.endsWith('.desktop')) return { ok: false, msg: 'bad file' };
    let t = ''; try { t = fs.readFileSync(f, 'utf8'); } catch (_) { return { ok: false, msg: 'This app is gone.' }; }
    const sec = t.split(/\n\[/)[0]; let ex = ((sec.match(/^Exec=(.*)$/m) || [])[1] || '').replace(/%%/g, '\u0001').replace(/%[a-zA-Z]/g, '').replace(/\u0001/g, '%').replace(/\\\\/g, '\\').trim();
    if (!ex) return { ok: false, msg: 'This app cannot be opened.' };
    const { spawn } = require('child_process'); const env = { ...process.env, WINEDEBUG: '-all' }; delete env.ELECTRON_DISABLE_SECURITY_WARNINGS;
    const c = spawn('bash', ['-c', 'exec ' + ex], { detached: true, stdio: 'ignore', env, cwd: HOME }); c.on('error', () => {}); c.unref(); return { ok: true };
  },
  async winRemove(file) { const f = path.resolve(String(file)); const base = path.join(HOME, '.local/share/applications/wine') + path.sep; if (!f.startsWith(base) || !f.endsWith('.desktop')) return { ok: false }; try { fs.unlinkSync(f); } catch (_) {} return { ok: true }; },
  /* ---- open files / Chrome app windows ---- */
  async fileOpen(file) {
    const f = path.resolve(String(file)); if (!f.startsWith(HOME + path.sep) || !fs.existsSync(f)) return { ok: false, msg: 'This file is not available.' };
    const { spawn } = require('child_process'); const env = { ...process.env }; delete env.ELECTRON_DISABLE_SECURITY_WARNINGS;
    let cmd, args;
    if (/\.appimage$/i.test(f)) { try { fs.chmodSync(f, 0o755); } catch (_) {} env.APPIMAGE_EXTRACT_AND_RUN = '1'; env.APPIMAGE_SILENT_INSTALL = '1'; cmd = f; args = ['--no-sandbox']; }
    else if (/\.sh$/i.test(f)) { cmd = 'xterm'; args = ['-fa', 'Monospace', '-fs', '11', '-e', 'bash', f]; }
    else { cmd = 'xdg-open'; args = [f]; }
    const c = spawn(cmd, args, { detached: true, stdio: 'ignore', env, cwd: path.dirname(f) }); let failed = false; c.on('error', () => { failed = true; }); c.unref();
    await new Promise((r) => setTimeout(r, 400)); return failed ? { ok: false, msg: 'No app on AVL OS can open this kind of file yet.' } : { ok: true };
  },
  async chromeApp(url) {
    let u; try { u = new URL(String(url)); } catch (_) { return { ok: false }; } if (u.protocol !== 'https:') return { ok: false };
    const bin = ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p)); if (!bin) return { ok: false, msg: 'nochrome' };
    const { spawn } = require('child_process'); const env = { ...process.env }; delete env.ELECTRON_DISABLE_SECURITY_WARNINGS;
    const c = spawn(bin, ['--app=' + u.href, '--no-sandbox', '--password-store=basic', '--no-first-run', '--no-default-browser-check'], { detached: true, stdio: 'ignore', env, cwd: HOME }); c.on('error', () => {}); c.unref(); return { ok: true };
  },
  async winList() {
    const r = await run('wmctrl', ['-lpx'], { timeout: 4000 }); const list = [];
    for (const l of r.out.split('\n')) {
      const m = l.match(/^(0x[0-9a-f]+)\s+(-?\d+)\s+(\d+)\s+(\S+)\s+\S+\s+(.*)$/i); if (!m) continue;
      if (m[2] === '-1' || m[3] === String(process.pid) || /^electron\./i.test(m[4]) || /^AVL OS Shell/.test(m[5])) continue;
      list.push({ id: m[1], pid: +m[3], cls: m[4], title: m[5] });
    }
    const a = await run('xdotool', ['getactivewindow'], { timeout: 2000 }); const act = a.code === 0 ? '0x' + parseInt(a.out.trim(), 10).toString(16) : '';
    return { ok: r.code === 0, list, active: act };
  },
  async winAct(id, act) {
    if (!/^0x[0-9a-f]+$/i.test(String(id))) return { ok: false };
    if (act === 'activate') await run('wmctrl', ['-ia', id]); else if (act === 'minimize') await run('xdotool', ['windowminimize', String(parseInt(id, 16))]); else if (act === 'close') await run('wmctrl', ['-ic', id]);
    return { ok: true };
  },
  async power(what) { if (what === 'off') run('sudo', ['-n', 'systemctl', 'poweroff']); else if (what === 'reboot') run('sudo', ['-n', 'systemctl', 'reboot']); else if (what === 'windows') { run('sudo', ['-n', '/usr/sbin/grub-reboot', 'Windows']).then(() => run('sudo', ['-n', 'systemctl', 'reboot'])); } return { ok: true }; },
  async list(dir) {
    try { const d = path.resolve(dir || HOME); const items = fs.readdirSync(d, { withFileTypes: true }).filter((e) => !e.name.startsWith('.')).map((e) => { let size = 0; try { if (!e.isDirectory()) size = fs.statSync(path.join(d, e.name)).size; } catch (_) {} return { name: e.name, dir: e.isDirectory(), size }; }).sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name)); return { ok: true, dir: d, items }; }
    catch (e) { return { ok: false, err: String(e.message) }; }
  },
  async readText(file) { try { const f = path.resolve(file); const st = fs.statSync(f); const fd = fs.openSync(f, 'r'); const buf = Buffer.alloc(Math.min(4096, st.size)); fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd); return { ok: true, size: st.size, text: buf.toString('utf8') }; } catch (e) { return { ok: false, err: String(e.message) }; } },
  async readFile(file) { try { const f = path.resolve(file); const st = fs.statSync(f); if (st.size > 8e6) return { ok: false, err: 'too large' }; return { ok: true, text: fs.readFileSync(f, 'utf8') }; } catch (e) { return { ok: false, err: String(e.message) }; } },
  async writeDataUrl(file, url) { try { const m = /^data:[^;]+;base64,(.*)$/.exec(String(url)); if (!m) return { ok: false }; const f = path.resolve(HOME, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(m[1], 'base64')); return { ok: true }; } catch (e) { return { ok: false, err: String(e.message) }; } },
  async writeText(file, text) { try { const f = path.resolve(HOME, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, String(text)); return { ok: true }; } catch (e) { return { ok: false, err: String(e.message) }; } },
  async exec(cmd, cwd) {
    const r = await run('bash', ['-c', 'cd "$AVL_CWD" 2>/dev/null; eval "$AVL_CMD" 2>&1; echo; echo "__AVLCWD__:$PWD"'], { timeout: 15000, env: { AVL_CWD: cwd || HOME, AVL_CMD: String(cmd) }, cwd: HOME });
    const m = r.out.match(/__AVLCWD__:(.*)\n?$/); let out = r.out.replace(/\n?__AVLCWD__:.*\n?$/, '').replace(/\n+$/, ''); if (r.err === 'timed out') out += '\n[timed out after 15 s]';
    return { out, cwd: m ? m[1] : cwd || HOME };
  },
};
for (const k of Object.keys(api)) ipcMain.handle('avl:' + k, (_e, ...a) => api[k](...a));

const prepped = new WeakSet();
function prep(ses) {
  if (prepped.has(ses)) return; prepped.add(ses);
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(true));
  // Google refuses sign-in from embedded browsers; present a plain Firefox identity on its sign-in pages only.
  const FF = 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0';
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://accounts.google.com/*', 'https://*.gstatic.com/*', 'https://accounts.youtube.com/*'] }, (d, cb) => {
    const h = d.requestHeaders; for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k]; h['User-Agent'] = FF; cb({ requestHeaders: h });
  });
  ses.on('will-download', (_e, item) => {
    const dl = path.join(HOME, 'Downloads'); try { fs.mkdirSync(dl, { recursive: true }); } catch (_) {}
    let name = path.basename(item.getFilename() || 'download'); let full = path.join(dl, name); let k = 1;
    while (fs.existsSync(full)) { const e = path.extname(name); full = path.join(dl, path.basename(name, e) + ' (' + k++ + ')' + e); }
    item.setSavePath(full);
    item.once('done', (_ev, st) => { if (win) win.webContents.send('avl:download', path.basename(full), st, full); });
  });
}
app.on('web-contents-created', (_e, c) => {
  if (c.getType() === 'webview') prep(c.session);
  c.setWindowOpenHandler(({ url }) => { if (c.getType() === 'webview' && win) win.webContents.send('avl:popup', c.id, url); else if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
});
app.whenReady().then(() => {
  prep(session.fromPartition('persist:yadu'));
  win = new BrowserWindow({ title: 'AVL OS Shell', fullscreen: true, autoHideMenuBar: true, backgroundColor: '#070b11', webPreferences: { webviewTag: true, contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js') } });
  win.on('page-title-updated', (e) => e.preventDefault());
  win.loadFile('index.html', { query: { desktop: '1' } });
});
app.on('window-all-closed', () => app.quit());
