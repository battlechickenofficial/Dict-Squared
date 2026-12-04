// History: recent searches and looked-up words.
import { html, setStore, call, useState, useEffect, toast } from '../lib.js';
import { t, tb, tt } from '../i18n.js';
import { Btn, Empty, Spinner } from '../components.js';

const ago = (ts) => {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return tt('just now', 'たった今');
  if (s < 3600) return tt(`${Math.floor(s / 60)} min ago`, `${Math.floor(s / 60)}分前`);
  if (s < 86400) return tt(`${Math.floor(s / 3600)} h ago`, `${Math.floor(s / 3600)}時間前`);
  return tt(`${Math.floor(s / 86400)} d ago`, `${Math.floor(s / 86400)}日前`);
};

export function HistoryTool() {
  const [h, setH] = useState(null);
  const load = () => call('history:get').then(setH);
  useEffect(() => { load(); }, []);
  const go = (q) => setStore({ tool: 'dictionary', dictQuery: { q, n: Date.now() } });
  if (!h) return html`<${Spinner} />`;
  return html`<div class="history">
    <div class="hist-cols">
      <section>
        <header class="section-head"><h3>${t('recentWords')}</h3>
          ${h.words.length ? html`<${Btn} small k="clear" onClick=${async () => { await call('history:clear', 'words'); load(); }} />` : null}</header>
        ${h.words.length ? html`<div class="hist-list">${h.words.map((w) => html`<button class="hist-item" onClick=${() => go(w.word)}>
            <span class="jp big">${w.word}</span><span class="jp muted">${w.reading !== w.word ? w.reading : ''}</span>
            <span class="grow"></span>${w.count > 1 ? html`<span class="badge">×${w.count}</span>` : null}<span class="muted small">${ago(w.t)}</span></button>`)}</div>`
          : html`<${Empty} icon="歴">${tt('Nothing yet', 'まだありません')}</${Empty}>`}
      </section>
      <section>
        <header class="section-head"><h3>${t('recentSearches')}</h3>
          ${h.searches.length ? html`<${Btn} small k="clear" onClick=${async () => { await call('history:clear', 'searches'); load(); }} />` : null}</header>
        ${h.searches.length ? html`<div class="hist-list">${h.searches.map((s) => html`<button class="hist-item" onClick=${() => go(s.q)}>
            <span class="jp">${s.q}</span><span class="grow"></span><span class="muted small">${ago(s.t)}</span></button>`)}</div>`
          : html`<${Empty} icon="探">${tt('Nothing yet', 'まだありません')}</${Empty}>`}
      </section>
    </div>
  </div>`;
}
