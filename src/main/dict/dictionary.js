'use strict';
// Offline Jisho-style search over JMdict / JMnedict / KANJIDIC2 / Tatoeba (ported from Below Dict 2.0).
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const K = require('./kana');
const { deinflect, posMatches, VS } = require('./deinflect');

const FRIENDLY = {
  n: 'Noun', vs: 'Suru verb', vt: 'Transitive verb', vi: 'Intransitive verb', v1: 'Ichidan verb',
  'adj-i': 'I-adjective', 'adj-na': 'Na-adjective', 'adj-no': 'No-adjective', 'adj-t': 'Taru-adjective',
  'adj-pn': 'Pre-noun adjectival', 'adj-f': 'Prenominal', adv: 'Adverb', 'adv-to': 'Adverb taking と',
  exp: 'Expression', prt: 'Particle', suf: 'Suffix', pref: 'Prefix', 'n-suf': 'Noun, used as a suffix',
  'n-pref': 'Noun, used as a prefix', ctr: 'Counter', int: 'Interjection', conj: 'Conjunction', pn: 'Pronoun',
  'n-adv': 'Adverbial noun', 'n-t': 'Temporal noun', 'aux-v': 'Auxiliary verb', aux: 'Auxiliary', 'aux-adj': 'Auxiliary adjective',
  cop: 'Copula', num: 'Numeric', vk: 'Kuru verb', 'vs-i': 'Suru verb (included)', 'vs-s': 'Suru verb (special class)',
  vz: 'Ichidan verb (zuru)', 'n-pr': 'Proper noun', unc: 'Unclassified',
};
const VERBS = ['v1', 'v1-s', 'v5*', 'vk', 'vs-i', 'vs-s', 'vs-c', 'vz', 'v2*', 'v4*', 'vn', 'vr', 'aux-v'];
const TAG_ALIASES = {
  common: ['common'], noun: ['n'], nouns: ['n'], verb: VERBS, verbs: VERBS,
  adj: ['adj-*'], adjective: ['adj-*'], adjectives: ['adj-*'], 'i-adj': ['adj-i'], 'na-adj': ['adj-na'], 'no-adj': ['adj-no'],
  adverb: ['adv'], adv: ['adv'], particle: ['prt'], expression: ['exp'], expressions: ['exp'],
  ichidan: ['v1'], godan: ['v5*'], suru: ['vs*'], kuru: ['vk'], transitive: ['vt'], intransitive: ['vi'],
  counter: ['ctr'], pronoun: ['pn'], prefix: ['pref'], suffix: ['suf'], conjunction: ['conj'], interjection: ['int'],
  auxiliary: ['aux*'], onomatopoeia: ['on-mim'], slang: ['sl'], colloquial: ['col'], honorific: ['hon'], humble: ['hum'],
  polite: ['pol'], archaic: ['arch'], vulgar: ['vulg'], 'usually-kana': ['uk'], kana: ['uk'], idiomatic: ['id'],
  yojijukugo: ['yoji'], proverb: ['proverb'], abbreviation: ['abbr'], wasei: ['wasei'], computing: ['comp'],
  medicine: ['med'], food: ['food'], sports: ['sports'], manga: ['manga'], anime: ['manga'], game: ['vidg'], games: ['vidg'],
  kansai: ['ksb'], female: ['fem'], male: ['male'], children: ['chn'],
};
const SCOPES = new Set(['words', 'word', 'kanji', 'sentences', 'sentence', 'names', 'name']);
const PAREN = /\([^)]*\)/g;

class LRU extends Map {
  constructor(max) { super(); this.max = max; }
  get(k) { if (!super.has(k)) return undefined; const v = super.get(k); super.delete(k); super.set(k, v); return v; }
  set(k, v) { super.delete(k); super.set(k, v); if (this.size > this.max) super.delete(this.keys().next().value); return this; }
}

function parseEntry(row) {
  const o = JSON.parse(row.json);
  const e = {
    id: row.id, common: row.common === 1, jlpt: row.jlpt, rank: row.rank,
    tags: row.tags.trim().split(' ').filter(Boolean),
    K: (o.K || []).map(([t, i, c]) => ({ t, i: i || [], c: c === 1 })),
    R: o.R.map(([t, i, c, rs, nk]) => ({ t, i: i || [], c: c === 1, rs: rs || [], nk: nk === 1 })),
    S: o.S, F: o.F || {},
  };
  const k = e.K.find((x) => !x.i.includes('sK'));
  e.hasKanji = !!k;
  e.word = k ? k.t : e.R[0].t;
  e.reading = k ? (e.R.find((r) => !r.nk && (!r.rs.length || r.rs.includes(k.t)) && !r.i.includes('sk')) || e.R[0]).t : e.R[0].t;
  e.furigana = e.F[e.word + '|' + e.reading] || null;
  e.romaji = K.toRomaji(e.reading);
  return e;
}

class Dictionary {
  constructor(dictPath, namesPath) {
    this.db = new DatabaseSync(dictPath, { readOnly: true });
    this.names = namesPath && fs.existsSync(namesPath) ? new DatabaseSync(namesPath, { readOnly: true }) : null;
    this.entryCache = new LRU(3000);
    this.termCache = new LRU(30000);
    this.rankedCache = new LRU(30);
    this.stmts = new Map();
    this._tags = null;
  }

  q(sql, args = [], db = this.db) {
    const key = (db === this.db ? 'd:' : 'n:') + sql;
    let st = this.stmts.get(key);
    if (!st) { st = db.prepare(sql); this.stmts.set(key, st); }
    return st.all(...args);
  }

  get tagDescriptions() {
    if (!this._tags) {
      this._tags = {};
      for (const r of this.q('SELECT code, descr FROM tag')) this._tags[r.code] = r.descr;
      if (this.names) for (const r of this.q('SELECT code, descr FROM tag', [], this.names)) if (!(r.code in this._tags)) this._tags[r.code] = r.descr;
    }
    return this._tags;
  }

  describeTag(code) {
    if (FRIENDLY[code]) return FRIENDLY[code];
    const d = this.tagDescriptions[code];
    if (!d) return code;
    const s = d.replace(/`/g, "'");
    return s[0].toUpperCase() + s.slice(1);
  }

  meta() {
    const m = {};
    for (const r of this.q('SELECT k, v FROM meta')) m[r.k] = r.v;
    return m;
  }

  entries(ids) {
    if (!ids.length) return [];
    const missing = ids.filter((id) => this.entryCache.get(id) === undefined);
    for (let i = 0; i < missing.length; i += 400) {
      const chunk = missing.slice(i, i + 400).map(Number).filter(Number.isFinite);
      for (const row of this.db.prepare(`SELECT id, common, jlpt, rank, tags, json FROM entry WHERE id IN (${chunk.join(',')})`).all()) {
        this.entryCache.set(row.id, parseEntry(row));
      }
    }
    return ids.map((id) => this.entryCache.get(id)).filter(Boolean);
  }
  entry(id) { return this.entries([id])[0] || null; }

  // ---------------------------------------------------------------------------------------------
  parse(raw) {
    const norm = K.normalizeInput(raw);
    const filters = [], labels = [], rest = [];
    let scope = null;
    for (const tok of norm.split(' ')) {
      if (tok.startsWith('#') && tok.length > 1) {
        const t = tok.slice(1).toLowerCase();
        labels.push(t);
        if (SCOPES.has(t)) scope = t.startsWith('word') ? 'words' : t.startsWith('sent') ? 'sentences' : t.startsWith('name') ? 'names' : 'kanji';
        else if (/^(jlpt-?)?n[1-5]$/.test(t)) filters.push([`% jlpt-n${t[t.length - 1]} %`]);
        else {
          const codes = TAG_ALIASES[t] || [t];
          filters.push(codes.map((c) => (c.endsWith('*') ? `% ${c.slice(0, -1)}%` : `% ${c} %`)));
        }
      } else rest.push(tok);
    }
    let text = rest.join(' ').trim();
    let exact = false;
    if (text.length >= 2 && ((text[0] === '"' && text.endsWith('"')) || (text[0] === '「' && text.endsWith('」')))) { text = text.slice(1, -1).trim(); exact = true; }
    return { text, exact, filters, scope, labels };
  }

  tagSql(q, args) {
    let s = '';
    for (const g of q.filters) { s += ' AND (' + g.map(() => 'entry.tags LIKE ?').join(' OR ') + ')'; args.push(...g); }
    return s;
  }

  search(raw, { offset = 0, limit = 30, includeNames = true, sentenceCount = 8 } = {}) {
    const q = this.parse(raw);
    if (!q.text && !q.filters.length) return { query: raw, words: [], totalWords: 0, kanji: [], sentences: [], names: [] };
    const key = raw.trim();
    let ranked = this.rankedCache.get(key);
    if (!ranked) { ranked = this.rankWords(q); this.rankedCache.set(key, ranked); }
    const { ids, extra, interp } = ranked;
    const pageIds = !q.scope || q.scope === 'words' ? ids.slice(offset, offset + limit) : [];
    const words = this.entries(pageIds).map((e) => ({ entry: e, reasons: extra.get(e.id)?.reasons || [], via: extra.get(e.id)?.via || null }));
    const base = { query: raw, words, totalWords: ids.length, hasMore: offset + limit < ids.length, interpretedAs: interp };
    if (offset > 0) return base;
    const jpText = !q.text ? null : K.hasJapanese(q.text) ? q.text : interp || null;
    const kanji = (q.scope && q.scope !== 'kanji') || !q.text ? [] : K.hasKanji(q.text) ? this.kanjiIn(q.text) : q.scope === 'kanji' ? this.kanjiSearch(q.text) : [];
    const sentences = (q.scope && q.scope !== 'sentences') || !q.text ? [] : this.sentenceSearch(q.text, jpText, q.scope === 'sentences' ? 100 : sentenceCount);
    const names = !includeNames || (q.scope && q.scope !== 'names') || !jpText || q.filters.length ? [] : this.nameSearch(jpText, q.scope === 'names' ? 100 : 10);
    let note = null;
    for (const v of extra.values()) if (v.reasons.length && v.via) { note = `${v.via} ← ${q.text}  (${v.reasons.join(' › ')})`; break; }
    return { ...base, kanji, sentences, names, note };
  }

  rankWords(q) {
    const cands = new Map();
    let interp = null;
    const text = q.text;
    const addAll = (rows, tier, reasons = [], via = null) => {
      for (const [id, score] of rows) {
        const c = cands.get(id);
        if (!c || tier < c.tier || (tier === c.tier && score < c.score)) cands.set(id, { id, tier, score, reasons, via });
      }
    };
    if (!text) {
      const args = [];
      const sql = 'SELECT id, common, rank FROM entry WHERE 1=1' + this.tagSql(q, args).replace(/entry\./g, '') + ' ORDER BY common DESC, rank, id LIMIT 3000';
      addAll(this.q(sql, args).map((r) => [r.id, (r.common ? 0 : 1000) + r.rank]), 0);
    } else if (K.hasJapanese(text)) {
      this.japanese(text, q, addAll);
    } else {
      const romaji = K.looksLikeRomaji(text) ? K.romajiToHiragana(text) : null;
      const english = /[*?]/.test(text) ? [] : this.englishSearch(text, q);
      const jp = new Map();
      if (romaji) {
        interp = romaji;
        this.japanese(romaji, q, (rows, tier, reasons = [], via = null) => {
          for (const [id, score] of rows) {
            const c = jp.get(id);
            if (!c || tier < c.tier || (tier === c.tier && score < c.score)) jp.set(id, { id, tier, score, reasons, via });
          }
        });
      }
      const jpv = [...jp.values()];
      const englishStrong = english.length && english[0][1] < 30;
      const exact0 = jpv.filter((c) => c.tier === 0);
      const englishFirst = englishStrong && !(exact0.length && Math.min(...exact0.map((c) => c.score)) < english[0][1] - 10);
      if (englishFirst) {
        addAll(english, 0);
        for (const c of jpv.filter((c) => c.tier <= 1)) addAll([[c.id, c.score]], c.tier + 1, c.reasons, c.via);
        if (!jpv.some((c) => c.tier <= 1)) interp = null;
      } else {
        for (const c of jpv) addAll([[c.id, c.score]], c.tier, c.reasons, c.via);
        addAll(english, 3);
      }
      if (!jp.size) interp = null;
    }
    const sorted = [...cands.values()].sort((a, b) => a.tier - b.tier || a.score - b.score || a.id - b.id);
    const extra = new Map();
    for (const c of sorted) if (c.reasons.length || c.via) extra.set(c.id, { reasons: [...c.reasons].reverse(), via: c.via });
    return { ids: sorted.map((c) => c.id), extra, interp };
  }

  static termScore(r) {
    const tc = r.tc === 1, ec = r.ec === 1;
    return (tc ? 0 : ec ? 40 : 120) + Math.min(r.tr, r.er, 999) / 10 + r.len * 0.5;
  }

  japanese(text, q, add) {
    const hira = K.toHiragana(text);
    const SEL = 'SELECT term.e e, entry.common ec, entry.rank er, term.common tc, term.rank tr, length(term.t) len';
    const FROM = ' FROM term JOIN entry ON entry.id = term.e';
    const cols = SEL + FROM;
    const S = Dictionary.termScore;
    if (/[*?＊？]/.test(text)) {
      const glob = hira.replace(/＊/g, '*').replace(/？/g, '?');
      const args = [glob, text.replace(/＊/g, '*').replace(/？/g, '?')];
      add(this.q(cols + ' WHERE (term.n GLOB ? OR term.t GLOB ?)' + this.tagSql(q, args) + ' LIMIT 4000', args).map((r) => [r.e, S(r)]), 0);
      return;
    }
    {
      const args = [text, hira];
      const kanaOnly = [...text].every((c) => K.isKana(c) || c === 'ー');
      const pen = kanaOnly
        ? ", (CASE WHEN term.kind = 1 AND entry.tags NOT LIKE '% uk %' AND entry.tags NOT LIKE '% prt %' AND EXISTS(SELECT 1 FROM term t2 WHERE t2.e = term.e AND t2.kind = 0) THEN 1 ELSE 0 END) pen"
        : ', 0 pen';
      add(this.q(SEL + pen + FROM + ' WHERE (term.t = ? OR term.n = ?)' + this.tagSql(q, args), args).map((r) => [r.e, S(r) + r.pen * 60]), 0);
    }
    if (q.exact) return;
    const forms = deinflect(text).slice(1);
    if (forms.length) {
      const byTerm = new Map();
      for (const f of forms) { if (!byTerm.has(f.term)) byTerm.set(f.term, []); byTerm.get(f.term).push(f); }
      const byHira = new Map();
      for (const [t, fs] of byTerm) { const h = K.toHiragana(t); if (!byHira.has(h)) byHira.set(h, fs); }
      const candidates = new Set(byTerm.keys());
      for (const f of forms) if (f.type & VS && f.term.endsWith('する') && f.term.length > 2) candidates.add(f.term.slice(0, -2));
      const list = [...candidates];
      for (let i = 0; i < list.length; i += 200) {
        const chunk = list.slice(i, i + 200);
        const ph = chunk.map(() => '?').join(',');
        const args = [...chunk, ...chunk.map(K.toHiragana)];
        const rows = this.q(SEL + ', term.t t, term.n n' + FROM + ` WHERE (term.t IN (${ph}) OR term.n IN (${ph}))` + this.tagSql(q, args), args);
        if (!rows.length) continue;
        const ents = new Map(this.entries([...new Set(rows.map((r) => r.e))]).map((e) => [e.id, e]));
        for (const r of rows) {
          const e = ents.get(r.e);
          if (!e) continue;
          const pos = e.S.flatMap((s) => s.p || []);
          const matchForm = byTerm.get(r.t) || byHira.get(r.n);
          const viaSuru = byTerm.get(r.t + 'する') || byHira.get(r.n + 'する');
          const ok = matchForm?.find((f) => posMatches(f.type, pos)) || (viaSuru && pos.some((p) => p.startsWith('vs')) ? viaSuru[0] : null);
          if (ok) add([[r.e, S(r) + ok.reasons.length]], 1, ok.reasons, ok.term);
        }
      }
    }
    {
      const args = [hira, hira + '￿'];
      add(this.q(cols + ' WHERE term.n >= ? AND term.n < ?' + this.tagSql(q, args) + ' ORDER BY entry.common DESC, entry.rank LIMIT 600', args).map((r) => [r.e, S(r)]), 2);
    }
    if (K.hasKanji(text) || text.length >= 3) {
      const args = [`%${text}%`];
      add(this.q(cols + ' WHERE term.t LIKE ? AND term.kind = 0' + this.tagSql(q, args) + ' ORDER BY entry.common DESC, entry.rank LIMIT 400', args).map((r) => [r.e, S(r)]), 3);
    }
  }

  englishSearch(text, q) {
    const words = text.toLowerCase().replace(/[^a-z0-9' -]/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const match = q.exact || words.length > 1 ? `"${words.join(' ')}"` : words[0];
    const qn = words.join(' ').replace(/^to /, '');
    const args = [match];
    let rows;
    try {
      rows = this.q('SELECT gloss.e e, gloss.s s, gloss.g g, entry.common c, entry.rank rk, entry.jlpt j FROM gloss JOIN entry ON entry.id = gloss.e WHERE gloss MATCH ?' + this.tagSql(q, args) + ' LIMIT 6000', args);
    } catch { return []; }
    const esc = qn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRe = new RegExp(`\\b${esc}\\b`);
    const best = new Map();
    for (const r of rows) {
      let base = 4, pos = 0;
      for (const item of r.g.split('; ')) {
        const it = item.toLowerCase().replace(PAREN, '').trim().replace(/^to /, '').trim();
        const b = it === qn ? 0 : it.startsWith(qn + ' ') || it.endsWith(' ' + qn) ? 1.5 : wordRe.test(it) ? 2.5 : 4;
        if (b < base) base = b + pos * 0.1;
        pos++;
      }
      if (q.exact && base > 0.5) continue;
      const glossCount = (r.g.match(/;/g) || []).length;
      const score = base * 10 + r.s * 2.5 + (r.c ? 0 : 15) + Math.min(r.rk, 999) / 25 + glossCount * 0.8 - r.j * 1.6;
      const prev = best.get(r.e);
      if (prev == null || score < prev) best.set(r.e, score);
    }
    return [...best.entries()].sort((a, b) => a[1] - b[1]);
  }

  sentenceSearch(text, jp, limit) {
    if (jp && K.hasJapanese(jp)) {
      const pat = '%' + jp.replace(/\*/g, '%').replace(/\?/g, '_') + '%';
      const out = this.q(`SELECT id, jp, en FROM sentence WHERE jp LIKE ? ORDER BY length(jp) LIMIT ${limit | 0}`, [pat]).map((r) => ({ ...r, form: jp }));
      if (out.length || K.hasJapanese(text)) return out;
    }
    const words = text.toLowerCase().replace(/[^a-z0-9' -]/g, ' ').trim();
    if (!words) return [];
    try {
      return this.q(`SELECT s.id id, s.jp jp, s.en en FROM sent_fts JOIN sentence s ON s.id = sent_fts.docid WHERE sent_fts MATCH ? LIMIT ${limit | 0}`, [`"${words}"`]);
    } catch { return []; }
  }

  sentencesForEntry(id, offset = 0, limit = 10) {
    return this.q(`SELECT s.id id, s.jp jp, s.en en, w.form form FROM sent_word w JOIN sentence s ON s.id = w.s WHERE w.e = ? ORDER BY w.good DESC, length(s.jp) LIMIT ${limit | 0} OFFSET ${offset | 0}`, [id]);
  }

  nameSearch(text, limit) {
    if (!this.names) return [];
    const hira = K.toHiragana(text);
    const ids = new Set(this.q(`SELECT e FROM nterm WHERE t = ? OR n = ? LIMIT ${limit | 0}`, [text, hira], this.names).map((r) => r.e));
    if (ids.size < limit) for (const r of this.q(`SELECT e FROM nterm WHERE n >= ? AND n < ? LIMIT ${(limit - ids.size) | 0}`, [hira, hira + '￿'], this.names)) ids.add(r.e);
    if (!ids.size) return [];
    const out = new Map();
    for (const r of this.names.prepare(`SELECT id, json FROM name WHERE id IN (${[...ids].join(',')})`).all()) {
      const o = JSON.parse(r.json);
      out.set(r.id, { id: r.id, kanji: o.K, readings: o.R, types: o.T.map((t) => this.describeTag(t)), trans: o.G });
    }
    return [...ids].map((i) => out.get(i)).filter(Boolean);
  }

  kanjiRow(r) {
    const o = JSON.parse(r.json);
    return { c: r.c, strokes: r.strokes, grade: r.grade, jlpt: r.jlpt, freq: r.freq, wk: r.wk, rad: r.rad, parts: r.parts || '', on: o.on || [], kun: o.kun || [], meanings: o.m || [], nanori: o.na || [] };
  }
  kanji(c) { const r = this.q('SELECT * FROM kanji WHERE c = ?', [c])[0]; return r ? this.kanjiRow(r) : null; }
  kanjiIn(text) { return [...new Set([...text].filter(K.isKanji))].slice(0, 20).map((c) => this.kanji(c)).filter(Boolean); }
  kanjiSearch(text) {
    const t = text.trim();
    if (!t) return [];
    if (K.hasKanji(t)) return this.kanjiIn(t);
    if (K.hasJapanese(t)) {
      const h = K.toHiragana(t), k = K.toKatakana(t);
      return this.q('SELECT * FROM kanji WHERE json LIKE ? OR json LIKE ? OR json LIKE ? ORDER BY freq = 0, freq, strokes LIMIT 120', [`%"${k}"%`, `%"${h}"%`, `%"${h}.%`]).map((r) => this.kanjiRow(r));
    }
    const tl = t.toLowerCase();
    return this.q('SELECT * FROM kanji WHERE json LIKE ? ORDER BY freq = 0, freq, strokes LIMIT 120', [`%"m":[%"${tl}%`]).map((r) => this.kanjiRow(r))
      .filter((k) => k.meanings.some((m) => m.toLowerCase().includes(tl)))
      .sort((a, b) => (a.meanings.some((m) => m.toLowerCase() === tl) ? 0 : 1) - (b.meanings.some((m) => m.toLowerCase() === tl) ? 0 : 1) || (a.freq || 9999) - (b.freq || 9999));
  }
  wordsWithKanji(c, limit = 20) {
    const ids = this.q(`SELECT DISTINCT term.e e FROM term JOIN entry ON entry.id = term.e WHERE term.kind = 0 AND term.t LIKE ? ORDER BY entry.common DESC, entry.rank LIMIT ${limit | 0}`, [`%${c}%`]).map((r) => r.e);
    return this.entries(ids);
  }

  // ---------------------------------------------------------------------------------------------
  // Longest dictionary match at a position (screen reader + tokenizer)
  // ---------------------------------------------------------------------------------------------
  termIds(term) {
    let ids = this.termCache.get(term);
    if (ids === undefined) {
      ids = this.q('SELECT e FROM term WHERE t = ? OR n = ? LIMIT 8', [term, K.toHiragana(term)]).map((r) => r.e);
      this.termCache.set(term, ids);
    }
    return ids;
  }

  longestMatch(text, start, maxLen = 14) {
    if (start < 0 || start >= text.length || !K.isWordChar(text[start])) return null;
    let end = start;
    while (end < text.length && end - start < maxLen && K.isWordChar(text[end])) end++;
    for (let e = end; e > start; e--) {
      const sub = text.slice(start, e);
      if ([...sub].some(K.isHiragana) && [...sub].some((c) => K.isKatakana(c) && c !== 'ー')) continue;
      const kanaOnly = [...sub].every((c) => K.isKana(c) || c === 'ー');
      for (const f of deinflect(sub)) {
        const ids = this.termIds(f.term);
        if (!ids.length) continue;
        const kanaFit = (en) => {
          if (!kanaOnly || !en.hasKanji) return 0;
          const written = en.S.some((s) => (s.m || []).includes('uk')) || en.S.some((s) => (s.p || []).some((p) => p === 'prt' || p.startsWith('aux') || p === 'conj' || p === 'int' || p === 'exp'));
          return written ? 0 : 1;
        };
        const ents = this.entries(ids).sort((a, b) => kanaFit(a) - kanaFit(b) || (b.common - a.common) || a.rank - b.rank);
        const ok = ents.find((en) => posMatches(f.type, en.S.flatMap((s) => s.p || [])));
        if (!ok) continue;
        return { surface: sub, entry: ok, base: f.term, reasons: f.reasons, ids };
      }
    }
    return null;
  }

  nameStartingAt(text, start, mustCover = start, maxLen = 8) {
    if (!this.names) return null;
    const nameChar = (c) => K.isKanji(c) || K.isKatakana(c) || c === 'ー' || c === '々';
    if (start < 0 || start >= text.length || !nameChar(text[start])) return null;
    let end = start;
    while (end < text.length && end - start < maxLen && nameChar(text[end])) end++;
    for (let e = end; e >= Math.max(start + 2, mustCover + 1); e--) {
      const sub = text.slice(start, e);
      const r = this.q('SELECT e FROM nterm WHERE t = ? LIMIT 1', [sub], this.names)[0];
      if (!r) continue;
      const o = JSON.parse(this.q('SELECT json FROM name WHERE id = ?', [r.e], this.names)[0].json);
      return { surface: sub, entry: null, base: sub, name: { id: r.e, kanji: o.K, readings: o.R, types: o.T.map((t) => this.describeTag(t)), trans: o.G } };
    }
    return null;
  }

  static devoice(c) {
    if (!K.isKana(c)) return null;
    const d = c.normalize('NFD');
    return d.length === 2 && (d[1] === '゙' || d[1] === '゚') ? d[0] : null;
  }

  /** Splits Japanese text into dictionary words: [{start, end, surface, base, entryId, name}] */
  tokenize(raw, max = 600) {
    const text = K.normalizeOcr(raw);
    const out = [];
    let i = 0;
    while (i < text.length && out.length < max) {
      const ch = text[i];
      if (!K.isWordChar(ch)) {
        // latin words / numbers stay together so English text is selectable too
        if (/[\p{L}\p{N}]/u.test(ch)) {
          let e = i + 1;
          while (e < text.length && /[\p{L}\p{N}'’-]/u.test(text[e]) && !K.isWordChar(text[e])) e++;
          out.push({ start: i, end: e, surface: text.slice(i, e), base: text.slice(i, e), entryId: null, latin: true });
          i = e;
        } else i++;
        continue;
      }
      let m = this.longestMatch(text, i);
      const plain = Dictionary.devoice(ch);
      if (plain && (!m || m.surface.length <= 1)) {
        const alt = this.longestMatch(text.slice(0, i) + plain + text.slice(i + 1), i);
        if (alt && alt.surface.length > (m?.surface.length || 0)) m = alt;
      }
      const nm = this.nameStartingAt(text, i);
      const pick = nm && nm.surface.length > (m?.surface.length || 0) ? nm : m;
      if (pick) {
        out.push({ start: i, end: i + pick.surface.length, surface: pick.surface, base: pick.base, entryId: pick.entry?.id ?? null, name: pick.name || null });
        i += pick.surface.length;
      } else {
        let e = i + 1;
        while (!K.isHiragana(ch) && e < text.length && K.isWordChar(text[e]) && K.isKanji(text[e]) === K.isKanji(ch) && K.isKatakana(text[e]) === K.isKatakana(ch)) e++;
        out.push({ start: i, end: e, surface: text.slice(i, e), base: text.slice(i, e), entryId: null });
        i = e;
      }
    }
    return out;
  }

  /** Short gloss for popups: "to eat; to live on" */
  static shortMeaning(e, senses = 3, glosses = 3) {
    return e.S.slice(0, senses).map((s) => s.g.slice(0, glosses).join(', ')).join('; ');
  }

  // ---------------------------------------------------------------- search by radicals (Jisho-style)
  /** All radicals in RADKFILEX order: { r, disp, strokes }. `r` is the key, `disp` the glyph to show. */
  radicals() {
    if (!this.rad) {
      this.rad = this.db.prepare('SELECT r, disp, strokes, kanji FROM radical ORDER BY strokes, rowid').all()
        .map((x) => ({ r: x.r, disp: x.disp, strokes: x.strokes, set: new Set([...x.kanji]) }));
      this.kinfo = new Map();
      for (const k of this.db.prepare('SELECT c, strokes, freq, grade FROM kanji').all()) this.kinfo.set(k.c, k);
    }
    return this.rad.map(({ r, disp, strokes }) => ({ r, disp, strokes }));
  }

  /**
   * Kanji containing every selected radical, sorted by stroke count then frequency, plus the
   * radicals that still lead to at least one result (the rest are greyed out, like Jisho).
   */
  radicalSearch(selected = []) {
    this.radicals();
    const sets = selected.map((r) => this.rad.find((x) => x.r === r)?.set).filter(Boolean);
    if (!sets.length) return { results: [], valid: this.rad.map((x) => x.r) };
    sets.sort((a, b) => a.size - b.size);
    const results = [...sets[0]].filter((c) => this.kinfo.has(c) && sets.every((st) => st.has(c)));
    const rank = (c) => this.kinfo.get(c).freq || 9999;
    results.sort((a, b) => this.kinfo.get(a).strokes - this.kinfo.get(b).strokes || rank(a) - rank(b) || a.codePointAt(0) - b.codePointAt(0));
    const valid = this.rad.filter((x) => results.some((c) => x.set.has(c))).map((x) => x.r);
    return { results: results.map((c) => [c, this.kinfo.get(c).strokes, !!this.kinfo.get(c).freq]), valid };
  }

  close() { try { this.db.close(); } catch {} try { this.names?.close(); } catch {} }
}

module.exports = { Dictionary, parseEntry, FRIENDLY };
