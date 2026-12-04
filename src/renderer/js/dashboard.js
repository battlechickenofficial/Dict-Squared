// The dashboard panel: a list of tools on one side, the open tool on the other.
// The same component is used full-size and as the "mini dashboard" over the screen reader.
import { html, store, setStore, useStore, call, handlers, cls, useEffect, useRef, patchSettings, IS_APP } from './lib.js';
import { tb, hint, t } from './i18n.js';
import { activeScope, focusFirst, focusEl } from './nav.js';
import { Home } from './tools/home.js';
import { DictionaryTool } from './tools/dictionary.js';
import { TranslateTool } from './tools/translate.js';
import { AiTool } from './tools/ai.js';
import { ScreenTextTool } from './tools/screentext.js';
import { HistoryTool } from './tools/history.js';
import { SettingsTool } from './tools/settings.js';

export const TOOL_ICONS = { home: '家', dictionary: '辞', translate: '訳', ai: '智', screentext: '文', reader: '読', history: '歴', settings: '設' };
const TOOLS = { home: Home, dictionary: DictionaryTool, translate: TranslateTool, ai: AiTool, screentext: ScreenTextTool, history: HistoryTool, settings: SettingsTool };

export function visibleTools() {
  const l = store.settings.layout;
  return l.tools.filter((x) => TOOLS[x] || x === 'reader').filter((x) => !l.hiddenTools.includes(x) || x === 'settings');
}

export function goTool(tool) {
  if (tool === 'reader') {
    if (store.view === 'mini') setStore({ view: 'reader' });
    else call('overlay:mode', 'reader', { rescan: true });
    return;
  }
  setStore({ tool });
}

function cycle(delta) {
  const list = visibleTools().filter((x) => x !== 'reader');
  const i = list.indexOf(store.tool);
  goTool(list[(i + delta + list.length) % list.length]);
  setTimeout(() => focusEl(document.querySelector('.side-item.active')), 0);
}

handlers.dashboard = (action) => {
  const el = document.activeElement;
  const inSide = el?.closest?.('.sidebar');
  switch (action) {
    case 'back': {
      if (document.querySelector('[data-navscope="9"]')) return false; // a dialog handles its own back
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && !inSide) {
        el.blur();
        focusEl(document.querySelector('.side-item.active'));
        return true;
      }
      if (store.view === 'mini') { setStore({ view: 'reader' }); return true; }
      if (IS_APP) { focusEl(document.querySelector('.side-item.active')); return true; } // a normal window doesn't vanish on Esc
      call('overlay:close');
      return true;
    }
    case 'prevTab': cycle(-1); return true;
    case 'nextTab': cycle(1); return true;
    case 'menu': setStore({ tool: 'settings' }); return true;
    case 'view': if (store.view === 'mini') { setStore({ view: 'reader' }); return true; } return false;
  }
  return false;
};

function anchorStyle(mini) {
  const l = store.settings.layout;
  const anchor = mini ? l.miniAnchor : l.dashAnchor;
  const w = mini ? l.miniWidth : l.dashWidth, h = mini ? l.miniHeight : l.dashHeight;
  const st = { width: `${w}vw`, height: `${h}vh` };
  // the half panel was dragged somewhere: keep it there (clamped on screen)
  const pos = mini && anchor !== 'full' && l.miniPos;
  if (pos && pos.x >= 0 && pos.y >= 0) return { ...st, left: `${Math.min(pos.x, 100 - w)}vw`, top: `${Math.min(pos.y, 100 - h)}vh` };
  // keep a small gap to the screen edge, shrinking to none when the panel spans the screen
  const mx = `${Math.min(2, (100 - w) / 2)}vw`, my = `${Math.min(2, (100 - h) / 2)}vh`;
  switch (anchor) {
    case 'full': return { left: 0, top: 0, width: '100vw', height: '100vh', borderRadius: 0 };
    case 'left': return { ...st, left: mx, top: `${(100 - h) / 2}vh` };
    case 'right': return { ...st, right: mx, top: `${(100 - h) / 2}vh` };
    case 'top': return { ...st, left: `${(100 - w) / 2}vw`, top: my };
    case 'bottom': return { ...st, left: `${(100 - w) / 2}vw`, bottom: my };
    default: return { ...st, left: `${(100 - w) / 2}vw`, top: `${(100 - h) / 2}vh` };
  }
}

function Sidebar({ mini }) {
  const s = store.settings;
  const compact = s.layout.sidebarStyle === 'compact' || (mini && s.layout.miniWidth < 30);
  const items = visibleTools();
  return html`<nav class=${cls('sidebar', compact && 'compact')}>
    <button class="brand" title=${IS_APP ? t('home') : t('openApp')}
      onClick=${() => (IS_APP ? setStore({ tool: 'home' }) : call('app:open', store.tool === 'reader' ? 'home' : store.tool))}>
      <span class="brand-mark">辞<sup>2</sup></span>
      ${!compact && html`<span class="brand-name">DictSquared</span>`}
    </button>
    ${store.view === 'mini' && !IS_APP && html`<button class="side-item back-item" onClick=${() => setStore({ view: 'reader' })} title=${t('backToReader')}>
      <span class="side-ico">↩</span>${!compact && html`<span class="lbl"><span>${tb('backToReader')}</span>${hint('backToReader') && html`<small>${hint('backToReader')}</small>`}</span>`}
    </button>`}
    <div class="side-list">
      ${items.map((x) => html`<button key=${x} class=${cls('side-item', store.tool === x && x !== 'reader' && 'active')} onClick=${() => goTool(x)} title=${t(x)}>
        <span class="side-ico">${TOOL_ICONS[x]}</span>
        ${!compact && html`<span class="lbl"><span>${tb(x)}</span>${hint(x) && html`<small>${hint(x)}</small>`}</span>`}
      </button>`)}
    </div>
    <div class="side-foot">
      <button class="side-item" onClick=${() => call('overlay:close')} title=${IS_APP ? t('hideToTray') : t('hide')}>
        <span class="side-ico">✕</span>${!compact && html`<span class="lbl"><span>${tb('hide')}</span>${hint('hide') && html`<small>${hint('hide')}</small>`}</span>`}
      </button>
    </div>
  </nav>`;
}

/** Drag the half panel by its grip; double-click the grip to dock it again. */
function Grip({ panel }) {
  const down = (e) => {
    const el = panel.current;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    el.classList.add('dragging');
    const W = window.innerWidth, H = window.innerHeight;
    const place = (ev) => {
      const x = Math.max(0, Math.min(W - r.width, ev.clientX - dx));
      const y = Math.max(0, Math.min(H - r.height, ev.clientY - dy));
      Object.assign(el.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
      return { x: (x / W) * 100, y: (y / H) * 100 };
    };
    let last = null;
    const move = (ev) => { last = place(ev); };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.classList.remove('dragging');
      if (last) patchSettings({ layout: { miniPos: { x: +last.x.toFixed(2), y: +last.y.toFixed(2) } } });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const dock = () => patchSettings({ layout: { miniPos: { x: -1, y: -1 } } });
  return html`<div class="grip" title=${t('dragHint')} onPointerDown=${down} onDblClick=${dock}><span></span></div>`;
}

export function Dashboard({ mini, app }) {
  useStore();
  const s = store.settings;
  const Tool = TOOLS[store.tool] || Home;
  const bg = s.backgrounds[mini ? 'mini' : 'dashboard'];
  const panel = useRef();
  const side = s.layout.sidebarSide;
  const anchor = app ? 'app' : mini ? s.layout.miniAnchor : s.layout.dashAnchor;

  // when the tool changes via keyboard/controller, keep focus inside the panel
  useEffect(() => {
    const a = document.activeElement;
    if (!a || a === document.body || !panel.current?.contains(a)) setTimeout(() => focusFirst(activeScope()), 20);
  }, [store.tool, mini]);

  return html`${!app && html`<div class="click-catcher" onClick=${() => (store.view === 'mini' ? setStore({ view: 'reader' }) : call('overlay:close'))}></div>`}
  <div ref=${panel} class=${cls('panel dash', mini && 'mini', app && 'app-panel', 'side-' + side, bg && 'has-bg', 'anchor-' + anchor)}
      style=${app ? null : anchorStyle(mini)} data-navscope="1">
    ${bg && html`<div class="bg-img" style=${{ backgroundImage: `url(dsq://bg/${encodeURIComponent(bg)})` }}></div>`}
    ${mini && !app && anchor !== 'full' && html`<${Grip} panel=${panel} />`}
    <${Sidebar} mini=${mini} />
    <main class="content">
      <div class="tool" key=${store.tool}>
        <${Tool} mini=${mini} />
      </div>
    </main>
  </div>`;
}
