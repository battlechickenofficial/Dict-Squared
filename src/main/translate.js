'use strict';
// Offline translation with transformers.js (ONNX models, downloaded once into <storage>/models),
// or through the local AI model.
const fs = require('fs');
const path = require('path');
const K = require('./dict/kana');

const ENGINES = {
  opus: {
    name: 'Opus-MT (Helsinki-NLP)',
    size: '≈ 150 MB',
    models: { 'ja-en': 'Xenova/opus-mt-ja-en' },
    note: 'Small and fast. Japanese → English only (English → Japanese uses NLLB or the AI if installed).',
  },
  nllb: {
    name: 'NLLB-200 distilled 600M (Meta)',
    size: '≈ 900 MB',
    models: { 'ja-en': 'Xenova/nllb-200-distilled-600M', 'en-ja': 'Xenova/nllb-200-distilled-600M' },
    note: 'Larger, both directions, better with long sentences.',
  },
};
const NLLB = { ja: 'jpn_Jpan', en: 'eng_Latn' };

class Translator {
  constructor(modelDir, settings, ai) {
    this.dir = modelDir;
    this.settings = settings;
    this.ai = ai;
    this.pipes = new Map();
    this.tf = null;
    this.downloading = null;
  }

  async lib() {
    if (!this.tf) {
      this.tf = await import('@huggingface/transformers');
      this.tf.env.cacheDir = this.dir;
      this.tf.env.localModelPath = this.dir;
      this.tf.env.allowLocalModels = true;
    }
    return this.tf;
  }

  installed(modelId) {
    const d = path.join(this.dir, ...modelId.split('/'));
    return fs.existsSync(path.join(d, 'config.json')) && fs.existsSync(path.join(d, 'onnx'));
  }

  status() {
    const out = {};
    for (const [k, e] of Object.entries(ENGINES)) {
      out[k] = { ...e, installed: Object.values(e.models).every((m) => this.installed(m)) };
    }
    out.ai = { name: 'Local AI model', installed: true, note: 'Uses the model chosen in the AI settings. Slower, but understands slang and context.' };
    return out;
  }

  async pipe(modelId, allowRemote, progress) {
    const key = modelId;
    if (this.pipes.has(key)) return this.pipes.get(key);
    const tf = await this.lib();
    tf.env.allowRemoteModels = !!allowRemote;
    const p = tf.pipeline('translation', modelId, {
      dtype: 'q8',
      cache_dir: this.dir,
      progress_callback: progress,
    });
    this.pipes.set(key, p);
    try { return await p; } catch (e) { this.pipes.delete(key); throw e; } finally { tf.env.allowRemoteModels = false; }
  }

  /** One-time download (the only time this module touches the network). */
  async download(engine, onProgress) {
    const e = ENGINES[engine];
    if (!e) throw new Error('Unknown engine');
    const files = new Map();
    const progress = (p) => {
      if (p.status === 'progress' && p.file) {
        files.set(p.file, { loaded: p.loaded || 0, total: p.total || 0 });
        let l = 0, t = 0;
        for (const f of files.values()) { l += f.loaded; t += f.total; }
        onProgress?.({ engine, loaded: l, total: t, file: p.file });
      }
    };
    for (const m of new Set(Object.values(e.models))) {
      this.pipes.delete(m);
      await this.pipe(m, true, progress);
    }
    onProgress?.({ engine, done: true });
    return this.status();
  }

  /** Stops the translation in progress (the Cancel button). */
  cancel() {
    this.gen = (this.gen || 0) + 1;
    this.abort?.abort();
    return true;
  }

  async translate(text, { from, to, engine } = {}) {
    const src = (text || '').trim();
    if (!src) return { text: '' };
    const gen = this.gen = (this.gen || 0) + 1; // a newer request or Cancel supersedes this one
    const cancelled = () => gen !== this.gen;
    const CANCELLED = Object.assign(new Error('Cancelled'), { cancelled: true });
    from = from || (K.hasJapanese(src) ? 'ja' : 'en');
    to = to || (from === 'ja' ? 'en' : 'ja');
    engine = engine || this.settings.get('translateEngine');
    const dirKey = `${from}-${to}`;
    const st = this.status();
    let use = engine;
    if (use !== 'ai' && !(ENGINES[use]?.models[dirKey] && st[use].installed)) {
      // fall back to whatever can do this direction
      if (ENGINES.nllb.models[dirKey] && st.nllb.installed) use = 'nllb';
      else if (ENGINES.opus.models[dirKey] && st.opus.installed) use = 'opus';
      else if (this.ai && (await this.ai.ready())) use = 'ai';
      else throw new Error(ENGINES[engine]?.models[dirKey]
        ? `The ${ENGINES[engine].name} model isn't downloaded yet. Settings → Translator → Download.`
        : `No installed translator can do ${from} → ${to}. Download NLLB in Settings → Translator, or set up the AI.`);
    }
    const t0 = Date.now();
    if (use === 'ai') {
      this.abort = new AbortController();
      try { return { text: await this.ai.translate(src, to === 'en', this.abort.signal), engine: 'ai', ms: Date.now() - t0 }; }
      catch (e) { if (cancelled()) throw CANCELLED; throw e; }
    }
    const p = await this.pipe(ENGINES[use].models[dirKey], false);
    if (cancelled()) throw CANCELLED;
    // translate line by line: the models are trained on sentences, and game text is line-based
    const parts = src.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const out = [];
    for (const part of parts) {
      const opts = use === 'nllb' ? { src_lang: NLLB[from], tgt_lang: NLLB[to], max_new_tokens: 400 } : { max_new_tokens: 400 };
      const r = await p(part, opts);
      if (cancelled()) throw CANCELLED; // checked between lines: a single line can't be interrupted
      out.push((Array.isArray(r) ? r[0] : r).translation_text);
    }
    return { text: out.join('\n'), engine: use, ms: Date.now() - t0 };
  }
}

module.exports = { Translator, ENGINES };
