'use strict';
// DictSquared main process: tray app + one transparent, always-on-top overlay window that hosts
// the dashboard, the screen reader and the mini dashboard.
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, clipboard, shell, dialog, protocol, net, nativeImage, nativeTheme, globalShortcut } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { Settings } = require('./settings');
const { Helper } = require('./helper');
const { Input } = require('./input');
const { Dictionary } = require('./dict/dictionary');
const { Handwriting } = require('./handwriting');
const { buildReaderData, joinText } = require('./reader');
const { Translator } = require('./translate');
const { AI } = require('./ai');
const { Kotoba } = require('./kotoba');
const { History } = require('./history');

// ------------------------------------------------------------------------------------------------
// Paths
// ------------------------------------------------------------------------------------------------
const ROOT = app.getAppPath();
const PACKED = app.isPackaged;
const RES = PACKED ? process.resourcesPath : ROOT;
// big files (models, dictionary in dev) live next to the app in dev, in userData when installed
const STORAGE = PACKED ? app.getPath('userData') : path.join(ROOT, '_data');
const USER = app.getPath('userData');
const CAPTURE_DIR = path.join(os.tmpdir(), 'dictsquared');
const BG_DIR = path.join(USER, 'backgrounds');
const HELPER_EXE = PACKED ? path.join(RES, 'native', 'DsqHelper.exe') : path.join(ROOT, 'native', 'out', 'DsqHelper.exe');

protocol.registerSchemesAsPrivileged([{ scheme: 'dsq', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const settings = new Settings(path.join(USER, 'settings.json'));
const helper = new Helper(HELPER_EXE);
const input = new Input(settings, helper);
const history = new History(path.join(USER, 'history.json'), settings);
let dict = null;
let dictError = '';
const ai = new AI(settings, () => dict);
const translator = new Translator(path.join(STORAGE, 'models'), settings, ai);
const kotoba = new Kotoba(settings);

let win = null;      // the transparent full-screen overlay
let appWin = null;   // the normal application window (dashboard as a regular app)
let tray = null;
const padsConnected = {}; // controllers seen by the helper (windows that load later ask for this)
let quitting = false;

// overlay state
const ov = {
  open: false,
  mode: 'hidden',        // 'dashboard' | 'reader' | 'screenText'
  display: null,
  prevHwnd: 0,
  focused: false,        // the overlay took keyboard focus from the game
  reader: null,          // last OCR result (lines, tokens …)
  capture: '',           // dsq:// url of the frozen frame
  busy: false,
  hideTimer: null,
};

function dictDir() {
  const d = settings.get('dictDir');
  if (d) return d;
  return PACKED ? path.join(RES, 'data') : path.join(ROOT, '_data', 'out');
}

function openDict() {
  try { dict?.close(); } catch {}
  dict = null;
  const dir = dictDir();
  const f = path.join(dir, 'dict.db');
  if (!fs.existsSync(f)) { dictError = `Dictionary not found in ${dir}. Run "npm run build:data" or set the folder in Settings → Dictionary.`; return; }
  try {
    dict = new Dictionary(f, settings.get('includeNames') ? path.join(dir, 'names.db') : null);
    dictError = '';
  } catch (e) { dictError = 'Could not open the dictionary: ' + e.message; }
}

// ------------------------------------------------------------------------------------------------
// Overlay window
// ------------------------------------------------------------------------------------------------
function createWindow() {
  win = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    title: 'DictSquared',
    icon: path.join(ROOT, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setContentProtection(!!settings.get('hideFromCapture'));
  win.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'));
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); closeOverlay(); } });
  win.webContents.on('before-input-event', (e, inp) => {
    if (inp.type === 'keyDown' && inp.key === 'F12' && !PACKED) win.webContents.openDevTools({ mode: 'detach' });
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}

function pickDisplay(fg) {
  const mode = settings.get('overlayDisplay');
  if (mode === 'primary') return screen.getPrimaryDisplay();
  if (mode === 'foreground' && fg && fg.w > 0) {
    const r = screen.screenToDipRect(null, { x: fg.x, y: fg.y, width: fg.w, height: fg.h });
    return screen.getDisplayMatching(r);
  }
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

function sendToRenderer(ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }
/** Sends to both the overlay and the app window. */
function sendAll(ch, data) {
  for (const w of [win, appWin]) if (w && !w.isDestroyed()) w.webContents.send(ch, data);
}
const isApp = (wc) => !!(appWin && !appWin.isDestroyed() && wc === appWin.webContents);

// ------------------------------------------------------------------------------------------------
// App window: the dashboard as an ordinary, resizable window with a taskbar entry
// ------------------------------------------------------------------------------------------------
const THEME_BG = { midnight: '#12141c', sakura: '#fff5f7', matcha: '#141913', neon: '#0a0a12', washi: '#f3ede1', sunset: '#1c1220', amoled: '#000000' };
const LIGHT_THEMES = new Set(['sakura', 'washi']);
function syncNativeTheme() {
  nativeTheme.themeSource = LIGHT_THEMES.has(settings.get('theme')) ? 'light' : 'dark';
}

function createAppWindow() {
  const saved = settings.get('appBounds');
  const area = screen.getPrimaryDisplay().workArea;
  const b = saved && saved.width ? saved : { width: Math.round(area.width * 0.7), height: Math.round(area.height * 0.78) };
  syncNativeTheme();
  appWin = new BrowserWindow({
    ...b,
    minWidth: 760, minHeight: 520,
    show: false,
    title: 'DictSquared',
    backgroundColor: THEME_BG[settings.get('theme')] || '#11131a',
    autoHideMenuBar: true,
    icon: path.join(ROOT, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false, spellcheck: false,
    },
  });
  if (!saved || !saved.width) appWin.center();
  if (saved && saved.maximized) appWin.maximize();
  appWin.setMenu(null);
  appWin.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'), { query: { app: '1' } });
  let t = null;
  const remember = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (OFFSCREEN || !appWin || appWin.isDestroyed() || appWin.isMinimized()) return;
      settings.patch({ appBounds: { ...(appWin.isMaximized() ? settings.get('appBounds') || {} : appWin.getBounds()), maximized: appWin.isMaximized() } });
    }, 600);
  };
  appWin.on('resize', remember);
  appWin.on('move', remember);
  // closing the window keeps DictSquared running in the tray
  appWin.on('close', (e) => { if (!quitting) { e.preventDefault(); appWin.hide(); } });
  appWin.on('focus', () => input.setAppFocused(true));
  appWin.on('blur', () => input.setAppFocused(false));
  appWin.on('hide', () => input.setAppFocused(false));
  appWin.webContents.on('before-input-event', (e, inp) => {
    if (inp.type === 'keyDown' && inp.key === 'F12' && !PACKED) appWin.webContents.openDevTools({ mode: 'detach' });
  });
  appWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  return new Promise((r) => appWin.webContents.once('did-finish-load', r));
}

async function showApp(tool) {
  if (ov.open) { ov.prevHwnd = 0; closeOverlay(); } // don't hand focus back to the game
  if (!appWin || appWin.isDestroyed()) await createAppWindow();
  if (tool) appWin.webContents.send('app:show', { tool });
  if (OFFSCREEN) { appWin.setPosition(-30000, 0); appWin.showInactive(); return; }
  if (appWin.isMinimized()) appWin.restore();
  appWin.show();
  appWin.focus();
}

/** Hides the app window first so screen capture/OCR sees the game, not DictSquared. */
async function overlayFromApp(mode, payload) {
  if (appWin && !appWin.isDestroyed() && appWin.isVisible()) { appWin.hide(); await delay(220); }
  return openOverlay(mode, { ...payload, rescan: payload?.rescan !== false || mode !== 'dashboard' });
}

function nativeHandle() {
  const b = win.getNativeWindowHandle();
  return b.length >= 8 ? Number(b.readBigUInt64LE(0)) : b.readUInt32LE(0);
}

async function foreground() {
  try { return await helper.call('fg', {}, 1500); } catch { return null; }
}

/** Captures (and optionally OCRs) the display. Returns { reader, capture }. */
async function grab(display, withOcr) {
  const phys = screen.dipToScreenRect(null, display.bounds);
  fs.mkdirSync(CAPTURE_DIR, { recursive: true });
  const name = `frame-${Date.now()}.jpg`;
  const savePath = path.join(CAPTURE_DIR, name);
  // remove older frames
  for (const f of fs.readdirSync(CAPTURE_DIR)) if (f !== name && f.startsWith('frame-')) fs.rm(path.join(CAPTURE_DIR, f), () => {});
  const scale = phys.width / display.bounds.width;
  const args = { x: phys.x, y: phys.y, w: phys.width, h: phys.height, savePath };
  if (!withOcr) {
    await helper.call('capture', args, 8000);
    return { capture: 'dsq://capture/' + name, reader: null };
  }
  const res = await helper.call('ocr', { ...args, lang: settings.get('ocrLanguage'), scale: settings.get('ocrScale') }, 30000);
  const reader = buildReaderData(res, dict, scale);
  reader.ms = res.ms;
  return { capture: 'dsq://capture/' + name, reader };
}

// ------------------------------------------------------------------ live screen reader
// While the reader is in front, the screen is read again and again so the game can keep moving.
// The overlay is excluded from capture meanwhile, so OCR sees the game through it.
const live = { on: false, timer: null, running: false, sig: null, key: '' };

function setLive(on) {
  on = !!on;
  if (live.on === on) return;
  live.on = on;
  if (win && !win.isDestroyed()) win.setContentProtection(on || !!settings.get('hideFromCapture'));
  clearTimeout(live.timer);
  live.timer = null;
  if (on) scheduleLive(250);
}

function scheduleLive(ms) {
  clearTimeout(live.timer);
  live.timer = setTimeout(liveTick, ms ?? (settings.get('readerRefreshMs') || 1000));
}

/** Something that identifies what was read, so unchanged results aren't sent again. */
const readerKey = (r) => (r.lines || []).map((l) => `${l.text}@${Math.round(l.x / 4)},${Math.round(l.y / 4)}`).join('|');
/** Edit distance, stopping early once it is over `max`. Lines are short, so this is cheap. */
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** The same line read twice: equal, or a character or two read differently (not text being added). */
function sameLine(a, b) {
  if (a.text === b.text) return true;
  const x = a.text.replace(/\s/g, ''), y = b.text.replace(/\s/g, '');
  if (y.length > x.length && y.startsWith(x.slice(0, Math.max(1, x.length - 1)))) return false; // typed out
  if (x.length < 4) return false; // short words: any difference is real
  return editDistance(x, y, Math.max(1, Math.floor(x.length * 0.1))) <= Math.max(1, Math.floor(x.length * 0.1));
}

/**
 * OCR of a moving scene wobbles: a character read differently, a box a few pixels off. Each line of
 * a new reading that is the same line as before, in about the same place (allowing that wobble),
 * keeps its previous version, so its highlights stay put. Lines that really changed come through
 * at once, whatever else on screen is moving.
 */
function mergeReading(prev, next) {
  const old = prev?.lines || [];
  if (!old.length) return next;
  const used = new Set();
  let changed = false;
  const lines = next.lines.map((l) => {
    const tol = Math.max(6, l.h * 0.6);
    const i = old.findIndex((o, k) => !used.has(k) && Math.abs(o.x - l.x) <= tol && Math.abs(o.y - l.y) <= tol && sameLine(o, l));
    if (i < 0) { changed = true; return l; }
    used.add(i);
    return old[i];
  });
  if (!changed && lines.length === old.length) return prev;
  return { lines, text: joinText(lines) };
}

async function liveTick() {
  live.timer = null;
  if (!live.on || !ov.open || ov.mode !== 'reader') return;
  if (ov.busy || live.running) return scheduleLive();
  live.running = true;
  try {
    const display = ov.display;
    const phys = screen.dipToScreenRect(null, display.bounds);
    const res = await helper.call('ocr', {
      x: phys.x, y: phys.y, w: phys.width, h: phys.height,
      lang: settings.get('ocrLanguage'), scale: settings.get('ocrScale'), sig: true, prevSig: live.sig,
    }, 30000);
    live.sig = res.sig || null;
    if (!res.same && live.on && ov.open && ov.mode === 'reader') {
      const fresh = buildReaderData(res, dict, phys.width / display.bounds.width);
      const reader = mergeReading(ov.reader, fresh);
      const key = readerKey(reader);
      if (key !== live.key) {
        live.key = key;
        ov.reader = reader;
        sendToRenderer('reader:update', reader);
      }
    }
  } catch (e) { log('live read failed', e.message); }
  finally { live.running = false; }
  if (live.on) scheduleLive();
}

async function openOverlay(mode, payload = {}) {
  log('openOverlay', mode, JSON.stringify(payload), 'busy=' + ov.busy);
  if (ov.busy) return;
  ov.busy = true;
  clearTimeout(ov.hideTimer);
  try {
    const wasOpen = ov.open;
    if (!wasOpen) {
      const fg = await foreground();
      ov.prevHwnd = fg && fg.hwnd ? fg.hwnd : 0;
      ov.display = pickDisplay(fg);
    }
    const needOcr = mode === 'reader' || mode === 'screenText';
    const backdrop = settings.get('backdrop');
    const wantFrame = needOcr || backdrop === 'blur';
    let grabbed = { capture: ov.capture, reader: ov.reader };
    let error = '';
    if (wantFrame && (!wasOpen || needOcr && payload.rescan) || needOcr && !ov.reader) {
      const hideSelf = wasOpen && !live.on; // a live reader is already left out of the capture
      if (hideSelf) { win.setOpacity(0); await delay(70); }
      try {
        sendToRenderer('overlay:busy', { mode });
        grabbed = await grab(ov.display, needOcr);
      } catch (e) {
        error = e.message;
        grabbed = { capture: '', reader: needOcr ? { lines: [], text: '' } : null };
      } finally { if (hideSelf) win.setOpacity(1); }
      if (grabbed.reader) { ov.reader = grabbed.reader; live.key = readerKey(ov.reader); live.sig = null; }
      ov.capture = grabbed.capture;
    }
    ov.mode = mode;
    if (mode !== 'reader') setLive(false);
    ov.open = true;
    input.setOverlayOpen(true);
    if (!wasOpen) {
      const b = ov.display.bounds;
      win.setBounds(OFFSCREEN ? { ...b, x: -30000, y: 0 } : b);
      win.setContentProtection(!!settings.get('hideFromCapture'));
    }
    sendToRenderer('overlay:open', {
      mode, wasOpen, payload, error,
      capture: ov.capture,
      reader: needOcr ? ov.reader : null,
      display: { width: ov.display.bounds.width, height: ov.display.bounds.height, scale: ov.display.scaleFactor },
    });
    log('showing on display', JSON.stringify(ov.display.bounds), 'error=' + error);
    if (!wasOpen && (OFFSCREEN || settings.get('keepGameFocus'))) {
      // leave the game focused (many games pause when they lose focus): the overlay still takes
      // the mouse, and its keys are borrowed system-wide until it closes or you click a text box
      win.setFocusable(false);
      ov.focused = false;
      win.showInactive();
      if (!OFFSCREEN) win.moveTop();
      setNavKeys(true);
      setMouseHook(true);
      watchCursor(true);
    } else if (!wasOpen) {
      win.setFocusable(true);
      ov.focused = true;
      win.show();
      win.focus();
      win.moveTop();
      // windows only lets the foreground app steal focus: ask the helper to force it
      helper.call('focus', { hwnd: nativeHandle() }, 1500).catch(() => {});
    }
  } catch (e) { log('openOverlay failed', e.stack); } finally { ov.busy = false; }
}

// ------------------------------------------------------------------ keys while the game keeps focus
// Plain keys the overlay uses, borrowed with global shortcuts only while it is open and unfocused.
const NAV_KEYS = ['Up', 'Down', 'Left', 'Right', 'Enter', 'Escape', 'Space', 'Backspace', 'Home', 'End',
  'K', 'C', 'T', 'D', 'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Ctrl+PageUp', 'Ctrl+PageDown'];
let navKeysOn = false;
let navKeysHeld = [];

function setNavKeys(on) {
  if (on === navKeysOn) return;
  navKeysOn = on;
  if (!on) {
    for (const acc of navKeysHeld) try { globalShortcut.unregister(acc); } catch {}
    navKeysHeld = [];
    return;
  }
  for (const acc of NAV_KEYS) {
    if (globalShortcut.isRegistered(acc)) continue; // one of the user's own shortcuts
    try {
      const ok = globalShortcut.register(acc, () => {
        const parts = acc.split('+');
        sendToRenderer('input:key', { key: parts[parts.length - 1], ctrl: parts.includes('Ctrl'), shift: parts.includes('Shift') });
      });
      if (ok) navKeysHeld.push(acc); else log('could not borrow key', acc);
    } catch (e) { log('could not borrow key', acc, e.message); }
  }
}

/** Re-borrow the keys after the user's shortcuts were re-registered (that clears every shortcut). */
function refreshNavKeys() {
  if (!navKeysOn) return;
  navKeysOn = false;
  navKeysHeld = [];
  setNavKeys(true);
}

// Games that lock the mouse (clipped to the window, or hidden and re-centred) keep it locked while
// they have focus, so the overlay couldn't be used with the mouse: take focus then, and unclip.
let cursorTimer = null;
function watchCursor(on) {
  clearInterval(cursorTimer);
  cursorTimer = null;
  if (!on || OFFSCREEN) return;
  const check = async () => {
    if (!ov.open || ov.focused) return watchCursor(false);
    if (ov.mode === 'reader') return; // the reader never takes focus: the game must keep running
    try {
      const c = await helper.call('cursor', {}, 1000);
      if (c.locked && ov.open && !ov.focused) {
        log('game has locked the mouse: taking focus', JSON.stringify(c));
        focusOverlay();
        setTimeout(() => helper.call('unclip', {}, 1000).catch(() => {}), 120);
      }
    } catch {}
  };
  check();
  cursorTimer = setInterval(check, 400);
}

// ------------------------------------------------------------------ mouse while the game keeps focus
// The unfocused overlay gets mouse moves but no clicks or wheel (Chromium drops them so the window
// can't be activated). The helper watches the mouse and reports those; they are fed into the page.
const mouse = { on: false, last: null };

function setMouseHook(on) {
  if (on === mouse.on || OFFSCREEN) return;
  mouse.on = on;
  const r = on ? screen.dipToScreenRect(null, win.getBounds()) : null;
  const args = on ? { on, x: r.x, y: r.y, w: r.width, h: r.height } : { on };
  helper.call('mousehook', args, 2000).catch(() => { mouse.on = false; });
}

function onHookMouse(m) {
  if (!ov.open || ov.focused || !win || win.isDestroyed()) return;
  const p = screen.screenToDipPoint({ x: m.x, y: m.y });
  const b = win.getBounds();
  const x = Math.round(p.x - b.x), y = Math.round(p.y - b.y);
  const wc = win.webContents;
  if (m.t === 'wheel' || m.t === 'hwheel') {
    const d = m.d || 0;
    wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: m.t === 'hwheel' ? -d : 0, deltaY: m.t === 'wheel' ? d : 0, canScroll: true });
    return;
  }
  const held = [];
  if (m.held & 1) held.push('leftButtonDown');
  if (m.held & 2) held.push('rightButtonDown');
  if (m.held & 4) held.push('middleButtonDown');
  if (m.t === 'move') { wc.sendInputEvent({ type: 'mouseMove', x, y, modifiers: held }); return; }
  // presses and releases are fed in; Windows sometimes also hands the page the press itself, and
  // the page drops that copy (see app.js)
  if (m.t === 'down') {
    const l = mouse.last;
    let n = 1;
    if (l && l.b === m.b && Date.now() - l.at < 450 && Math.abs(l.x - x) < 5 && Math.abs(l.y - y) < 5) n = Math.min(3, l.n + 1);
    mouse.last = { b: m.b, at: Date.now(), x, y, n };
  }
  wc.sendInputEvent({ type: m.t === 'down' ? 'mouseDown' : 'mouseUp', x, y, button: m.b, clickCount: mouse.last?.n || 1, modifiers: held });
}

/** Back to the reader from a panel that took focus: let the game have it again so it runs. */
function giveFocusBack() {
  if (!ov.focused || !settings.get('keepGameFocus') || !win || win.isDestroyed()) return;
  ov.focused = false;
  win.setFocusable(false);
  setNavKeys(true);
  setMouseHook(true);
  watchCursor(true);
  if (!OFFSCREEN && ov.prevHwnd) helper.call('focus', { hwnd: ov.prevHwnd }, 1500).catch(() => {});
}

/** The user wants to type in the overlay: take focus from the game for real. */
function focusOverlay() {
  if (!ov.open || ov.focused || !win || win.isDestroyed()) return;
  watchCursor(false);
  setNavKeys(false);
  setMouseHook(false);
  ov.focused = true;
  win.setFocusable(true);
  if (OFFSCREEN) return;
  win.focus();
  helper.call('focus', { hwnd: nativeHandle() }, 1500).catch(() => {});
}

function closeOverlay() {
  if (!ov.open) return;
  setLive(false);
  setNavKeys(false);
  setMouseHook(false);
  watchCursor(false);
  ov.open = false;
  ov.mode = 'hidden';
  input.setOverlayOpen(false);
  sendToRenderer('overlay:close', {});
  // the renderer animates out and calls overlay:closed; hide anyway if it doesn't
  ov.hideTimer = setTimeout(hideNow, 1200);
}

function hideNow() {
  clearTimeout(ov.hideTimer);
  if (ov.open || !win || win.isDestroyed()) return;
  if (OFFSCREEN) return;
  win.hide();
  const tookFocus = ov.focused;
  ov.focused = false;
  if (tookFocus && settings.get('restoreFocus') && ov.prevHwnd) helper.call('focus', { hwnd: ov.prevHwnd }, 1500).catch(() => {});
}

function onAction(action) {
  if (action === 'hide') return closeOverlay();
  const mode = action === 'screenText' ? 'screenText' : action === 'reader' ? 'reader' : 'dashboard';
  if (ov.open && ov.mode === mode) return closeOverlay();
  openOverlay(mode, { rescan: mode !== 'dashboard' });
}

// dev testing: keep the overlay painting but off-screen (DSQ_OFFSCREEN=1)
const OFFSCREEN = !PACKED && process.env.DSQ_OFFSCREEN === '1';
const log = (...a) => { if (!PACKED) console.log('[dsq]', ...a); };
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------------------------------------
// Tray
// ------------------------------------------------------------------------------------------------
function trayIcon() {
  const p = path.join(ROOT, 'assets', 'tray.png');
  return fs.existsSync(p) ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
}

function buildTray() {
  if (!tray) {
    tray = new Tray(trayIcon());
    tray.setToolTip('DictSquared 辞書²');
    tray.on('click', () => showApp());
  }
  const hk = settings.get('hotkeys');
  const label = (s, k) => (k ? `${s}\t${k}` : s);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open DictSquared  アプリを開く', click: () => showApp() },
    { label: label('Overlay dashboard  オーバーレイ', hk.dashboard), click: () => openOverlay('dashboard') },
    { label: label('Screen reader  画面読み', hk.reader), click: () => setTimeout(() => openOverlay('reader', { rescan: true }), 250) },
    { label: label('Screen text  画面テキスト', hk.screenText), click: () => setTimeout(() => openOverlay('screenText', { rescan: true }), 250) },
    { type: 'separator' },
    { label: 'Settings  設定', click: () => showApp('settings') },
    { type: 'separator' },
    { label: 'Quit DictSquared', click: () => { quitting = true; app.quit(); } },
  ]));
}

// ------------------------------------------------------------------------------------------------
// IPC
// ------------------------------------------------------------------------------------------------
function handle(ch, fn) {
  ipcMain.handle(ch, async (_e, ...args) => {
    try { return { ok: true, value: await fn.apply({ sender: _e.sender, fromApp: isApp(_e.sender) }, args) }; }
    catch (e) { return { ok: false, error: e.message || String(e) }; }
  });
}

let hw = null;
function handwriting() {
  const dir = path.join(dictDir(), 'handwriting');
  if (!hw || hw.dir !== dir) hw = new Handwriting(dir);
  return hw;
}

function needDict() { if (!dict) throw new Error(dictError || 'Dictionary not loaded'); return dict; }

function registerIpc() {
  // ---- app / settings
  handle('app:info', () => ({
    version: app.getVersion(), electron: process.versions.electron, packed: PACKED,
    dictDir: dictDir(), dictError, dictMeta: dict ? dict.meta() : null,
    storage: STORAGE, user: USER, helper: helper.available(),
    hotkeys: { registered: input.registered, failed: input.failed },
  }));
  handle('settings:get', () => settings.all());
  handle('settings:patch', (p) => { settings.patch(p); return settings.all(); });
  handle('settings:reset', (keys) => { settings.reset(keys); return settings.all(); });

  // ---- overlay
  handle('overlay:close', function () { if (this.fromApp) appWin.hide(); else closeOverlay(); });
  handle('app:open', (tool) => showApp(tool));
  handle('overlay:closed', () => hideNow());
  handle('overlay:mode', function (mode, payload) { return this.fromApp ? overlayFromApp(mode, payload || {}) : openOverlay(mode, payload || {}); });
  // the renderer says when the reader is (or stops being) the view in front
  handle('reader:live', (on) => {
    if (on && ov.open && ov.mode !== 'screenText') ov.mode = 'reader';
    else if (!on && ov.open && ov.mode === 'reader') ov.mode = 'dashboard'; // a panel opened over the reader
    setLive(on && ov.open && ov.mode === 'reader');
    if (on && ov.open) giveFocusBack();
  });
  handle('overlay:focus', () => focusOverlay());
  handle('input:pads', () => ({ ...padsConnected }));
  handle('overlay:state', () => ({ open: ov.open, mode: ov.mode }));
  handle('reader:text', (join) => (ov.reader ? (join === false ? ov.reader.lines.map((l) => l.text).join('\n') : joinText(ov.reader.lines, settings.get('readerJoinLines'))) : ''));

  // ---- dictionary
  handle('dict:search', (q, opts) => {
    const d = needDict();
    const r = d.search(q, { includeNames: settings.get('includeNames'), sentenceCount: settings.get('sentenceCount'), ...(opts || {}) });
    if (!opts?.offset && settings.get('historyEnabled') && q.trim()) history.addSearch(q.trim());
    return r;
  });
  handle('dict:entry', (id) => needDict().entry(id));
  handle('dict:entries', (ids) => needDict().entries(ids));
  handle('dict:sentences', (id, offset) => needDict().sentencesForEntry(id, offset || 0, 10));
  handle('dict:kanji', (c) => needDict().kanji(c));
  handle('dict:radicals', () => needDict().radicals());
  handle('dict:radicalSearch', (sel) => needDict().radicalSearch(Array.isArray(sel) ? sel : []));
  handle('hw:recognize', (strokes) => handwriting().recognize(strokes, 20));
  handle('hw:available', () => handwriting().available());
  handle('dict:wordsWithKanji', (c) => needDict().wordsWithKanji(c, 20));
  handle('dict:tokenize', (text) => needDict().tokenize(text));
  handle('dict:tags', () => {
    const d = needDict();
    const out = {};
    for (const k of Object.keys(d.tagDescriptions)) out[k] = d.describeTag(k);
    return out;
  });
  handle('dict:lookupWord', (word) => {
    // best single entry for a word (used when the reader popup opens on a token with no id)
    const d = needDict();
    const m = d.longestMatch(word, 0, 20);
    return m && m.surface.length === word.length ? m.entry : (d.search(word, { limit: 1, includeNames: false, sentenceCount: 0 }).words[0]?.entry || null);
  });

  // ---- history
  handle('history:get', () => history.all());
  handle('history:addWord', (w) => history.addWord(w));
  handle('history:clear', (what) => history.clear(what));

  // ---- translator
  handle('translate:status', () => translator.status());
  handle('translate:run', (text, opts) => translator.translate(text, opts || {}));
  handle('translate:cancel', () => translator.cancel());
  handle('translate:download', (engine) => translator.download(engine, (p) => sendAll('translate:progress', p)));

  // ---- AI
  handle('ai:status', () => ai.status());
  handle('ai:chat', function (jobId, messages, mode) { const wc = this.sender; return ai.chat(jobId, messages, mode, (text) => { if (!wc.isDestroyed()) wc.send('ai:chunk', { jobId, text }); }); });
  handle('ai:stop', (jobId) => ai.stop(jobId));
  handle('ai:pull', (model) => ai.pull(model, (p) => sendAll('ai:pullProgress', p)));
  handle('ai:defaultPrompt', () => require('./settings').DEFAULT_SYSTEM_PROMPT);

  // ---- Kotoba
  handle('kotoba:state', () => kotoba.state());
  handle('kotoba:login', async function () { const ok = await kotoba.login(this.fromApp ? appWin : win); return { ok, ...kotoba.state() }; });
  handle('kotoba:logout', () => { kotoba.signOut(); return kotoba.state(); });
  handle('kotoba:myDecks', () => kotoba.fetchMyDecks());
  handle('kotoba:addDeck', (d) => { kotoba.addDeck(d); return kotoba.state(); });
  handle('kotoba:addByLink', async (t) => { await kotoba.addByLink(t); return kotoba.state(); });
  handle('kotoba:removeDeck', (id) => { kotoba.removeDeck(id); return kotoba.state(); });
  handle('kotoba:setActive', (id) => { kotoba.setActive(id); return kotoba.state(); });
  handle('kotoba:contains', (q, fresh) => kotoba.contains(q, fresh));
  handle('kotoba:toggle', async (entryId, isIn) => {
    const e = needDict().entry(entryId);
    if (!e) throw new Error('Entry not found');
    const card = Kotoba.cardFor(e);
    if (settings.get('historyEnabled')) history.addWord({ word: e.word, reading: e.reading, id: e.id });
    return isIn ? kotoba.removeCard(card.question) : kotoba.addCard(card);
  });

  // ---- system
  handle('sys:copy', (t) => { clipboard.writeText(String(t ?? '')); return true; });
  handle('sys:paste', () => clipboard.readText());
  handle('sys:openExternal', (url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); });
  handle('sys:openPath', (p) => shell.openPath(p));
  handle('sys:pickImage', async (slot) => {
    const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || win, { title: 'Choose a background image', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    fs.mkdirSync(BG_DIR, { recursive: true });
    const name = `${slot}-${Date.now()}${path.extname(r.filePaths[0]).toLowerCase()}`;
    fs.copyFileSync(r.filePaths[0], path.join(BG_DIR, name));
    const old = settings.get('backgrounds')[slot];
    if (old) fs.rm(path.join(BG_DIR, old), () => {});
    settings.patch({ backgrounds: { [slot]: name } });
    return name;
  });
  handle('sys:clearImage', (slot) => {
    const old = settings.get('backgrounds')[slot];
    if (old) fs.rm(path.join(BG_DIR, old), () => {});
    settings.patch({ backgrounds: { [slot]: '' } });
  });
  handle('sys:pickFolder', async () => {
    const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || win, { properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('sys:suspendHotkeys', () => input.suspendHotkeys());
  handle('sys:resumeHotkeys', () => { const r = input.applyHotkeys(); refreshNavKeys(); return r; });
  handle('sys:captureCombo', () => input.captureCombo());
  handle('sys:ocrLangs', async () => (await helper.call('langs')).langs);
  handle('sys:quit', () => { quitting = true; app.quit(); });
}

// ------------------------------------------------------------------------------------------------
// Settings side effects
// ------------------------------------------------------------------------------------------------
settings.on('change', (p) => {
  if (p.hotkeys) { input.applyHotkeys(); refreshNavKeys(); buildTray(); }
  if (p.controller) input.applyController();
  if ('dictDir' in p || 'includeNames' in p) openDict();
  if ('hideFromCapture' in p && win) win.setContentProtection(live.on || !!settings.get('hideFromCapture'));
  if ('launchAtLogin' in p) app.setLoginItemSettings({ openAtLogin: !!settings.get('launchAtLogin'), args: ['--hidden'] });
  if ('theme' in p) syncNativeTheme();
  sendAll('settings:changed', settings.all());
});

// ------------------------------------------------------------------------------------------------
// Startup
// ------------------------------------------------------------------------------------------------
app.on('second-instance', () => showApp());
app.on('window-all-closed', (e) => e.preventDefault());
app.on('before-quit', () => { quitting = true; settings.saveNow(); history.saveNow(); helper.stop(); });

app.whenReady().then(() => {
  app.setAppUserModelId('com.dictsquared.app');
  protocol.handle('dsq', (req) => {
    const u = new URL(req.url);
    const name = path.basename(decodeURIComponent(u.pathname));
    const dir = u.host === 'capture' ? CAPTURE_DIR : u.host === 'bg' ? BG_DIR : null;
    if (!dir) return new Response('not found', { status: 404 });
    return net.fetch(pathToFileURL(path.join(dir, name)).toString());
  });
  openDict();
  helper.start();
  createWindow();
  registerIpc();
  buildTray();
  const hk = input.applyHotkeys();
  input.applyController();
  input.on('action', (a) => onAction(a));
  helper.on('mouse', (m) => onHookMouse(m));
  helper.on('restarted', () => { if (mouse.on) { mouse.on = false; setMouseHook(true); } });
  input.on('nav', (n) => { if (ov.open) sendToRenderer('input:nav', n); else if (appWin && appWin.isFocused()) appWin.webContents.send('input:nav', n); });
  input.on('axes', (m) => { if (ov.open) sendToRenderer('input:axes', m); });
  input.on('padStatus', (s) => { padsConnected[s.pad] = s.connected; sendAll('input:pad', s); });

  const hidden = process.argv.includes('--hidden') || settings.get('startHidden');
  win.webContents.once('did-finish-load', () => {
    if (!hidden) showApp('home');
    if (hk.failed.length) tray.displayBalloon?.({ title: 'DictSquared', content: `Shortcut in use by another app: ${hk.failed.map((f) => f.accel).join(', ')}` });
  });
});
