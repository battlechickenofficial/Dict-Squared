// Screen reader: every word on screen is selectable with the mouse, arrow keys, D-pad or the right
// stick. A small popup above the word shows its reading and meaning, with Dictionary and Kotoba buttons.
import { html, store, setStore, useStore, call, api, handlers, openTool, toast, cls, clamp, useState, useEffect, useRef, useLayoutEffect, useMemo } from './lib.js';
import { t, tb, hint, tt } from './i18n.js';
import { Furigana, Badge, Spinner } from './components.js';

const entryCache = new Map();
async function getEntry(id) {
  if (!entryCache.has(id)) entryCache.set(id, call('dict:entry', id).catch(() => null));
  return entryCache.get(id);
}

function rectOf(line, tok) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (let i = tok.start; i < tok.end && i < line.boxes.length; i++) {
    const b = line.boxes[i];
    x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h);
  }
  if (x1 === Infinity) return { x: line.x, y: line.y, w: line.w, h: line.h };
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Flat list of selectable words with their screen rectangles. */
function flatten(reader) {
  const out = [];
  (reader?.lines || []).forEach((line, li) => line.tokens.forEach((tok) => out.push({ li, tok, r: rectOf(line, tok) })));
  return out;
}

export function firstSelectable(reader) {
  let i = 0;
  for (const l of reader?.lines || []) for (const tk of l.tokens) { if (tk.entryId || tk.name) return i; i++; }
  return 0;
}

/**
 * The reader keeps reading the screen while it's open. Keep the selection on the same word if it is
 * still there (it may have moved a little), otherwise on whatever word is now closest to it.
 */
export function applyReaderUpdate(reader) {
  const old = flat()[store.selection];
  const next = flatten(reader);
  let sel = firstSelectable(reader);
  if (old && next.length) {
    const cx = old.r.x + old.r.w / 2, cy = old.r.y + old.r.h / 2;
    const dist = (o) => Math.hypot(o.r.x + o.r.w / 2 - cx, o.r.y + o.r.h / 2 - cy);
    let best = -1, bd = Infinity, same = -1, sd = Infinity;
    next.forEach((o, i) => {
      const d = dist(o);
      if (d < bd) { bd = d; best = i; }
      if (o.tok.surface === old.tok.surface && d < sd) { sd = d; same = i; }
    });
    sel = same >= 0 && sd < Math.max(old.r.h, 24) * 4 ? same : best;
  }
  flatCache = { reader, flat: next };
  setStore({ reader, selection: sel });
}

let flatCache = { reader: null, flat: [] };
function flat() {
  if (flatCache.reader !== store.reader) flatCache = { reader: store.reader, flat: flatten(store.reader) };
  return flatCache.flat;
}

function select(i) {
  const f = flat();
  if (!f.length) return;
  i = clamp(i, 0, f.length - 1);
  if (i === store.selection) return;
  setStore({ selection: i });
  if (store.settings.readerAutoCopy) call('sys:copy', f[i].tok.surface);
}

function spatial(dir) {
  const f = flat();
  const cur = f[store.selection];
  if (!cur) return select(0);
  const cx = cur.r.x + cur.r.w / 2, cy = cur.r.y + cur.r.h / 2;
  let best = -1, bs = Infinity;
  f.forEach((o, i) => {
    if (i === store.selection) return;
    const ox = o.r.x + o.r.w / 2, oy = o.r.y + o.r.h / 2;
    const dy = dir === 'up' ? cur.r.y - (o.r.y + o.r.h) : o.r.y - (cur.r.y + cur.r.h);
    if (dy < -Math.min(cur.r.h, o.r.h) * 0.4) return;
    const score = Math.max(0, dy) * 1.4 + Math.abs(ox - cx);
    if (score < bs) { bs = score; best = i; }
  });
  if (best >= 0) select(best);
}

function lineJump(delta) {
  const f = flat();
  const cur = f[store.selection];
  if (!cur) return;
  const target = cur.li + delta;
  const i = f.findIndex((o) => o.li === target);
  if (i >= 0) select(i);
}

function hitTest(x, y) {
  const f = flat();
  let best = -1, bd = Infinity;
  f.forEach((o, i) => {
    const pad = 3;
    if (x >= o.r.x - pad && x <= o.r.x + o.r.w + pad && y >= o.r.y - pad && y <= o.r.y + o.r.h + pad) {
      const d = Math.abs(x - (o.r.x + o.r.w / 2)) + Math.abs(y - (o.r.y + o.r.h / 2));
      if (d < bd) { bd = d; best = i; }
    }
  });
  return best;
}

// ------------------------------------------------------------------ actions
function current() { return flat()[store.selection]; }

export function searchSelected() {
  const c = current();
  if (!c) return;
  openTool('dictionary', { dictQuery: { q: c.tok.surface, n: Date.now() } });
}

function copySelected() {
  const c = current();
  if (!c) return;
  call('sys:copy', c.tok.surface);
  toast(`${t('copied')}: ${c.tok.surface}`);
}

let kotobaToggle = null; // set by the popup

handlers.reader = (action, e) => {
  switch (action) {
    case 'left': select(store.selection - 1); return true;
    case 'right': select(store.selection + 1); return true;
    case 'up': case 'down': spatial(action); return true;
    case 'prevTab': lineJump(-1); return true;
    case 'nextTab': lineJump(1); return true;
    case 'ok': case 'rclick': searchSelected(); return true;
    case 'x': copySelected(); return true;
    case 'y': kotobaToggle?.(); return true;
    case 'back': call('overlay:close'); return true;
    case 'menu': setStore({ view: 'dashboard', tool: 'home' }); return true;
    case 'view': openTool('screentext', { screenText: { text: store.reader?.text || '', n: Date.now() } }); return true;
    case 'key': {
      const k = e.key.toLowerCase();
      if (e.key === 'Enter' || e.key === ' ') { searchSelected(); return true; }
      if (k === 'k') { kotobaToggle?.(); return true; }
      if (k === 'c') { copySelected(); return true; }
      if (k === 'd') { setStore({ view: 'dashboard', tool: 'home' }); return true; }
      if (k === 't') { handlers.reader('view'); return true; }
      if (e.key === 'Home') { select(0); return true; }
      if (e.key === 'End') { select(flat().length - 1); return true; }
      return false;
    }
  }
  return false;
};

// ------------------------------------------------------------------ right-stick pointer
const pointer = { x: -100, y: -100, visible: false };
let pointerFrame = null;
api.onAxes((m) => {
  if (store.view !== 'reader' || !store.settings.controller.stickPointer) return;
  const sp = store.settings.controller.pointerSpeed || 14;
  if (!pointer.visible) {
    const c = current();
    pointer.x = c ? c.r.x + c.r.w / 2 : store.display.width / 2;
    pointer.y = c ? c.r.y + c.r.h / 2 : store.display.height / 2;
    pointer.visible = true;
  }
  const ax = m.rx, ay = -m.ry;
  pointer.x = clamp(pointer.x + ax * Math.abs(ax) * sp * 1.6, 0, store.display.width);
  pointer.y = clamp(pointer.y + ay * Math.abs(ay) * sp * 1.6, 0, store.display.height);
  if (!pointerFrame) pointerFrame = requestAnimationFrame(() => {
    pointerFrame = null;
    const el = document.querySelector('.pad-pointer');
    if (el) { el.style.transform = `translate(${pointer.x}px, ${pointer.y}px)`; el.style.opacity = '1'; }
    const i = hitTest(pointer.x, pointer.y);
    if (i >= 0) select(i);
  });
});

// ------------------------------------------------------------------ components
function Popup({ item, entry, loading }) {
  const s = store.settings;
  const ref = useRef();
  const [pos, setPos] = useState({ left: 0, top: 0, below: false, ready: false });
  const [kot, setKot] = useState({ state: 'idle' }); // idle | checking | in | out | busy | off
  const r = item.r;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ph = el.offsetHeight, pw = el.offsetWidth;
    const gap = 10;
    const pref = s.layout.popupPosition;
    const roomAbove = r.y - gap - ph > 4, roomBelow = r.y + r.h + gap + ph < store.display.height - 4;
    const below = pref === 'below' ? roomBelow || !roomAbove : pref === 'above' ? !roomAbove && roomBelow : !roomAbove;
    const top = below ? r.y + r.h + gap : r.y - gap - ph;
    const left = clamp(r.x + r.w / 2 - pw / 2, 8, store.display.width - pw - 8);
    setPos({ left, top: clamp(top, 4, store.display.height - ph - 4), below, ready: true, arrow: clamp(r.x + r.w / 2 - left, 16, pw - 16) });
  }, [item, entry, loading, kot.state]);

  // Kotoba state for this word
  useEffect(() => {
    let live = true;
    if (!entry) { setKot({ state: 'idle' }); return; }
    if (!s.kotobaCookie || !(s.kotobaDecks || []).length) { setKot({ state: 'off' }); return; }
    setKot({ state: 'checking' });
    call('kotoba:contains', entry.word).then((inDeck) => live && setKot({ state: inDeck ? 'in' : 'out' }), () => live && setKot({ state: 'out' }));
    return () => { live = false; };
  }, [entry?.id]);

  const toggle = async () => {
    if (!entry) return;
    if (kot.state === 'off') { openTool('settings', { settingsSection: 'kotoba' }); return; }
    if (kot.state !== 'in' && kot.state !== 'out') return;
    const wasIn = kot.state === 'in';
    setKot({ state: 'busy' });
    try {
      const now = await call('kotoba:toggle', entry.id, wasIn);
      setKot({ state: now ? 'in' : 'out' });
      toast(now ? `＋ ${entry.word}` : `− ${entry.word}`, 'ok');
    } catch (e) { setKot({ state: wasIn ? 'in' : 'out' }); toast(e.message, 'error', 4000); }
  };
  kotobaToggle = toggle;

  const tok = item.tok;
  const bg = s.backgrounds.popup;
  const deck = (s.kotobaDecks || []).find((d) => d.id === s.kotobaActiveDeck) || (s.kotobaDecks || [])[0];
  return html`<div ref=${ref} class=${cls('popup', pos.below ? 'below' : 'above', pos.ready && 'ready', bg && 'has-bg')} data-navscope="5"
      style=${{ left: pos.left + 'px', top: pos.top + 'px', width: s.layout.popupWidth + 'px', '--arrow': (pos.arrow || 20) + 'px' }}
      onMouseMove=${(e) => e.stopPropagation()} onClick=${(e) => e.stopPropagation()}>
    ${bg && html`<div class="bg-img" style=${{ backgroundImage: `url(dsq://bg/${encodeURIComponent(bg)})` }}></div>`}
    <div class="popup-body">
      ${loading ? html`<div class="popup-loading"><${Spinner} small /></div>`
        : entry ? html`
          <div class="popup-head">
            <span class="popup-word"><${Furigana} word=${entry.word} reading=${entry.reading} segs=${entry.furigana} show=${s.readerShowFurigana && entry.hasKanji} /></span>
            <span class="popup-badges">${entry.common && html`<${Badge} kind="common">${tb('common')}</${Badge}>`}${entry.jlpt ? html`<${Badge} kind="jlpt">N${entry.jlpt}</${Badge}>` : null}</span>
          </div>
          <div class="popup-reading">${entry.reading}${s.showRomaji ? html` <span class="muted">· ${entry.romaji}</span>` : null}
            ${tok.surface !== entry.word && tok.base !== tok.surface ? html`<span class="popup-conj">${tok.surface} → ${tok.base}</span>` : null}</div>
          <ol class="popup-senses">
            ${entry.S.slice(0, s.layout.popupMeanings).map((sn) => html`<li>${sn.g.slice(0, 4).join('; ')}</li>`)}
          </ol>`
        : tok.name ? html`
          <div class="popup-head"><span class="popup-word jp">${tok.surface}</span><${Badge}>${tok.name.types.join(', ')}</${Badge}></div>
          <div class="popup-reading">${tok.name.readings.join('、')}</div>
          <ol class="popup-senses"><li>${tok.name.trans.slice(0, 3).join('; ')}</li></ol>`
        : html`<div class="popup-head"><span class="popup-word jp">${tok.surface}</span></div><div class="muted">${t('noEntry')}</div>`}
      <div class="popup-actions">
        <button class="btn btn-sm btn-primary" onClick=${searchSelected}>
          <span class="ico">辞</span><span class="lbl"><span>${tb('search')}</span>${hint('search') && html`<small>${hint('search')}</small>`}</span><kbd>Enter·A</kbd>
        </button>
        <button class=${cls('btn btn-sm', kot.state === 'in' ? 'btn-danger' : 'btn-accent2')} disabled=${!entry || kot.state === 'checking' || kot.state === 'busy'} onClick=${toggle}
          title=${deck ? deck.name : ''}>
          ${kot.state === 'checking' || kot.state === 'busy' ? html`<${Spinner} small />` : html`<span class="ico">${kot.state === 'in' ? '−' : '＋'}</span>`}
          <span class="lbl"><span>${tb(kot.state === 'in' ? 'kotobaRemove' : kot.state === 'off' ? 'kotobaSetup' : 'kotobaAdd')}</span>
            ${deck && kot.state !== 'off' ? html`<small>${deck.shortName || deck.name}</small>` : hint('kotobaAdd') && html`<small>${hint('kotobaAdd')}</small>`}</span><kbd>K·Y</kbd>
        </button>
      </div>
    </div>
  </div>`;
}

export function Reader({ active }) {
  useStore();
  const s = store.settings;
  const f = flat();
  const item = f[store.selection];
  const [entry, setEntry] = useState(null);
  const [loading, setLoading] = useState(false);
  const layer = useRef();

  useEffect(() => {
    let live = true;
    const id = item?.tok.entryId;
    if (!id) { setEntry(null); setLoading(false); return; }
    setLoading(true);
    getEntry(id).then((e) => { if (live) { setEntry(e); setLoading(false); } });
    return () => { live = false; };
  }, [item?.tok.entryId]);

  useEffect(() => { pointer.visible = false; }, [store.reader]);

  // live reading runs only while the reader is in front
  const live = active && store.open && !store.closing;
  useEffect(() => { call('reader:live', live).catch(() => {}); }, [live]);

  const onMove = (e) => {
    if (!active || !s.readerHoverSelect) return;
    const i = hitTest(e.clientX, e.clientY);
    if (i >= 0) select(i);
  };
  const onClick = (e) => {
    if (!active) { setStore({ view: 'reader' }); return; }
    const i = hitTest(e.clientX, e.clientY);
    if (i >= 0) { if (i === store.selection && e.detail >= 2) searchSelected(); else select(i); }
  };

  const hl = s.layout.highlightStyle;
  return html`<div ref=${layer} class=${cls('reader', active ? 'active' : 'inactive')} onMouseMove=${onMove} onClick=${onClick}>
    ${s.readerShowTokens !== false && active && f.map((o, i) => (o.tok.entryId || o.tok.name) && i !== store.selection
      ? html`<div class="tok-hint" style=${{ left: o.r.x + 'px', top: o.r.y + 'px', width: o.r.w + 'px', height: o.r.h + 'px' }}></div>` : null)}
    ${item && html`<div class=${cls('sel', 'sel-' + hl)} style=${{ left: item.r.x - 3 + 'px', top: item.r.y - 2 + 'px', width: item.r.w + 6 + 'px', height: item.r.h + 4 + 'px' }}></div>`}
    ${item && active && html`<${Popup} item=${item} entry=${entry} loading=${loading} />`}
    ${active && !f.length && !store.busy && html`<div class="reader-empty">${store.error || t('noText')}</div>`}
    ${active && html`<div class="reader-help">
      <span>${Object.keys(store.pads).some((k) => store.pads[k]) ? t('readerPadHelp') : t('readerHelp')}</span>
      <button class="btn btn-sm" onClick=${(e) => { e.stopPropagation(); setStore({ view: 'dashboard', tool: 'home' }); }}>⌂ ${tb('home')}</button>
      <button class="btn btn-sm" onClick=${(e) => { e.stopPropagation(); call('overlay:close'); }}>✕ ${tb('close')}</button>
    </div>`}
    ${active && html`<div class="pad-pointer"></div>`}
  </div>`;
}
