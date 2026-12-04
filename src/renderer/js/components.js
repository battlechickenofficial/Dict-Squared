// Shared controls. Everything here is reachable with arrow keys / D-pad.
import { html, cls, useState, useEffect, useRef, store, patchSettings } from './lib.js';
import { tb, hint, t } from './i18n.js';

export function Btn({ k, label, icon, onClick, kind, small, disabled, title, autofocus, active, children, class: c }) {
  const hn = k ? hint(k) : '';
  return html`<button class=${cls('btn', kind && 'btn-' + kind, small && 'btn-sm', active && 'active', c)} disabled=${disabled}
      title=${title || (k ? t(k) : '')} onClick=${onClick} data-autofocus=${autofocus ? '' : undefined}>
    ${icon && html`<span class="ico">${icon}</span>`}
    ${(k || label) && html`<span class="lbl"><span>${k ? tb(k) : label}</span>${hn && html`<small>${hn}</small>`}</span>`}
    ${children}
  </button>`;
}

export function Toggle({ value, onChange, label, desc }) {
  return html`<button class=${cls('row toggle', value && 'on')} role="switch" aria-checked=${!!value} onClick=${() => onChange(!value)}>
    <span class="row-text"><span>${label}</span>${desc && html`<small>${desc}</small>`}</span>
    <span class="switch"><span class="knob"></span></span>
  </button>`;
}

/** Row of choices; left/right on the D-pad moves between them. */
export function Segmented({ value, options, onChange, label, desc }) {
  return html`<div class="row seg-row">
    ${label && html`<span class="row-text"><span>${label}</span>${desc && html`<small>${desc}</small>`}</span>`}
    <div class="seg">
      ${options.map(([v, l]) => html`<button class=${cls('seg-btn', v === value && 'active')} onClick=${() => onChange(v)}>${l}</button>`)}
    </div>
  </div>`;
}

export function Slider({ value, min, max, step = 1, onChange, label, fmt = (v) => v, desc }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return html`<label class="row slider-row">
    <span class="row-text"><span>${label}</span>${desc && html`<small>${desc}</small>`}</span>
    <input type="range" min=${min} max=${max} step=${step} value=${v}
      onInput=${(e) => setV(Number(e.target.value))} onChange=${(e) => onChange(Number(e.target.value))} />
    <span class="slider-val">${fmt(v)}</span>
  </label>`;
}

export function TextField({ value, onChange, label, placeholder, desc, mono, commitOnBlur = true }) {
  const [v, setV] = useState(value || '');
  useEffect(() => setV(value || ''), [value]);
  return html`<label class="row text-row">
    <span class="row-text"><span>${label}</span>${desc && html`<small>${desc}</small>`}</span>
    <input class=${cls('input', mono && 'mono')} value=${v} placeholder=${placeholder}
      onInput=${(e) => { setV(e.target.value); if (!commitOnBlur) onChange(e.target.value); }}
      onChange=${(e) => commitOnBlur && onChange(e.target.value)}
      onKeyDown=${(e) => { if (e.key === 'Enter') e.target.blur(); }} />
  </label>`;
}

export function ColorField({ value, onChange, label }) {
  return html`<label class="row color-row">
    <span class="row-text"><span>${label}</span></span>
    <input type="color" value=${value} onChange=${(e) => onChange(e.target.value)} />
  </label>`;
}

export function Section({ title, children, actions, id }) {
  return html`<section class="section" id=${id}>
    <header class="section-head"><h3>${title}</h3>${actions}</header>
    <div class="section-body">${children}</div>
  </section>`;
}

/** Word with furigana above the kanji. segs: [[text, ruby], …] from JmdictFurigana. */
export function Furigana({ word, reading, segs, show = true }) {
  if (!show || !reading || word === reading) return html`<span class="jp">${word}</span>`;
  if (segs && segs.length) {
    return html`<span class="jp">${segs.map(([tx, rt]) => (rt ? html`<ruby>${tx}<rt>${rt}</rt></ruby>` : tx))}</span>`;
  }
  return html`<ruby class="jp">${word}<rt>${reading}</rt></ruby>`;
}

export function Badge({ children, kind }) { return html`<span class=${cls('badge', kind && 'badge-' + kind)}>${children}</span>`; }

export function Spinner({ small }) { return html`<span class=${cls('spinner', small && 'spinner-sm')}></span>`; }

export function Progress({ value, label }) {
  return html`<div class="progress"><div class="progress-bar" style=${{ width: `${Math.round((value || 0) * 100)}%` }}></div>${label && html`<span>${label}</span>`}</div>`;
}

export function Empty({ icon = '・', children }) {
  return html`<div class="empty"><div class="empty-ico">${icon}</div><div>${children}</div></div>`;
}

export function Toasts() {
  return html`<div class="toasts">${store.toasts.map((x) => html`<div key=${x.id} class=${cls('toast', 'toast-' + x.kind)}>${x.text}</div>`)}</div>`;
}

/** Binds a settings key to a control. */
export const set = (k) => (v) => patchSettings({ [k]: v });

/** Auto-growing textarea. */
export function Area({ value, onInput, placeholder, rows = 3, refEl, onKeyDown, class: c, readOnly }) {
  const r = useRef();
  useEffect(() => {
    const el = r.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight + 2, 420) + 'px';
  }, [value]);
  return html`<textarea ref=${(el) => { r.current = el; if (refEl) refEl.current = el; }} class=${cls('input area', c)} rows=${rows} value=${value}
    placeholder=${placeholder} readOnly=${readOnly} onInput=${onInput} onKeyDown=${onKeyDown}></textarea>`;
}
