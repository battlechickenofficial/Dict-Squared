// Root of the overlay: backdrop, screen reader, dashboard, toasts.
import { html, render, store, setStore, useStore, call, api, handlers, animMs, useEffect, cls, IS_APP } from './lib.js';
import { applyTheme } from './themes.js';
import { move, markKeyboard, keepsArrow, nudgeRange, activeScope, focusFirst } from './nav.js';
import { Reader, applyReaderUpdate, firstSelectable } from './reader.js';
import { Dashboard } from './dashboard.js';
import { Toasts, Spinner } from './components.js';
import { t } from './i18n.js';

// ------------------------------------------------------------------ overlay lifecycle
let closeTimer = null;

api.onOverlayOpen((d) => {
  clearTimeout(closeTimer);
  const patch = { open: true, closing: false, error: d.error || '', busy: false, display: d.display };
  if (d.capture) patch.capture = d.capture;
  if (d.reader) { patch.reader = d.reader; if (!d.wasOpen || d.payload?.rescan) patch.selection = firstSelectable(d.reader); }
  if (d.mode === 'reader') patch.view = 'reader';
  else {
    // shortcuts open the half panel (or the full dashboard, per Settings → Layout); over the
    // screen reader the half panel sits on top of the reader
    const half = store.settings?.layout?.shortcutView !== 'full' && !d.payload?.full;
    patch.view = !half ? 'dashboard' : d.wasOpen && (store.view === 'reader' || store.view === 'mini') && d.mode === 'dashboard' ? 'mini' : 'half';
    patch.tool = d.mode === 'screenText' ? 'screentext' : d.payload?.tool || (d.wasOpen ? store.tool : store.tool || 'home');
    if (d.mode === 'screenText' && d.reader) patch.screenText = { text: d.reader.text, n: Date.now() };
  }
  setStore(patch);
  requestAnimationFrame(() => setTimeout(() => { if (store.view !== 'reader') focusFirst(activeScope()); }, 30));
});

api.onOverlayBusy(() => setStore({ busy: true }));

// live screen reader: new text was read while the reader is open
api.onReaderUpdate((r) => { if (store.open && !store.closing) applyReaderUpdate(r); });

api.onOverlayClose(() => {
  setStore({ closing: true });
  closeTimer = setTimeout(() => {
    setStore({ open: false, closing: false });
    call('overlay:closed');
  }, animMs() + 20);
});

api.onSettings((s) => { setStore({ settings: s }); applyTheme(s); });
api.onPad((p) => setStore({ pads: { ...store.pads, [p.pad]: p.connected } }));


export function closeOverlay() { call('overlay:close'); }

// ------------------------------------------------------------------ input routing
function route(action, e) {
  const h = handlers[store.view === 'reader' ? 'reader' : 'dashboard'];
  if (h && h(action, e)) return true;
  // generic fallbacks
  if (['up', 'down', 'left', 'right'].includes(action)) {
    const el = document.activeElement;
    if (!e && (action === 'left' || action === 'right') && nudgeRange(el, action)) return true;
    return move(action);
  }
  if (action === 'ok' && !e) {
    const el = document.activeElement;
    if (el && el !== document.body) {
      el.click();
      if (isTextField(el)) { takeFocus(el); el.focus(); }
      return true;
    }
  }
  return false;
}

const isTextField = (el) => !!el && ((el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes(el.type)) || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

/** The overlay opens without taking focus from the game; typing needs it, so ask for it then. */
function takeFocus(el) {
  if (document.hasFocus()) return;
  call('overlay:focus').then(() => setTimeout(() => el?.focus(), 30), () => {});
}

window.addEventListener('keydown', (e) => onKey(e), true);

// keys borrowed system-wide while the game keeps focus arrive here
const KEY_NAMES = { Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight', Space: ' ' };
api.onKey((k) => {
  if (!store.open || store.closing) return;
  const key = KEY_NAMES[k.key] || (k.key.length === 1 ? k.key.toLowerCase() : k.key);
  const el = document.activeElement;
  // Enter activates the focused control, as it would with real focus
  if (key === 'Enter' && store.view !== 'reader' && !k.ctrl) { markKeyboard(true); route('ok', null); return; }
  onKey({ key, ctrlKey: !!k.ctrl, shiftKey: !!k.shift, altKey: false, metaKey: false, target: el, preventDefault() {} });
});

// While the game keeps focus, the app feeds each mouse press into the page, and Windows sometimes
// delivers the same press as well: drop that second copy (a double click's second press has a
// different click count, so it still counts).
const lastPress = {};
for (const type of ['pointerdown', 'mousedown']) {
  window.addEventListener(type, (e) => {
    if (document.hasFocus()) return;
    const l = lastPress[type], now = performance.now();
    // the two copies arrive within a few ms; even fast double clicks are far further apart
    if (l && l.button === e.button && l.detail === e.detail && now - l.at < 60 && Math.abs(l.x - e.clientX) < 4 && Math.abs(l.y - e.clientY) < 4) {
      e.stopImmediatePropagation();
      e.preventDefault();
      return;
    }
    lastPress[type] = { button: e.button, detail: e.detail, at: now, x: e.clientX, y: e.clientY };
  }, true);
}

window.addEventListener('mousedown', (e) => { if (store.open && isTextField(e.target)) takeFocus(e.target); }, true);

function onKey(e) {
  if (!store.open || store.closing) return;
  if (e.target?.dataset?.recording !== undefined) return; // hotkey recorder owns the keyboard
  const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Escape: 'back' };
  let action = map[e.key];
  if (action && action !== 'back') markKeyboard(true);
  const el = document.activeElement;
  if (action && action !== 'back' && keepsArrow(el, e.key)) return;
  if (e.key === 'Tab' && e.ctrlKey) action = e.shiftKey ? 'prevTab' : 'nextTab';
  if (e.key === 'PageUp' && e.ctrlKey) action = 'prevTab';
  if (e.key === 'PageDown' && e.ctrlKey) action = 'nextTab';
  if (!action) {
    // let views handle plain keys (reader shortcuts) when not typing
    const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    if (!typing && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const h = handlers[store.view === 'reader' ? 'reader' : 'dashboard'];
      if (h && h('key', e)) e.preventDefault();
    }
    return;
  }
  if (route(action, e)) e.preventDefault();
}

api.onNav((n) => {
  if (!store.open || store.closing) return;
  markKeyboard(true);
  route(n, null);
});

window.addEventListener('mousedown', () => markKeyboard(false), true);

// ------------------------------------------------------------------ backdrop
function Backdrop() {
  const s = store.settings;
  const reader = store.view === 'reader' || store.view === 'mini';
  const half = store.view === 'half';
  const blur = !reader && !half && s.backdrop === 'blur' && store.capture;
  // the half panel keeps the game visible: only a light dim behind it
  const dim = reader ? (store.view === 'mini' ? Math.max(s.readerDim, s.backdrop === 'none' ? 0.15 : s.dimAmount * 0.7) : s.readerDim)
    : s.backdrop === 'none' ? 0 : half ? s.dimAmount * 0.4 : s.dimAmount;
  return html`<div class="backdrop">
    ${blur && html`<img class="frame" src=${store.capture} style=${{ filter: blur ? `blur(${s.blurAmount}px)` : 'none', transform: blur ? 'scale(1.04)' : 'none' }} />`}
    <div class="dim" style=${{ background: `rgba(0,0,0,${dim})` }}></div>
  </div>`;
}

function App() {
  useStore();
  useEffect(() => {
    // clicking the empty backdrop closes the dashboard (or returns from the mini dashboard)
  }, []);
  if (!store.settings) return null;
  if (IS_APP) return html`<div class="app-root"><${Dashboard} app /><${Toasts} /></div>`;
  if (!store.open && !store.closing) return html`<${Toasts} />`;
  const v = store.view;
  return html`<div class=${cls('overlay', store.closing ? 'leaving' : 'entering', 'view-' + v)}>
    <${Backdrop} />
    ${(v === 'reader' || v === 'mini') && html`<${Reader} active=${v === 'reader'} />`}
    ${(v === 'dashboard' || v === 'mini' || v === 'half') && html`<${Dashboard} mini=${v !== 'dashboard'} />`}
    ${store.busy && html`<div class="busy"><${Spinner} /> ${t('reading')}</div>`}
    <${Toasts} />
  </div>`;
}

// ------------------------------------------------------------------ boot
(async () => {
  const s = await call('settings:get');
  applyTheme(s);
  call('input:pads').then((p) => setStore({ pads: { ...p, ...store.pads } }), () => {});
  if (IS_APP) {
    document.body.classList.add('app');
    setStore({ settings: s, open: true, view: 'dashboard', tool: 'home' });
    api.onAppShow((d) => {
      if (d?.tool) setStore({ tool: d.tool });
      setTimeout(() => focusFirst(activeScope()), 40);
    });
  } else setStore({ settings: s });
  render(html`<${App} />`, document.getElementById('root'));
})();
