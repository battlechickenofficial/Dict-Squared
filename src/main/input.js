'use strict';
// Global keyboard shortcuts + controller combos.
const { globalShortcut } = require('electron');
const { EventEmitter } = require('events');

const ACTIONS = ['dashboard', 'reader', 'screenText', 'hide'];

// What each numpad key turns into when NumLock is off (num5 becomes Clear, which shortcuts can't use)
const NUMPAD_OFF = { num0: 'Insert', num1: 'End', num2: 'Down', num3: 'PageDown', num4: 'Left', num6: 'Right', num7: 'Home', num8: 'Up', num9: 'PageUp', numdec: 'Delete' };
function numpadAlt(acc) {
  const parts = acc.split('+');
  const alt = NUMPAD_OFF[parts[parts.length - 1].toLowerCase()];
  if (!alt) return null;
  parts[parts.length - 1] = alt;
  return parts.join('+');
}

class Input extends EventEmitter {
  constructor(settings, helper) {
    super();
    this.settings = settings;
    this.helper = helper;
    this.registered = [];
    this.failed = [];
    this.held = new Set();
    this.comboFired = new Set();
    this.capture = null;          // pending controller-binding capture
    this.overlayOpen = false;
    this.navRepeat = new Map();
    helper.on('pad', (m) => this.onPad(m));
    helper.on('axes', (m) => this.emit('axes', m));
    helper.on('padConnected', (m) => this.emit('padStatus', { pad: m.pad, connected: true }));
    helper.on('padDisconnected', (m) => this.emit('padStatus', { pad: m.pad, connected: false }));
    helper.on('restarted', () => this.applyController());
  }

  // ---------------------------------------------------------------- keyboard
  applyHotkeys() {
    globalShortcut.unregisterAll();
    this.registered = [];
    this.failed = [];
    const hk = this.settings.get('hotkeys');
    for (const a of ACTIONS) {
      const acc = (hk[a] || '').trim();
      if (!acc) continue;
      let ok = false;
      try { ok = globalShortcut.register(acc, () => this.emit('action', a, 'keyboard')); } catch { ok = false; }
      (ok ? this.registered : this.failed).push({ action: a, accel: acc });
      // With NumLock off, Windows sends numpad keys as Insert/End/arrows…, so register that version too
      const alt = numpadAlt(acc);
      if (ok && alt) try { globalShortcut.register(alt, () => this.emit('action', a, 'keyboard')); } catch {}
    }
    return { registered: this.registered, failed: this.failed };
  }

  /** Temporarily release shortcuts (while the user is recording a new one). */
  suspendHotkeys() { globalShortcut.unregisterAll(); }

  // ---------------------------------------------------------------- controller
  applyController() {
    const c = this.settings.get('controller');
    this.helper.call('pad', { enabled: !!c.enabled, analog: !!(c.enabled && c.stickPointer && this.overlayOpen) }).catch(() => {});
  }

  /** The app window is focused: the controller navigates it too (no stick pointer). */
  setAppFocused(f) {
    this.appFocused = !!f;
    if (!f && !this.overlayOpen) { for (const t of this.navRepeat.values()) clearTimeout(t); this.navRepeat.clear(); }
  }

  setOverlayOpen(open) {
    if (this.overlayOpen === open) return;
    this.overlayOpen = open;
    this.applyController();
    if (!open) { for (const t of this.navRepeat.values()) clearTimeout(t); this.navRepeat.clear(); }
  }

  /** Resolves with the next button combo the user presses (all buttons held, then released). */
  captureCombo(timeoutMs = 8000) {
    if (this.capture) this.capture.resolve('');
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.capture = null; resolve(''); }, timeoutMs);
      this.capture = { peak: new Set(), resolve: (v) => { clearTimeout(timer); this.capture = null; resolve(v); } };
    });
  }

  onPad(m) {
    const held = new Set(m.held);
    this.held = held;
    if (this.capture) {
      for (const b of held) this.capture.peak.add(b);
      if (held.size === 0 && this.capture.peak.size) this.capture.resolve(sortCombo([...this.capture.peak]).join('+'));
      return;
    }
    const c = this.settings.get('controller');
    if (!c.enabled) return;
    // combos fire once when the last button of the combo goes down
    let comboHit = false;
    for (const a of ACTIONS) {
      const combo = (c[a] || '').split('+').filter(Boolean);
      if (!combo.length) continue;
      const all = combo.every((b) => held.has(b));
      const key = a;
      if (all && m.down.some((b) => combo.includes(b))) {
        if (!this.comboFired.has(key)) { this.comboFired.add(key); this.emit('action', a, 'controller'); comboHit = true; }
      } else if (!all) this.comboFired.delete(key);
    }
    if (comboHit || !(this.overlayOpen || this.appFocused) || !c.navInOverlay) return;
    // a modifier that is part of any combo (e.g. BACK) doesn't navigate on its own
    for (const b of m.down) this.navPress(b, c);
    for (const b of m.up) { clearTimeout(this.navRepeat.get(b)); this.navRepeat.delete(b); }
  }

  navPress(btn, c) {
    const swap = c.swapAB;
    const map = {
      DPAD_UP: 'up', DPAD_DOWN: 'down', DPAD_LEFT: 'left', DPAD_RIGHT: 'right',
      LS_UP: 'up', LS_DOWN: 'down', LS_LEFT: 'left', LS_RIGHT: 'right',
      A: swap ? 'back' : 'ok', B: swap ? 'ok' : 'back', X: 'x', Y: 'y',
      LB: 'prevTab', RB: 'nextTab', LT: 'pageUp', RT: 'pageDown', START: 'menu', BACK: 'view', RS: 'rclick', LS: 'lclick',
    };
    const nav = map[btn];
    if (!nav) return;
    this.emit('nav', nav);
    if (['up', 'down', 'left', 'right', 'pageUp', 'pageDown'].includes(nav)) {
      const repeat = (delay) => {
        this.navRepeat.set(btn, setTimeout(() => {
          if (!this.held.has(btn)) return;
          this.emit('nav', nav);
          repeat(70);
        }, delay));
      };
      repeat(380);
    }
  }
}

const ORDER = ['BACK', 'START', 'GUIDE', 'LB', 'RB', 'LT', 'RT', 'LS', 'RS', 'A', 'B', 'X', 'Y', 'DPAD_UP', 'DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT'];
function sortCombo(list) { return list.sort((a, b) => (ORDER.indexOf(a) + 99) % 99 - (ORDER.indexOf(b) + 99) % 99); }

module.exports = { Input, ACTIONS };
