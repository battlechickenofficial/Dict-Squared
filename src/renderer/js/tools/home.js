// Home: the dashboard you see when you open the app.
import { html, store, setStore, useStore, call, useAsync, useState, cls } from '../lib.js';
import { t, tb, tt } from '../i18n.js';
import { Btn, Badge, Spinner } from '../components.js';
import { goTool } from '../dashboard.js';

function Tile({ ico, k, desc, keys, onClick, autofocus }) {
  return html`<button class="tile" onClick=${onClick} data-autofocus=${autofocus ? '' : undefined}>
    <span class="tile-ico">${ico}</span>
    <span class="tile-text"><b>${tb(k)}</b><small>${desc}</small>
      ${keys && html`<span class="tile-keys">${keys.map((x) => x && html`<kbd>${x}</kbd>`)}</span>`}</span>
  </button>`;
}

function StatusRow({ ok, label, detail, onClick }) {
  return html`<button class=${cls('status-row', ok === true ? 'ok' : ok === false ? 'bad' : 'pending')} onClick=${onClick}>
    <span class="dot"></span><span class="status-label">${label}</span><span class="status-detail">${detail}</span>
  </button>`;
}

const padName = (c) => (c || '').replace(/_/g, ' ').replace(/\+/g, ' + ');

export function Home({ mini }) {
  useStore();
  const s = store.settings;
  const [q, setQ] = useState('');
  const info = useAsync(() => call('app:info'), []);
  const ai = useAsync(() => call('ai:status'), [s.aiBackend, s.ollamaUrl, s.openaiUrl]);
  const tr = useAsync(() => call('translate:status'), []);
  const hist = useAsync(() => call('history:get'), []);
  const hk = s.hotkeys, pad = s.controller;
  const padOn = Object.values(store.pads).some(Boolean);
  const deck = (s.kotobaDecks || []).find((d) => d.id === s.kotobaActiveDeck) || (s.kotobaDecks || [])[0];

  const search = () => { if (q.trim()) setStore({ tool: 'dictionary', dictQuery: { q: q.trim(), n: Date.now() } }); };
  const trOk = tr.value && (tr.value[s.translateEngine]?.installed || s.translateEngine === 'ai');

  // stack everything in one column only when the half panel is actually narrow
  const narrow = mini && s.layout.miniAnchor !== 'full' && s.layout.miniWidth < 55;
  return html`<div class=${cls('home', narrow && 'home-mini')}>
    <header class="home-hero">
      <div>
        <h1><span class="jp">辞書</span><sup>2</sup> <span class="hero-sub">DictSquared</span></h1>
        <p class="muted">${t('welcomeSub')}</p>
      </div>
    </header>

    <div class="quick-search">
      <input class="input big" value=${q} placeholder=${t('searchPlaceholder')} onInput=${(e) => setQ(e.target.value)}
        onKeyDown=${(e) => { if (e.key === 'Enter') search(); }} />
      <${Btn} k="search" kind="primary" onClick=${search} />
    </div>

    <div class="tiles">
      <${Tile} ico="読" k="reader" autofocus desc=${tt('Select any word on screen', '画面の単語を選んで調べる')} keys=${[hk.reader, padName(pad.reader)]}
        onClick=${() => goTool('reader')} />
      <${Tile} ico="文" k="screentext" desc=${tt('Grab all text on screen to copy or send', '画面の文字をすべて取得')} keys=${[hk.screenText, padName(pad.screenText)]}
        onClick=${() => call('overlay:mode', 'screenText', { rescan: true })} />
      <${Tile} ico="訳" k="translate" desc=${tt('Offline Japanese ⇄ English', 'オフライン翻訳')} onClick=${() => goTool('translate')} />
      <${Tile} ico="智" k="ai" desc=${tt('Grammar breakdowns and questions', '文法の解説や質問')} onClick=${() => goTool('ai')} />
      <${Tile} ico="歴" k="history" desc=${tt('Words you looked up', '調べた単語')} onClick=${() => goTool('history')} />
      <${Tile} ico="設" k="settings" desc=${tt('Themes, layout, shortcuts…', 'テーマ・配置・ショートカット…')} onClick=${() => goTool('settings')} />
    </div>

    <div class="home-cols">
      <section class="card">
        <h3>${t('status')}</h3>
        ${info.value && html`<${StatusRow} ok=${!info.value.dictError} label=${info.value.dictError ? tt('Dictionary missing', '辞書がありません') : t('dictReady')}
          detail=${info.value.dictError || `${Number(info.value.dictMeta?.entries || 0).toLocaleString()} ${t('entries')}`} onClick=${() => goTool('dictionary')} />`}
        <${StatusRow} ok=${tr.loading ? null : !!trOk} label=${trOk ? t('translatorReady') : t('translatorMissing')}
          detail=${tr.value?.[s.translateEngine]?.name || ''} onClick=${() => setStore({ tool: 'settings', settingsSection: 'translator' })} />
        <${StatusRow} ok=${ai.loading ? null : !!(ai.value?.online && ai.value.models.length)} label=${ai.value?.online && ai.value.models.length ? t('aiReady') : t('aiNotReady')}
          detail=${ai.loading ? '…' : ai.value?.online ? (ai.value.models.some((m) => m.id === s.aiModel) ? s.aiModel : ai.value.defaultModel) : tt('Ollama not running', 'Ollama未起動')} onClick=${() => setStore({ tool: 'settings', settingsSection: 'ai' })} />
        <${StatusRow} ok=${s.kotobaCookie && deck ? true : null} label=${s.kotobaCookie && deck ? t('kotobaReady') : t('kotobaOff')}
          detail=${deck ? deck.name : ''} onClick=${() => setStore({ tool: 'settings', settingsSection: 'kotoba' })} />
        <${StatusRow} ok=${padOn ? true : null} label=${padOn ? t('padConnected') : t('padNone')} detail=${s.controller.enabled ? 'XInput' : t('off')}
          onClick=${() => setStore({ tool: 'settings', settingsSection: 'input' })} />
        ${info.value?.hotkeys.failed.length ? html`<p class="warn">${t('hkFailed')}: ${info.value.hotkeys.failed.map((f) => f.accel).join(', ')}</p>` : null}
      </section>

      <section class="card">
        <h3>${t('recentWords')}</h3>
        ${hist.loading ? html`<${Spinner} small />` : hist.value?.words.length
          ? html`<div class="chips">${hist.value.words.slice(0, 24).map((w) => html`<button class="chip" onClick=${() => setStore({ tool: 'dictionary', dictQuery: { q: w.word, n: Date.now() } })}>
              <span class="jp">${w.word}</span>${w.reading && w.reading !== w.word ? html`<small>${w.reading}</small>` : null}</button>`)}</div>`
          : html`<p class="muted">${tt('Words you look up or add to Kotoba appear here.', '調べた単語がここに表示されます。')}</p>`}
        <h3 class="mt">${t('shortcuts')}</h3>
        <table class="keys">
          <tr><th></th><th>${t('keyboard')}</th><th>${t('controllerShort')}</th></tr>
          <tr><td>${tb('hkDashboard')}</td><td><kbd>${hk.dashboard || '—'}</kbd></td><td><kbd>${padName(pad.dashboard) || '—'}</kbd></td></tr>
          <tr><td>${tb('hkReader')}</td><td><kbd>${hk.reader || '—'}</kbd></td><td><kbd>${padName(pad.reader) || '—'}</kbd></td></tr>
          <tr><td>${tb('hkScreenText')}</td><td><kbd>${hk.screenText || '—'}</kbd></td><td><kbd>${padName(pad.screenText) || '—'}</kbd></td></tr>
        </table>
        <p class="muted small">${t('hideHint')}</p>
      </section>
    </div>
    <p class="muted small center">${t('offlineNote')}</p>
  </div>`;
}
