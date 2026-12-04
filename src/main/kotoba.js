'use strict';
// KotobaWeb custom decks (https://kotobaweb.com/dashboard/decks), same approach as Below Dict 2.0:
// sign in with Discord in a browser window, keep the kotobaweb.com session cookie, and edit decks
// through KotobaWeb's own API. Needs internet (the only feature that does).
const { BrowserWindow, session } = require('electron');

const BASE = 'https://kotobaweb.com';
const ID_RE = /[0-9a-f]{24}/;
const CACHE_MS = 90_000;

class KotobaError extends Error {}

class Kotoba {
  constructor(settings) {
    this.settings = settings;
    this.cache = new Map(); // deck id -> { questions:Set, at }
    this.queue = Promise.resolve();
  }

  // serialize deck edits so two quick taps can't overwrite each other
  locked(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  decks() { return this.settings.get('kotobaDecks') || []; }
  activeDeck() { const l = this.decks(); return l.find((d) => d.id === this.settings.get('kotobaActiveDeck')) || l[0] || null; }
  signedIn() { return !!this.settings.get('kotobaCookie'); }

  state() {
    return { signedIn: this.signedIn(), decks: this.decks(), active: this.activeDeck()?.id || '' };
  }

  saveDecks(list) {
    const active = this.settings.get('kotobaActiveDeck');
    const p = { kotobaDecks: list };
    if (!list.some((d) => d.id === active)) p.kotobaActiveDeck = list[0]?.id || '';
    this.settings.patch(p);
  }

  setActive(id) { this.settings.patch({ kotobaActiveDeck: id }); }
  removeDeck(id) { this.saveDecks(this.decks().filter((d) => d.id !== id)); this.cache.delete(id); }
  addDeck(d) {
    this.saveDecks([...this.decks().filter((x) => x.id !== d.id), d]);
    if (!this.settings.get('kotobaActiveDeck')) this.setActive(d.id);
    return d;
  }

  signOut() {
    this.settings.patch({ kotobaCookie: '' });
    this.cache.clear();
    session.fromPartition('persist:kotoba').clearStorageData().catch(() => {});
  }

  /** Opens kotobaweb.com's Discord login in a window; resolves true once the session cookie is set. */
  login(parent) {
    return new Promise((resolve) => {
      const ses = session.fromPartition('persist:kotoba');
      const win = new BrowserWindow({
        width: 520, height: 780, parent, modal: false, autoHideMenuBar: true, title: 'Sign in to KotobaWeb',
        alwaysOnTop: true, webPreferences: { session: ses, contextIsolation: true, sandbox: true },
      });
      let done = false;
      const check = async (url) => {
        if (done || !url.startsWith(BASE) || !url.includes('/dashboard')) return;
        const cookies = await ses.cookies.get({ url: BASE });
        if (!cookies.some((c) => c.name === 'connect.sid')) return;
        done = true;
        this.settings.patch({ kotobaCookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') });
        win.close();
        resolve(true);
      };
      win.webContents.on('did-navigate', (_e, url) => check(url));
      win.webContents.on('did-redirect-navigation', (_e, url) => check(url));
      win.on('closed', () => { if (!done) resolve(false); });
      ses.cookies.remove(BASE, 'connect.sid').finally(() => win.loadURL(BASE + '/api/login'));
    });
  }

  parseLink(text) {
    const t = (text || '').trim();
    const id = t.match(ID_RE)?.[0];
    if (!id) return null;
    const secret = t.match(/[?&]secret=([^&#\s]+)/)?.[1] || '';
    return { id, secret };
  }

  async request(method, path, body, secret = '') {
    const cookie = this.settings.get('kotobaCookie');
    if (!cookie) throw new KotobaError('Sign in to KotobaWeb in Settings → Kotoba');
    const headers = { Cookie: cookie, Accept: 'application/json' };
    if (secret) headers['Deck-Permissions-Secret'] = secret;
    if (body) headers['Content-Type'] = 'application/json; charset=utf-8';
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 20000);
    let r;
    try { r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ac.signal }); }
    catch (e) { throw new KotobaError(ac.signal.aborted ? 'KotobaWeb timed out' : 'Can\'t reach KotobaWeb (offline?)'); }
    finally { clearTimeout(t); }
    const text = await r.text();
    if (r.status === 401) { this.settings.patch({ kotobaCookie: '' }); throw new KotobaError('KotobaWeb sign-in expired. Sign in again in Settings'); }
    if (r.status === 403) throw new KotobaError('No permission to edit this deck');
    if (r.status === 404) throw new KotobaError('Deck not found');
    if (r.status === 400) { let why = ''; try { why = JSON.parse(text).rejectionReason; } catch {} throw new KotobaError(why || 'KotobaWeb rejected the change'); }
    if (r.status >= 400) throw new KotobaError('KotobaWeb error ' + r.status);
    return { text, headers: r.headers };
  }

  questionsOf(deck) {
    return new Set((deck.cards || []).map((c) => c?.question?.trim()).filter(Boolean));
  }

  async fetchDeck(id, secret = '') {
    const { text, headers } = await this.request('GET', `/api/decks/${id}`, null, secret);
    const deck = JSON.parse(text);
    this.cache.set(id, { questions: this.questionsOf(deck), at: Date.now() });
    return { deck, perm: headers.get('deck-permissions')?.toLowerCase() || null };
  }

  async fetchMyDecks() {
    const { text } = await this.request('GET', '/api/users/me/decks');
    return JSON.parse(text).map((d) => ({ id: d._id, name: d.name || '', shortName: d.shortName || '', secret: d.readWriteSecret || '' }));
  }

  async addByLink(text) {
    const p = this.parseLink(text);
    if (!p) throw new KotobaError('Not a deck link or id');
    const { deck, perm } = await this.fetchDeck(p.id, p.secret);
    if (perm && perm !== 'owner' && perm !== 'readwrite') throw new KotobaError("You don't have edit access to this deck");
    return this.addDeck({ id: p.id, name: deck.name || '', shortName: deck.shortName || '', secret: p.secret });
  }

  async contains(question, fresh = false) {
    const d = this.activeDeck();
    if (!d || !this.signedIn()) return null;
    const c = this.cache.get(d.id);
    if (!fresh && c && Date.now() - c.at < CACHE_MS) return c.questions.has(question.trim());
    // many cards ask at once (dictionary list): share one in-flight fetch
    this.inflight = this.inflight || new Map();
    if (!this.inflight.has(d.id)) this.inflight.set(d.id, this.fetchDeck(d.id, d.secret).finally(() => this.inflight.delete(d.id)));
    await this.inflight.get(d.id);
    return this.cache.get(d.id).questions.has(question.trim());
  }

  meta(deck) {
    return {
      name: deck.name || '', shortName: deck.shortName || '', description: deck.description || '',
      public: !!deck.public, hidden: !!deck.hidden, restrictToServers: deck.restrictToServers || [],
    };
  }

  cardJson(card) {
    const q = card.question.trim();
    const answers = [];
    let total = 0;
    for (const a of [...new Set(card.answers.map((x) => x.trim()).filter(Boolean))]) {
      if (total + a.length > 200) break;
      answers.push(a); total += a.length;
    }
    return { question: q.slice(0, 400), answers, comment: (card.comment || '').slice(0, 600), instructions: '', questionCreationStrategy: q.length <= 20 ? 'IMAGE' : 'TEXT' };
  }

  addCard(card) {
    return this.locked(async () => {
      const d = this.activeDeck();
      if (!d) throw new KotobaError('Add a Kotoba deck in Settings → Kotoba first');
      const { deck } = await this.fetchDeck(d.id, d.secret);
      const qs = this.questionsOf(deck);
      if (qs.has(card.question.trim())) return true;
      await this.request('PATCH', `/api/decks/${d.id}`, { ...this.meta(deck), appendCards: true, cards: [this.cardJson(card)] }, d.secret);
      qs.add(card.question.trim());
      this.cache.set(d.id, { questions: qs, at: Date.now() });
      return true;
    });
  }

  removeCard(question) {
    return this.locked(async () => {
      const d = this.activeDeck();
      if (!d) throw new KotobaError('No Kotoba deck selected');
      const { deck } = await this.fetchDeck(d.id, d.secret);
      const q = question.trim();
      const kept = (deck.cards || []).filter((c) => c && c.question?.trim() !== q);
      const removed = (deck.cards || []).filter(Boolean).length - kept.length;
      if (!removed) return false;
      if (!kept.length) throw new KotobaError("A Kotoba deck needs at least one card, so the last card can't be deleted");
      await this.request('PATCH', `/api/decks/${d.id}`, { ...this.meta(deck), cards: kept }, d.secret);
      const qs = this.questionsOf(deck); qs.delete(q);
      this.cache.set(d.id, { questions: qs, at: Date.now() });
      return false;
    });
  }

  /** Card for a dictionary entry: question = written form, answers = readings, comment = meaning. */
  static cardFor(e) {
    const readings = e.hasKanji ? [e.reading, ...e.R.filter((r) => !r.nk && !r.i.includes('sk')).map((r) => r.t)] : [e.reading];
    const comment = e.S.slice(0, 3).map((s) => s.g.slice(0, 3).join(', ')).join('; ');
    return { question: e.word, answers: readings, comment };
  }
}

module.exports = { Kotoba, KotobaError };
