'use strict';
// Search history and looked-up words (shown in the History tool and on the home screen).
const fs = require('fs');

class History {
  constructor(file, settings) {
    this.file = file;
    this.settings = settings;
    this.data = { searches: [], words: [] };
    try { Object.assign(this.data, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch {}
    this.timer = null;
  }
  all() { return this.data; }
  max() { return this.settings.get('historyMax') || 300; }
  addSearch(q) {
    this.data.searches = [{ q, t: Date.now() }, ...this.data.searches.filter((s) => s.q !== q)].slice(0, this.max());
    this.save();
  }
  addWord(w) {
    if (!this.settings.get('historyEnabled') || !w?.word) return;
    const prev = this.data.words.find((x) => x.word === w.word && x.reading === w.reading);
    const count = (prev?.count || 0) + 1;
    this.data.words = [{ ...w, count, t: Date.now() }, ...this.data.words.filter((x) => x !== prev)].slice(0, this.max());
    this.save();
  }
  clear(what) {
    if (!what || what === 'searches') this.data.searches = [];
    if (!what || what === 'words') this.data.words = [];
    this.save();
  }
  save() { clearTimeout(this.timer); this.timer = setTimeout(() => this.saveNow(), 500); }
  saveNow() { clearTimeout(this.timer); try { fs.writeFileSync(this.file, JSON.stringify(this.data)); } catch {} }
}

module.exports = { History };
