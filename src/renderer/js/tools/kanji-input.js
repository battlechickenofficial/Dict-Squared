// Kanji input panels for the dictionary: search by radicals (works like Jisho's) and by drawing.
// Both run locally: radicals come from RADKFILEX in dict.db, drawings are recognised in the main
// process (src/main/handwriting.js).
import { html, call, cls, useState, useEffect, useRef, useMemo, store } from '../lib.js';
import { t, tb } from '../i18n.js';
import { Btn, Spinner } from '../components.js';

let radicalCache = null;

/** Groups [[c, strokes], …] (or radicals) into runs by stroke count. */
function byStrokes(list, strokesOf) {
  const out = [];
  for (const x of list) {
    const n = strokesOf(x);
    if (!out.length || out[out.length - 1].n !== n) out.push({ n, items: [] });
    out[out.length - 1].items.push(x);
  }
  return out;
}

const SHOW_MAX = 400; // results shown at once; more parts narrow it down

export function RadicalPicker({ onPick }) {
  const [rads, setRads] = useState(radicalCache);
  const [sel, setSel] = useState([]);
  const [res, setRes] = useState({ results: [], valid: null });
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!radicalCache) call('dict:radicals').then((r) => { radicalCache = r; setRads(r); }, (e) => setErr(e.message));
  }, []);
  useEffect(() => {
    let live = true;
    call('dict:radicalSearch', sel).then((r) => live && setRes(r), (e) => live && setErr(e.message));
    return () => { live = false; };
  }, [sel.join('')]);

  const valid = useMemo(() => (res.valid ? new Set(res.valid) : null), [res]);
  const toggle = (r) => setSel(sel.includes(r) ? sel.filter((x) => x !== r) : [...sel, r]);
  const groups = useMemo(() => (rads ? byStrokes(rads, (r) => r.strokes) : []), [rads]);
  const shown = res.results.slice(0, SHOW_MAX);

  if (err) return html`<p class="warn">${err}</p>`;
  if (!rads) return html`<div class="center"><${Spinner} /></div>`;
  return html`<div class="radpick">
    <div class="radpick-results">
      ${!sel.length ? html`<p class="muted small">${t('radicalHelp')}</p>`
        : !res.results.length ? html`<p class="muted small">${t('noRadicalMatch')}</p>`
        : html`<div class="rad-row">${byStrokes(shown, (x) => x[1]).map((g) => html`
            <span class="stroke-no">${g.n}</span>
            ${g.items.map(([c]) => html`<button class="rad-kanji jp" onClick=${() => onPick(c)} title=${c}>${c}</button>`)}`)}
            ${res.results.length > SHOW_MAX ? html`<span class="muted small">+${res.results.length - SHOW_MAX}</span>` : null}
          </div>`}
    </div>
    <div class="radpick-bar">
      <span class="muted small">${sel.length ? `${res.results.length} ${t('results')}` : ''}</span>
      <span class="grow"></span>
      <${Btn} small k="resetRadicals" icon="↺" onClick=${() => setSel([])} disabled=${!sel.length} />
    </div>
    <div class="rad-row rad-grid">
      ${groups.map((g) => html`<span class="stroke-no">${g.n}</span>
        ${g.items.map((r) => {
          const on = sel.includes(r.r);
          const off = !on && valid && !valid.has(r.r);
          return html`<button class=${cls('rad jp', on && 'on', off && 'off')} disabled=${off} onClick=${() => toggle(r.r)} title=${r.r}>${r.disp}</button>`;
        })}`)}
    </div>
  </div>`;
}

export function DrawPad({ onPick }) {
  const cv = useRef();
  const strokes = useRef([]);
  const cur = useRef(null);
  const [cands, setCands] = useState([]);
  const [count, setCount] = useState(0);
  const [err, setErr] = useState('');
  const [avail, setAvail] = useState(true);
  const seq = useRef(0);

  useEffect(() => { call('hw:available').then(setAvail, () => setAvail(false)); }, []);

  const colors = () => {
    const st = getComputedStyle(document.body);
    return { ink: st.getPropertyValue('--fg').trim() || '#fff', guide: st.getPropertyValue('--border').trim() || '#444', last: st.getPropertyValue('--accent').trim() || '#7af' };
  };

  const redraw = () => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const col = colors();
    // guide: a dashed cross, like squared practice paper
    g.save();
    g.strokeStyle = col.guide; g.lineWidth = 1; g.setLineDash([6, 6]);
    g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    g.restore();
    g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Math.max(4, w / 45);
    const all = cur.current ? [...strokes.current, cur.current] : strokes.current;
    all.forEach((s, i) => {
      g.strokeStyle = i === all.length - 1 ? col.last : col.ink;
      g.beginPath();
      s.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y)));
      if (s.length === 1) g.lineTo(s[0][0] + 0.1, s[0][1] + 0.1);
      g.stroke();
    });
  };

  useEffect(() => {
    redraw();
    const ro = new ResizeObserver(redraw);
    ro.observe(cv.current);
    return () => ro.disconnect();
  }, []);

  const recognize = async () => {
    setCount(strokes.current.length);
    if (!strokes.current.length) { setCands([]); return; }
    const id = ++seq.current;
    try {
      const r = await call('hw:recognize', strokes.current);
      if (id === seq.current) { setCands(r); setErr(''); }
    } catch (e) { if (id === seq.current) setErr(e.message); }
  };

  const pos = (e) => { const r = cv.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    cv.current.setPointerCapture(e.pointerId);
    cur.current = [pos(e)];
    redraw();
  };
  const move = (e) => {
    if (!cur.current) return;
    const p = pos(e), last = cur.current[cur.current.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 2) { cur.current.push(p); redraw(); }
  };
  const up = () => {
    if (!cur.current) return;
    strokes.current.push(cur.current);
    cur.current = null;
    redraw();
    recognize(); // live, after every stroke (like Jisho)
  };
  const undo = () => { strokes.current.pop(); redraw(); recognize(); };
  const clear = () => { strokes.current = []; redraw(); recognize(); };

  // Backspace / Ctrl+Z undo, Delete clears, while the pad has focus
  const onKey = (e) => {
    if (e.key === 'Backspace' || (e.key === 'z' && e.ctrlKey)) { e.preventDefault(); undo(); }
    else if (e.key === 'Delete') { e.preventDefault(); clear(); }
  };

  return html`<div class="drawpad">
    ${!avail && html`<p class="warn">${t('handwritingMissing')}</p>`}
    <div class="drawpad-main">
      <canvas ref=${cv} class="draw-canvas" tabindex="0" onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} onKeyDown=${onKey}></canvas>
      <div class="draw-side">
        <div class="draw-cands">
          ${cands.length ? cands.map((c, i) => html`<button class=${cls('rad-kanji jp', i === 0 && 'best')} onClick=${() => { onPick(c); clear(); }}>${c}</button>`)
            : html`<p class="muted small">${t('drawHelp')}</p>`}
        </div>
        ${err && html`<p class="warn small">${err}</p>`}
        <div class="row-actions">
          <span class="muted small">${count ? `${count} ${store.settings?.uiLanguage === 'en' ? (count === 1 ? 'stroke' : 'strokes') : '画'}` : ''}</span>
          <span class="grow"></span>
          <${Btn} small k="undoStroke" icon="↶" onClick=${undo} disabled=${!count} />
          <${Btn} small k="clear" icon="✕" onClick=${clear} disabled=${!count} />
        </div>
      </div>
    </div>
  </div>`;
}
