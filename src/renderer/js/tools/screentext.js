// Screen text: all text on screen in an editable box, with buttons to copy it or send it on.
import { html, store, setStore, useStore, call, toast, useState, useEffect, useRef, openTool, patchSettings } from '../lib.js';
import { t, tb, tt } from '../i18n.js';
import { Btn, Toggle } from '../components.js';

const memo = { text: '' };

export function ScreenTextTool({ mini }) {
  useStore();
  const s = store.settings;
  const [text, setText] = useState(memo.text || store.reader?.text || '');
  const area = useRef();
  const lastN = useRef(0);

  useEffect(() => {
    const st = store.screenText;
    if (st && st.n !== lastN.current) { lastN.current = st.n; setText(st.text); memo.text = st.text; }
  }, [store.screenText?.n]);

  /** The selected part, or everything. */
  const chosen = () => {
    const el = area.current;
    if (el && el.selectionEnd > el.selectionStart) return el.value.slice(el.selectionStart, el.selectionEnd);
    return text;
  };

  const rejoin = async (join) => {
    await patchSettings({ readerJoinLines: join });
    const tx = await call('reader:text', join);
    setText(tx); memo.text = tx;
  };

  return html`<div class="screentext">
    <p class="muted small">${t('screenTextHelp')}</p>
    <textarea ref=${area} class="input area big-area jp" value=${text} data-autofocus
      onInput=${(e) => { setText(e.target.value); memo.text = e.target.value; }}
      placeholder=${tt('Nothing read yet — press Rescan.', 'まだ読み取っていません — 再読込を押してください。')}></textarea>
    <div class="row-actions wrap">
      <${Btn} kind="primary" k="copy" icon="⧉" onClick=${() => { call('sys:copy', chosen()); toast(t('copied')); }} />
      <${Btn} k="toAI" icon="智" onClick=${() => openTool('ai', { aiRequest: { text: chosen(), mode: 'breakdown', n: Date.now() } })} disabled=${!text.trim()} />
      <${Btn} k="toTranslate" icon="訳" onClick=${() => openTool('translate', { translateText: { text: chosen(), n: Date.now() } })} disabled=${!text.trim()} />
      <${Btn} k="toDict" icon="辞" onClick=${() => openTool('dictionary', { dictQuery: { q: chosen().trim().slice(0, 80), n: Date.now() } })} disabled=${!text.trim()} />
    </div>
    <div class="row-actions wrap">
      <${Btn} k="rescan" icon="⟳" onClick=${() => call('overlay:mode', 'screenText', { rescan: true })} />
      <${Btn} k="openReader" icon="読" onClick=${() => (mini ? setStore({ view: 'reader' }) : call('overlay:mode', 'reader', { rescan: false }))} disabled=${!store.reader?.lines?.length} />
      <span class="grow"></span>
      <div class="inline-toggle"><${Toggle} value=${s.readerJoinLines} onChange=${rejoin} label=${tb('joinLines')} /></div>
    </div>
  </div>`;
}
