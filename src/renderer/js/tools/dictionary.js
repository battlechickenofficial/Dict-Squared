// Dictionary: Jisho-style offline search with word cards, kanji, names and example sentences.
import { html, store, setStore, useStore, call, toast, cls, useState, useEffect, useRef, openTool } from '../lib.js';
import { t, tb, tt, hint } from '../i18n.js';
import { Btn, Furigana, Badge, Spinner, Empty } from '../components.js';
import { focusEl } from '../nav.js';
import { RadicalPicker, DrawPad } from './kanji-input.js';

let tagNames = null;
async function tags() { if (!tagNames) tagNames = await call('dict:tags').catch(() => ({})); return tagNames; }

// keep the last search when switching tools
const memo = { q: '', res: null, pad: '' };

function Senses({ e, tagMap, max }) {
  let lastPos = '';
  return html`<ol class="senses">
    ${e.S.slice(0, max || 99).map((s) => {
      const pos = (s.p || []).map((p) => tagMap[p] || p).join(', ');
      const showPos = pos && pos !== lastPos;
      lastPos = pos;
      const info = [...(s.m || []), ...(s.f || []), ...(s.d || [])].map((x) => tagMap[x] || x);
      return html`<li>
        ${showPos && html`<div class="pos">${pos}</div>`}
        <span class="gloss">${s.g.join('; ')}</span>
        ${info.length ? html` <span class="sense-info">${info.join(', ')}</span>` : null}
        ${s.i ? html` <span class="sense-info">${s.i.join('; ')}</span>` : null}
        ${s.x ? html` <span class="sense-xref">→ ${s.x.join(', ')}</span>` : null}
      </li>`;
    })}
  </ol>`;
}

function KLabel({ k }) {
  const h = hint(k);
  return h ? html`<span class="lbl"><span>${tb(k)}</span><small>${h}</small></span>` : html`<span>${tb(k)}</span>`;
}

function KotobaButton({ e }) {
  const s = store.settings;
  const [st, setSt] = useState('idle');
  const ready = s.kotobaCookie && (s.kotobaDecks || []).length;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    setSt('checking');
    call('kotoba:contains', e.word).then((v) => live && setSt(v ? 'in' : 'out'), () => live && setSt('out'));
    return () => { live = false; };
  }, [e.id]);
  if (!ready) return html`<${Btn} small k="kotobaSetup" icon="＋" onClick=${() => setStore({ tool: 'settings', settingsSection: 'kotoba' })} />`;
  const toggle = async () => {
    const was = st === 'in';
    setSt('busy');
    try { const now = await call('kotoba:toggle', e.id, was); setSt(now ? 'in' : 'out'); toast(now ? `＋ ${e.word}` : `− ${e.word}`, 'ok'); }
    catch (err) { setSt(was ? 'in' : 'out'); toast(err.message, 'error', 4000); }
  };
  return html`<${Btn} small kind=${st === 'in' ? 'danger' : 'accent2'} k=${st === 'in' ? 'kotobaRemove' : 'kotobaAdd'}
    icon=${st === 'checking' || st === 'busy' ? html`<${Spinner} small />` : st === 'in' ? '−' : '＋'} disabled=${st === 'checking' || st === 'busy'} onClick=${toggle} />`;
}

function WordCard({ hit, tagMap, autofocus }) {
  const e = hit.entry;
  const s = store.settings;
  const [open, setOpen] = useState(false);
  const [sents, setSents] = useState(null);
  const [kanji, setKanji] = useState(null);
  useEffect(() => {
    if (!open) return;
    if (!sents) call('dict:sentences', e.id, 0).then(setSents, () => setSents([]));
    if (!kanji) Promise.all([...new Set([...e.word].filter((c) => /[㐀-鿿]/.test(c)))].map((c) => call('dict:kanji', c))).then((l) => setKanji(l.filter(Boolean)));
  }, [open]);
  const others = [];
  for (const k of e.K) if (!k.i.includes('sK') && k.t !== e.word) others.push(k.t);
  for (const r of e.R) if (!r.i.includes('sk') && r.t !== e.reading) others.push(r.t);
  return html`<article class=${cls('word-card', open && 'open')}>
    <div class="word-top">
    <button class="word-head" onClick=${() => { setOpen(!open); call('history:addWord', { word: e.word, reading: e.reading, id: e.id }); }} data-autofocus=${autofocus ? '' : undefined}>
      <span class="word-big"><${Furigana} word=${e.word} reading=${e.reading} segs=${e.furigana} show=${e.hasKanji} /></span>
      <span class="word-meta">
        ${!e.hasKanji || true ? html`<span class="word-reading">${e.reading}${s.showRomaji ? ` · ${e.romaji}` : ''}</span>` : null}
        <span class="badges">
          ${e.common && html`<${Badge} kind="common">${tb('common')}</${Badge}>`}
          ${e.jlpt ? html`<${Badge} kind="jlpt">JLPT N${e.jlpt}</${Badge}>` : null}
        </span>
        ${hit.via && hit.reasons.length ? html`<span class="conj">${hit.via} ← ${hit.reasons.join(' › ')}</span>` : null}
      </span>
      <span class="chev">${open ? '▾' : '▸'}</span>
    </button>
    <div class="word-quick"><${KotobaButton} e=${e} /></div>
    </div>
    <${Senses} e=${e} tagMap=${tagMap} max=${open ? 0 : 3} />
    ${!open && e.S.length > 3 ? html`<div class="muted small">+${e.S.length - 3} ${tt('more meanings', 'つの意味')}</div>` : null}
    ${open && html`<div class="word-extra">
      ${others.length ? html`<div class="other-forms"><b>${t('otherForms')}:</b> <span class="jp">${others.join('、')}</span></div>` : null}
      <div class="word-actions">
        <${Btn} small k="copy" icon="⧉" onClick=${() => { call('sys:copy', e.word); toast(t('copied')); }} />
        <${Btn} small k="explain" icon="智" onClick=${() => openTool('ai', { aiRequest: { text: e.word, mode: 'explain', n: Date.now() } })} />
      </div>
      ${kanji?.length ? html`<div class="kanji-mini">${kanji.map((k) => html`<${KanjiCard} k=${k} small />`)}</div>` : null}
      <h4>${t('sentences')}</h4>
      ${sents == null ? html`<${Spinner} small />` : sents.length ? html`<ul class="sentences">${sents.map((x) => html`<${Sentence} s=${x} />`)}</ul>` : html`<p class="muted">—</p>`}
    </div>`}
  </article>`;
}

function Sentence({ s }) {
  const form = s.form;
  let jp = s.jp;
  const i = form ? jp.indexOf(form) : -1;
  return html`<li class="sentence">
    <div class="jp">${i >= 0 ? html`${jp.slice(0, i)}<mark>${form}</mark>${jp.slice(i + form.length)}` : jp}</div>
    <div class="muted">${s.en}</div>
  </li>`;
}

function KanjiCard({ k, small }) {
  return html`<div class=${cls('kanji-card', small && 'small')}>
    <button class="kanji-glyph jp" onClick=${() => setStore({ dictQuery: { q: k.c + ' #kanji', n: Date.now() } })} title=${k.meanings.join(', ')}>${k.c}</button>
    <div class="kanji-info">
      <div class="kanji-mean">${k.meanings.slice(0, 5).join(', ')}</div>
      ${k.on.length ? html`<div><span class="tag">音</span> <span class="jp">${k.on.join('、')}</span></div>` : null}
      ${k.kun.length ? html`<div><span class="tag">訓</span> <span class="jp">${k.kun.slice(0, 8).join('、')}</span></div>` : null}
      <div class="muted small">${k.strokes} ${t('strokes')}${k.grade ? ` · ${t('grade')} ${k.grade}` : ''}${k.jlpt ? ` · N${k.jlpt}` : ''}${k.freq ? ` · #${k.freq}` : ''}</div>
    </div>
  </div>`;
}

export function DictionaryTool() {
  useStore();
  const [q, setQ] = useState(memo.q);
  const [res, setRes] = useState(memo.res);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [tagMap, setTagMap] = useState(tagNames || {});
  const [tokens, setTokens] = useState(null);
  const inp = useRef();
  const lastN = useRef(0);
  const [pad, setPadState] = useState(memo.pad); // '' | 'radicals' | 'draw'
  const setPad = (v) => { const nv = pad === v ? '' : v; setPadState(nv); memo.pad = nv; };
  // like Jisho: picking a kanji adds it to the search box (at the cursor), you search when ready
  const insert = (c) => {
    const el = inp.current;
    const cur = el && document.activeElement === el ? el.selectionStart : q.length;
    const nq = q.slice(0, cur) + c + q.slice(cur);
    setQ(nq); memo.q = nq;
    requestAnimationFrame(() => { if (el) el.setSelectionRange(cur + c.length, cur + c.length); });
  };

  useEffect(() => { tags().then(setTagMap); }, []);

  const run = async (query, { focusResults } = {}) => {
    const text = (query ?? q).trim();
    if (!text) return;
    setQ(text); memo.q = text;
    setLoading(true); setErr('');
    try {
      const r = await call('dict:search', text);
      setRes(r); memo.res = r;
      // long Japanese text: offer the individual words
      if (/[぀-ヿ㐀-鿿]/.test(text) && text.length > 4) {
        const toks = (await call('dict:tokenize', text)).filter((x) => x.entryId || x.name);
        setTokens(toks.length > 1 ? toks : null);
      } else setTokens(null);
      if (focusResults) setTimeout(() => focusEl(document.querySelector('.results [data-autofocus]') || document.querySelector('.results button')), 30);
    } catch (e) { setErr(e.message); setRes(null); }
    finally { setLoading(false); }
  };

  // searches handed over from the reader / other tools
  useEffect(() => {
    const dq = store.dictQuery;
    if (dq && dq.n !== lastN.current) { lastN.current = dq.n; run(dq.q, { focusResults: true }); }
  }, [store.dictQuery?.n]);

  const more = async () => {
    const r = await call('dict:search', res.query, { offset: res.words.length });
    const merged = { ...res, words: [...res.words, ...r.words], hasMore: r.hasMore };
    setRes(merged); memo.res = merged;
  };

  return html`<div class="dict">
    <div class="searchbar">
      <input ref=${inp} class="input big" value=${q} placeholder=${t('searchPlaceholder')} data-autofocus=${!store.dictQuery ? '' : undefined}
        onInput=${(e) => setQ(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') run(); }} />
      <${Btn} k="search" kind="primary" onClick=${() => run()} />
      <${Btn} icon="✕" title=${t('clear')} onClick=${() => { setQ(''); setRes(null); setTokens(null); memo.q = ''; memo.res = null; inp.current?.focus(); }} />
    </div>
    <div class="kanji-input-bar">
      <button class=${cls('btn btn-sm', pad === 'radicals' && 'btn-on')} onClick=${() => setPad('radicals')} aria-pressed=${pad === 'radicals'}>
        <span class="jp">部</span> <${KLabel} k="radicals" /></button>
      <button class=${cls('btn btn-sm', pad === 'draw' && 'btn-on')} onClick=${() => setPad('draw')} aria-pressed=${pad === 'draw'}>
        <span>✎</span> <${KLabel} k="handwriting" /></button>
    </div>
    ${pad === 'radicals' && html`<${RadicalPicker} onPick=${insert} />`}
    ${pad === 'draw' && html`<${DrawPad} onPick=${insert} />`}
    ${tokens && html`<div class="token-chips"><span class="muted small">${t('wordsInText')}:</span>
      ${tokens.map((x) => html`<button class="chip" onClick=${() => run(x.surface)}><span class="jp">${x.surface}</span></button>`)}</div>`}
    ${err && html`<p class="warn">${err}</p>`}
    <div class="results">
      ${loading && !res ? html`<div class="center"><${Spinner} /></div>` : null}
      ${res && html`
        ${res.note ? html`<p class="note">${res.note}</p>` : null}
        ${res.interpretedAs ? html`<p class="note">${tt('Searched as', '検索した読み')} <span class="jp">${res.interpretedAs}</span></p>` : null}
        ${!res.words.length && !res.kanji?.length && !res.names?.length && !res.sentences?.length ? html`<${Empty} icon="無">${t('noResults')}</${Empty}>` : null}
        ${res.words.length ? html`<h3 class="res-head">${t('words')} <span class="muted small">${res.totalWords} ${t('results')}</span></h3>` : null}
        ${res.words.map((w, i) => html`<${WordCard} key=${w.entry.id} hit=${w} tagMap=${tagMap} autofocus=${i === 0} />`)}
        ${res.hasMore ? html`<${Btn} k="loadMore" onClick=${more} />` : null}
        ${res.kanji?.length ? html`<h3 class="res-head">${t('kanji')}</h3><div class="kanji-grid">${res.kanji.map((k) => html`<${KanjiCard} k=${k} />`)}</div>` : null}
        ${res.names?.length ? html`<h3 class="res-head">${t('names')}</h3><div class="names">${res.names.map((n) => html`<div class="name-row">
            <span class="jp">${(n.kanji[0] || n.readings[0])}</span> <span class="muted jp">${n.kanji.length ? n.readings.join('、') : ''}</span>
            <span>${n.trans.slice(0, 3).join('; ')}</span> <span class="muted small">${n.types.join(', ')}</span></div>`)}</div>` : null}
        ${res.sentences?.length ? html`<h3 class="res-head">${t('sentences')}</h3><ul class="sentences">${res.sentences.map((x) => html`<${Sentence} s=${x} />`)}</ul>` : null}
      `}
      ${!res && !loading && !err ? html`<${Empty} icon="辞">${tt('Search in Japanese, romaji or English. Conjugated words work too (食べなかった). Tags: #common #n5 #verb … Wildcards: 食* *物', '日本語・ローマ字・英語で検索できます。活用形もOK（食べなかった）。タグ：#common #n5 #verb … ワイルドカード：食* *物')}</${Empty}>` : null}
    </div>
  </div>`;
}
