// AI: chat with a local model about Japanese (grammar breakdowns, explanations, questions).
import { html, store, setStore, useStore, call, api, toast, cls, useState, useEffect, useRef, patchSettings } from '../lib.js';
import { t, tb, tt } from '../i18n.js';
import { Btn, Area, Spinner, Segmented } from '../components.js';

// conversation survives switching tools
const chat = { messages: [], busy: false, jobId: 0 };
let rerender = () => {};

/** Minimal markdown: headings, bold, lists, code. */
function md(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = esc(text).split('\n');
  let out = '', inList = false;
  for (let l of lines) {
    const li = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if (li) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${inline(li[1])}</li>`; continue; }
    if (inList) { out += '</ul>'; inList = false; }
    const hd = l.match(/^#{1,4}\s+(.*)/);
    if (hd) out += `<h4>${inline(hd[1])}</h4>`;
    else if (l.trim()) out += `<p>${inline(l)}</p>`;
  }
  if (inList) out += '</ul>';
  return out;
}
function inline(s) {
  return s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
}

async function send(text, mode) {
  const v = (text || '').trim();
  if (!v || chat.busy) return;
  chat.messages.push({ role: 'user', content: v, mode });
  chat.messages.push({ role: 'assistant', content: '' });
  chat.busy = true;
  const jobId = ++chat.jobId;
  rerender();
  const idx = chat.messages.length - 1;
  const off = api.onAiChunk((c) => { if (c.jobId === jobId) { chat.messages[idx].content = c.text; rerender(); } });
  try {
    const history = chat.messages.slice(0, -1).map((m) => ({ role: m.role, content: m.content }));
    const full = await call('ai:chat', jobId, history, mode);
    chat.messages[idx].content = full || chat.messages[idx].content || '…';
  } catch (e) {
    chat.messages[idx].content = '⚠ ' + e.message;
    chat.messages[idx].error = true;
  } finally { off(); chat.busy = false; rerender(); }
}

export function AiTool() {
  useStore();
  const s = store.settings;
  const [, force] = useState(0);
  const [text, setText] = useState('');
  const [mode, setMode] = useState('ask');
  const [status, setStatus] = useState(null);
  const lastN = useRef(0);
  const list = useRef();
  rerender = () => force((x) => x + 1);

  useEffect(() => { call('ai:status').then(setStatus); }, [s.aiBackend, s.ollamaUrl, s.openaiUrl]);
  useEffect(() => {
    const r = store.aiRequest;
    // Hand-offs (screen text, translator, dictionary) only fill the composer: you can edit or
    // add a question, then press Enter yourself.
    if (r && r.n !== lastN.current) {
      lastN.current = r.n;
      setText(r.text || '');
      if (r.mode) setMode(r.mode);
      setTimeout(() => {
        const el = document.querySelector('.composer textarea');
        if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); el.scrollTop = el.scrollHeight; }
      }, 60);
    }
  }, [store.aiRequest?.n]);
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; });

  const submit = () => { send(text, mode); setText(''); };
  const offline = status && (!status.online || !status.models.length);
  const modes = [['ask', tb('ask')], ['breakdown', tb('breakdown')], ['explain', tb('explain')], ['translate', tb('translate')]];

  return html`<div class="ai">
    <div class="ai-head">
      <span class="muted small">${t('model')}:</span>
      ${status?.models.length ? html`<select class="input pick" value=${status.models.some((m) => m.id === s.aiModel) ? s.aiModel : status.defaultModel} onChange=${(e) => patchSettings({ aiModel: e.target.value })}>
          ${status.models.map((m) => html`<option value=${m.id}>${m.id}</option>`)}</select>`
        : html`<span class="muted">—</span>`}
      <span class="grow"></span>
      <${Btn} small k="newChat" icon="＋" onClick=${() => { chat.messages = []; rerender(); }} disabled=${chat.busy} />
    </div>
    ${offline && html`<div class="callout">
      <div><b>${status.online ? tt('No model installed', 'モデルがありません') : t('aiOffline')}</b><br />
      <span class="muted small">${s.aiBackend === 'ollama'
        ? tt('DictSquared uses Ollama to run AI models locally. Install it from ollama.com (one time), then pick a model in Settings → AI.', 'AIはOllamaでローカル実行します。ollama.comからインストールし、設定 → AI でモデルを選んでください。')
        : tt('Start your local OpenAI-compatible server (LM Studio, llama.cpp…) and load a model.', 'ローカルサーバー（LM Studio など）を起動してください。')}</span></div>
      <${Btn} k="settings" icon="設" onClick=${() => setStore({ tool: 'settings', settingsSection: 'ai' })} />
    </div>`}
    <div class="chat" ref=${list}>
      ${!chat.messages.length && html`<div class="chat-empty muted">${tt('Paste a line from your game and press Breakdown, or just ask a question.', 'ゲームの文を貼り付けて「文法分解」を押すか、質問してください。')}</div>`}
      ${chat.messages.map((m) => html`<div class=${cls('msg', m.role, m.error && 'error')}>
        ${m.role === 'user' ? html`<div class="msg-mode">${m.mode && m.mode !== 'ask' ? tb(m.mode) : ''}</div><div class="jp">${m.content}</div>`
          : m.content ? html`<div class="md" dangerouslySetInnerHTML=${{ __html: md(m.content) }}></div>` : html`<span class="muted"><${Spinner} small /> ${t('thinking')}</span>`}
        ${m.role === 'assistant' && m.content && !chat.busy ? html`<button class="msg-copy" title=${t('copy')} onClick=${() => { call('sys:copy', m.content); toast(t('copied')); }}>⧉</button>` : null}
      </div>`)}
    </div>
    <div class="composer">
      <${Segmented} value=${mode} onChange=${setMode} options=${modes} />
      <div class="composer-row">
        <${Area} value=${text} rows=${2} placeholder=${t('aiPlaceholder')} onInput=${(e) => setText(e.target.value)}
          onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
        ${chat.busy ? html`<${Btn} kind="danger" k="stop" icon="■" onClick=${() => call('ai:stop', chat.jobId)} />`
          : html`<${Btn} kind="primary" k="send" icon="➤" onClick=${submit} disabled=${!text.trim()} />`}
      </div>
    </div>
  </div>`;
}
