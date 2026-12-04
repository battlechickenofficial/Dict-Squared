'use strict';
// Local AI through Ollama (default) or any OpenAI-compatible local server (LM Studio, llama.cpp
// server, KoboldCpp …). Everything stays on this PC.
const K = require('./dict/kana');

const THINK = /<think>[\s\S]*?(<\/think>|$)/g;
// Some models wrap Japanese in LaTeX ($\text{食べる}$); the chat shows plain text, so unwrap it.
const unlatex = (s) => s
  .replace(/\$([^$\n]*?\\(?:text|mathrm)\{[^$\n]*?)\$/g, (m, inner) => inner
    .replace(/\\(?:text|mathrm)\{([^}]*)\}/g, '$1')
    .replace(/\\(?:rightarrow|to)\b/g, '→')
    .replace(/\s*\+\s*/g, ' + ')
    .trim());
const clean = (s) => unlatex(s.replace(THINK, '').replace(/^\s+/, ''));

// With no model chosen, prefer a general-purpose chat model over custom/vision/embedding ones.
const PREFERRED = [/^gemma\d/i, /^qwen\d/i, /^llama\d/i, /^mistral/i, /^phi\d/i, /gemma|qwen|llama/i];
function pickDefault(models) {
  const usable = models.filter((m) => !/embed|llava|vision|whisper/i.test(m.id));
  for (const re of PREFERRED) { const hit = usable.find((m) => re.test(m.id)); if (hit) return hit.id; }
  return (usable[0] || models[0])?.id || '';
}

const RECOMMENDED = [
  { id: 'gemma3:4b', size: '3.3 GB', note: 'Good Japanese, runs on most GPUs' },
  { id: 'qwen3:4b', size: '2.5 GB', note: 'Fast, strong grammar explanations' },
  { id: 'qwen3:8b', size: '5.2 GB', note: 'Better quality, needs ~8 GB VRAM' },
  { id: 'gemma3:12b', size: '8.1 GB', note: 'Best quality here, needs a strong GPU' },
];

class AI {
  constructor(settings, getDict) {
    this.settings = settings;
    this.getDict = getDict;
    this.jobs = new Map();
    this.caps = new Map();
  }

  get backend() { return this.settings.get('aiBackend'); }
  base() { return (this.backend === 'openai' ? this.settings.get('openaiUrl') : this.settings.get('ollamaUrl')).replace(/\/+$/, ''); }

  async fetchJson(url, opts = {}, timeout = 4000) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeout);
    if (opts.signal) { // an outside cancel (e.g. the translator's Cancel button) also aborts
      if (opts.signal.aborted) ac.abort();
      else opts.signal.addEventListener('abort', () => ac.abort(), { once: true });
    }
    try {
      const r = await fetch(url, { ...opts, signal: ac.signal });
      if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(() => '')}`.trim());
      return await r.json();
    } finally { clearTimeout(t); }
  }

  /** Is the server running, and which models does it have? */
  async status() {
    try {
      if (this.backend === 'openai') {
        const j = await this.fetchJson(this.base() + '/models');
        const models = (j.data || []).map((m) => ({ id: m.id }));
        return { online: true, models, defaultModel: pickDefault(models), recommended: [] };
      }
      const j = await this.fetchJson(this.base() + '/api/tags');
      const models = (j.models || []).map((m) => ({ id: m.name, size: m.size, family: m.details?.family, params: m.details?.parameter_size }));
      return { online: true, models, defaultModel: pickDefault(models), recommended: RECOMMENDED };
    } catch (e) {
      return { online: false, error: e.message, models: [], recommended: this.backend === 'ollama' ? RECOMMENDED : [] };
    }
  }

  async model() {
    const m = this.settings.get('aiModel');
    const st = await this.status();
    if (m && (!st.online || st.models.some((x) => x.id === m))) return m;
    return st.defaultModel || '';
  }

  async ready() {
    const st = await this.status();
    return st.online && st.models.length > 0;
  }

  async capabilities(model) {
    if (this.backend !== 'ollama') return [];
    if (this.caps.has(model)) return this.caps.get(model);
    try {
      const j = await this.fetchJson(this.base() + '/api/show', { method: 'POST', body: JSON.stringify({ model }) });
      this.caps.set(model, j.capabilities || []);
    } catch { this.caps.set(model, []); }
    return this.caps.get(model);
  }

  systemPrompt() {
    const s = this.settings.all();
    const lang = s.aiAnswerLanguage === 'ja' ? 'Answer in natural, simple Japanese.' : 'Answer in English, but always quote the Japanese words.';
    const len = { short: 'Keep the whole answer short: at most about 80 words.', medium: 'Keep the answer concise: at most about 200 words.', long: 'You may answer in detail, but stay under about 500 words.' }[s.aiAnswerLength] || '';
    return [s.aiSystemPrompt.trim(), lang, len].filter(Boolean).join('\n\n');
  }

  dictionaryHints(text) {
    const d = this.getDict();
    if (!d || !this.settings.get('aiUseDictionary') || !K.hasJapanese(text)) return '';
    let sb = '';
    let n = 0;
    const seen = new Set();
    for (const tok of d.tokenize(text.slice(0, 600))) {
      if (n >= 30 || !tok.entryId || seen.has(tok.entryId)) continue;
      seen.add(tok.entryId);
      const e = d.entry(tok.entryId);
      if (!e) continue;
      const gloss = e.S.slice(0, 2).map((s) => s.g.slice(0, 3).join(', ')).join('; ');
      const pos = (e.S[0]?.p || []).slice(0, 2).join(',');
      sb += `- ${tok.surface}${tok.base !== tok.surface ? ` (dictionary form ${tok.base})` : ''}: ${e.word} 【${e.reading}】 [${pos}] ${gloss}\n`;
      n++;
    }
    return sb ? `\n\nDictionary entries (JMdict) for words in the text, use them for accuracy:\n${sb}` : '';
  }

  /** Builds the user message for a quick action. */
  prompt(mode, text) {
    const hints = this.dictionaryHints(text);
    switch (mode) {
      case 'breakdown':
        return 'Break down this Japanese text for a learner.\n1) Split it into words/chunks. For each: the word, reading (hiragana), dictionary form, part of speech, meaning.\n' +
          `2) Explain every conjugation, particle and grammar pattern used.\n3) Give a natural English translation.\n\nText: 「${text}」${hints}`;
      case 'explain':
        return `Explain the Japanese word or expression 「${text}」: reading, meanings, nuance, register (casual/polite/etc.), how it is typically used, and give 3 short example sentences with readings and translations.${hints}`;
      case 'translate':
        return K.hasJapanese(text)
          ? `Translate this Japanese into English. First a literal word-by-word translation, then a natural one.\n\n「${text}」${hints}`
          : `Translate this into natural Japanese (with readings in brackets for kanji):\n\n${text}`;
      default:
        return text + hints;
    }
  }

  /**
   * Streams a chat reply. messages: [{role:'user'|'assistant', content}] (last one is the new user turn, raw).
   * onChunk(fullTextSoFar) is called as tokens arrive.
   */
  async chat(jobId, messages, mode, onChunk) {
    const model = await this.model();
    if (!model) throw new Error(this.backend === 'ollama'
      ? 'No AI model installed. Settings → AI → pick a model to download (Ollama must be running).'
      : 'No model loaded in your local server.');
    const msgs = messages.map((m) => ({ role: m.role, content: m.content }));
    const last = msgs[msgs.length - 1];
    if (last && last.role === 'user') last.content = this.prompt(mode, last.content);
    msgs.unshift({ role: 'system', content: this.systemPrompt() });
    const ac = new AbortController();
    this.jobs.set(jobId, ac);
    let full = '';
    const cap = { short: 900, medium: 2000, long: 5000 }[this.settings.get('aiAnswerLength')] || 0;
    try {
      const s = this.settings.all();
      let res;
      if (this.backend === 'openai') {
        res = await fetch(this.base() + '/chat/completions', {
          method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, messages: msgs, stream: true, temperature: s.aiTemperature }),
        });
      } else {
        const body = { model, messages: msgs, stream: true, keep_alive: s.aiKeepAlive, options: { temperature: s.aiTemperature } };
        if ((await this.capabilities(model)).includes('thinking')) body.think = !!s.aiThink;
        res = await fetch(this.base() + '/api/chat', { method: 'POST', signal: ac.signal, body: JSON.stringify(body) });
      }
      if (!res.ok) throw new Error(`AI server error ${res.status}: ${await res.text().catch(() => '')}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          let line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          let piece = '';
          if (this.backend === 'openai') {
            if (!line.startsWith('data:')) continue;
            line = line.slice(5).trim();
            if (line === '[DONE]') continue;
            try { piece = JSON.parse(line).choices?.[0]?.delta?.content || ''; } catch {}
          } else {
            try {
              const j = JSON.parse(line);
              if (j.error) throw new Error(j.error);
              piece = j.message?.content || '';
            } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
          }
          if (piece) {
            full += piece;
            onChunk(clean(full));
            if (cap && clean(full).length > cap) { ac.abort(); full = clean(full).trimEnd() + ' …'; onChunk(full); return full; }
          }
        }
      }
      return clean(full);
    } catch (e) {
      if (ac.signal.aborted) return clean(full);
      throw e;
    } finally { this.jobs.delete(jobId); }
  }

  stop(jobId) { this.jobs.get(jobId)?.abort(); }

  /** Single answer, no streaming (used by the translator). */
  async translate(text, toEnglish, signal) {
    const model = await this.model();
    if (!model) throw new Error('No AI model available');
    const hints = toEnglish ? this.dictionaryHints(text) : '';
    const prompt = toEnglish
      ? 'Translate this Japanese line from a video game / anime into natural English. It is usually casual spoken dialogue. ' +
        'The text was read from the screen with OCR, so a word may be slightly misread; if a word doesn\'t exist, use the closest real word that fits. ' +
        `Keep honorifics like senpai. Output only the English translation.\n\n「${text}」${hints}`
      : `Translate the following into natural Japanese. Output only the translation.\n\n${text}`;
    const msgs = [{ role: 'system', content: 'You are an expert translator of Japanese video games and anime, faithful to meaning and tone.' }, { role: 'user', content: prompt }];
    if (this.backend === 'openai') {
      const j = await this.fetchJson(this.base() + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages: msgs, temperature: 0.2 }), signal }, 120000);
      return clean(j.choices?.[0]?.message?.content || '');
    }
    const body = { model, messages: msgs, stream: false, keep_alive: this.settings.get('aiKeepAlive'), options: { temperature: 0.2 } };
    if ((await this.capabilities(model)).includes('thinking')) body.think = false;
    const j = await this.fetchJson(this.base() + '/api/chat', { method: 'POST', body: JSON.stringify(body), signal }, 120000);
    return clean(j.message?.content || '');
  }

  /** Downloads an Ollama model (one-time setup). */
  async pull(model, onProgress) {
    const res = await fetch(this.base() + '/api/pull', { method: 'POST', body: JSON.stringify({ model, stream: true }) });
    if (!res.ok) throw new Error(`Ollama error ${res.status}`);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try {
          const j = JSON.parse(line);
          if (j.error) throw new Error(j.error);
          onProgress?.({ model, status: j.status, loaded: j.completed || 0, total: j.total || 0 });
        } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
      }
    }
    onProgress?.({ model, done: true });
    this.caps.delete(model);
  }
}

module.exports = { AI, RECOMMENDED };
