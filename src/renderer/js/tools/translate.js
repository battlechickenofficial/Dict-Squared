// Translate: offline Japanese ⇄ English.
import { html, store, setStore, useStore, call, api, toast, cls, useState, useEffect, useRef, openTool, fmtBytes, patchSettings } from '../lib.js';
import { t, tb, tt } from '../i18n.js';
import { Btn, Area, Spinner, Progress, Segmented } from '../components.js';

const memo = { src: '', out: '', dir: 'auto' };

export function TranslateTool() {
  useStore();
  const s = store.settings;
  const [src, setSrc] = useState(memo.src);
  const [out, setOut] = useState(memo.out);
  const [dir, setDir] = useState(memo.dir);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState(null);
  const [dl, setDl] = useState(null);
  const lastN = useRef(0);
  const timer = useRef();
  const reqId = useRef(0);

  useEffect(() => { call('translate:status').then(setInfo); return api.onTranslateProgress((p) => setDl(p.done ? null : p)); }, []);

  const run = async (text = src) => {
    const v = text.trim();
    if (!v) { setOut(''); return; }
    const id = ++reqId.current;
    setBusy(true); setErr('');
    try {
      const opts = dir === 'auto' ? {} : { from: dir.split('-')[0], to: dir.split('-')[1] };
      const r = await call('translate:run', v, opts);
      if (id !== reqId.current) return;
      setOut(r.text); memo.out = r.text;
    } catch (e) { if (id === reqId.current && !/^Cancelled/.test(e.message)) setErr(e.message); }
    finally { if (id === reqId.current) setBusy(false); }
  };

  const cancel = () => {
    reqId.current++;              // ignore whatever the cancelled request returns
    clearTimeout(timer.current);
    setBusy(false);
    call('translate:cancel');
  };

  useEffect(() => {
    const tr = store.translateText;
    if (tr && tr.n !== lastN.current) { lastN.current = tr.n; setSrc(tr.text); memo.src = tr.text; run(tr.text); }
  }, [store.translateText?.n]);

  const onInput = (e) => {
    setSrc(e.target.value); memo.src = e.target.value;
    if (s.translateAuto && s.translateEngine !== 'ai') { clearTimeout(timer.current); timer.current = setTimeout(() => run(e.target.value), 600); }
  };

  const download = async (engine) => {
    setDl({ engine, loaded: 0, total: 0 });
    try { setInfo(await call('translate:download', engine)); toast(tt('Translator installed', '翻訳モデルをインストールしました'), 'ok'); }
    catch (e) { toast(e.message, 'error', 5000); }
    finally { setDl(null); }
  };

  const eng = info?.[s.translateEngine];
  return html`<div class="translate">
    <div class="tr-bar">
      <${Segmented} value=${dir} onChange=${(v) => { setDir(v); memo.dir = v; }} options=${[['auto', tb('auto')], ['ja-en', '日 → EN'], ['en-ja', 'EN → 日']]} />
      <${Segmented} value=${s.translateEngine} onChange=${(v) => patchSettings({ translateEngine: v })}
        options=${[['opus', 'Opus-MT'], ['nllb', 'NLLB'], ['ai', 'AI']]} />
    </div>
    ${eng && !eng.installed && s.translateEngine !== 'ai' ? html`<div class="callout">
      <div><b>${eng.name}</b> — ${t('notInstalled')} (${eng.size})<br /><span class="muted small">${eng.note}</span></div>
      ${dl ? html`<${Progress} value=${dl.total ? dl.loaded / dl.total : 0} label=${dl.total ? `${fmtBytes(dl.loaded)} / ${fmtBytes(dl.total)}` : t('downloading')} />`
        : html`<${Btn} kind="primary" k="download" icon="↓" onClick=${() => download(s.translateEngine)} />`}
    </div>` : null}
    <label class="field-label">${t('sourceText')}</label>
    <${Area} value=${src} onInput=${onInput} rows=${4} placeholder=${tt('Type or paste Japanese or English…', '日本語か英語を入力・貼り付け…')}
      onKeyDown=${(e) => { if (e.key === 'Enter' && e.ctrlKey) run(); }} />
    <div class="row-actions">
      <${Btn} kind="primary" k="translate" icon="訳" onClick=${() => run()} disabled=${busy} />
      <${Btn} k="swap" icon="⇅" onClick=${() => { setSrc(out); memo.src = out; setOut(''); run(out); }} disabled=${!out} />
      <${Btn} k="clear" icon="✕" onClick=${() => { setSrc(''); setOut(''); memo.src = memo.out = ''; }} />
      ${busy && html`<span class="muted"><${Spinner} small /> ${t('translating')}</span>
        <${Btn} kind="danger" k="cancel" icon="■" onClick=${cancel} />`}
    </div>
    <label class="field-label">${t('result')}</label>
    <div class=${cls('tr-out', !out && 'empty-out')}>${err ? html`<span class="warn">${err}</span>` : out || html`<span class="muted">…</span>`}</div>
    <div class="row-actions">
      <${Btn} k="copy" icon="⧉" disabled=${!out} onClick=${() => { call('sys:copy', out); toast(t('copied')); }} />
      <${Btn} k="toAI" icon="智" disabled=${!src.trim()} onClick=${() => openTool('ai', { aiRequest: { text: src, mode: 'breakdown', n: Date.now() } })} />
      <${Btn} k="toDict" icon="辞" disabled=${!src.trim()} onClick=${() => openTool('dictionary', { dictQuery: { q: src.trim().slice(0, 60), n: Date.now() } })} />
    </div>
  </div>`;
}
