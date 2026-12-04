'use strict';
// Settings: one JSON file in the app's data folder. Every key has a default here, so new
// settings appear automatically for existing users.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const DEFAULT_SYSTEM_PROMPT =
  'You are a patient, accurate Japanese tutor helping a learner who reads Japanese in video games, manga and anime. ' +
  'Explain grammar, conjugations, particles, nuance and register clearly and concisely. Give readings in hiragana. ' +
  'Never invent words; if unsure, say so. Use short headings and bullet points.';

const DEFAULTS = {
  // ---- general
  uiLanguage: 'mixed',            // 'ja' | 'en' | 'mixed' (Japanese buttons, English text)
  buttonHints: true,              // in 'mixed', show a small English hint under Japanese buttons
  launchAtLogin: false,
  startHidden: false,             // start in the tray without showing the dashboard
  showTrayTips: true,
  keepGameFocus: true,            // open the overlay without taking focus (games often pause without it)
  restoreFocus: true,             // give focus back to the game when the overlay closes
  overlayDisplay: 'cursor',       // 'cursor' | 'foreground' | 'primary' — which monitor the overlay opens on

  // ---- keyboard shortcuts (Electron accelerators, '' = off)
  hotkeys: {
    dashboard: 'Ctrl+Alt+D',
    reader: 'Ctrl+Alt+S',
    screenText: 'Ctrl+Alt+T',
    hide: '',
  },
  // ---- controller combos (XInput button names joined by '+', '' = off)
  controller: {
    enabled: true,
    dashboard: 'BACK+LB',
    reader: 'BACK+RB',
    screenText: 'BACK+Y',
    hide: '',
    navInOverlay: true,           // D-pad / stick / A / B drive the overlay while it is open
    swapAB: false,                // Nintendo-style confirm/back
    stickPointer: true,           // right stick moves a pointer in the screen reader
    pointerSpeed: 14,
  },

  // ---- appearance
  theme: 'midnight',
  themeCustom: {},                // overrides of the preset's colours, e.g. { accent: '#ff6699' }
  fontFamily: '',                 // '' = theme default
  fontScale: 1.0,
  radius: 14,
  panelOpacity: 0.92,             // opacity of panel backgrounds (dashboard, popups)
  backdrop: 'dim',                // 'none' | 'dim' | 'blur' — what happens to the screen behind the overlay
  dimAmount: 0.45,
  blurAmount: 8,
  readerDim: 0.2,                 // dim while the screen reader is active
  backgrounds: { dashboard: '', mini: '', popup: '' }, // custom background images (file names in data/backgrounds)
  backgroundTint: 0.55,           // how strongly the theme colour covers a background image
  animations: 'normal',           // 'off' | 'fast' | 'normal' | 'slow'
  animationStyle: 'scale',        // 'fade' | 'slide' | 'scale' | 'pop'

  // ---- layout
  layout: {
    dashAnchor: 'center',         // 'center' | 'left' | 'right' | 'top' | 'bottom' | 'full'
    dashWidth: 78,                // % of the screen
    dashHeight: 80,
    shortcutView: 'half',         // what the dashboard/screen-text shortcuts open: 'half' panel | 'full' dashboard
    miniAnchor: 'right',          // where the half panel docks
    miniWidth: 36,
    miniHeight: 88,
    miniPos: { x: -1, y: -1 },    // where you dragged the half panel to (% of screen); -1 = docked
    sidebarSide: 'left',          // 'left' | 'right'
    sidebarStyle: 'full',         // 'full' (icon + label) | 'compact' (icon only)
    tools: ['home', 'dictionary', 'screentext', 'reader', 'translate', 'history', 'ai', 'settings'],
    hiddenTools: [],
    popupPosition: 'auto',        // 'auto' | 'above' | 'below'
    popupWidth: 340,
    popupMeanings: 3,             // senses shown in the reader popup
    highlightStyle: 'box',        // 'box' | 'underline' | 'glow'
  },

  // ---- screen reader / OCR
  ocrLanguage: 'ja',
  ocrScale: 1.5,                  // upscale before OCR (small game text reads much better)
  readerRefreshMs: 1000,          // the reader re-reads the screen this often while open (skipped while nothing changes)
  hideFromCapture: false,         // exclude the overlay from screenshots / streams
  readerShowFurigana: true,
  readerAutoCopy: false,          // copy each selected word to the clipboard
  readerHoverSelect: true,        // moving the mouse selects the word under it
  readerShowTokens: true,         // faint outline around every word that can be selected
  readerJoinLines: true,          // Screen text: join lines that belong to one paragraph

  // ---- dictionary
  dictDir: '',                    // '' = <app>/_data/out
  includeNames: true,
  sentenceCount: 8,
  showRomaji: false,
  historyEnabled: true,
  historyMax: 300,

  // ---- translator
  translateEngine: 'opus',        // 'opus' (small, fast) | 'nllb' (multilingual, larger) | 'ai'
  translateTarget: 'en',
  translateAuto: true,            // translate as you type

  // ---- AI
  aiBackend: 'ollama',            // 'ollama' | 'openai' (any OpenAI-compatible local server: LM Studio, llama.cpp, KoboldCpp)
  ollamaUrl: 'http://127.0.0.1:11434',
  openaiUrl: 'http://127.0.0.1:1234/v1',
  aiModel: '',
  aiSystemPrompt: DEFAULT_SYSTEM_PROMPT,
  aiAnswerLanguage: 'en',         // 'en' | 'ja'
  aiAnswerLength: 'medium',       // 'short' | 'medium' | 'long' | 'unlimited'
  aiTemperature: 0.6,
  aiUseDictionary: true,          // give the model JMdict entries for words in the text
  aiKeepAlive: '10m',
  aiThink: false,                 // allow "thinking" output on models that support it

  // ---- Kotoba
  kotobaCookie: '',
  kotobaDecks: [],
  kotobaActiveDeck: '',

  // ---- internal
  firstRun: true,
};

const OLD_TOOL_ORDER = 'home,dictionary,translate,ai,screentext,reader,history,settings';

function merge(def, val) {
  if (Array.isArray(def)) return Array.isArray(val) ? val : def;
  if (def && typeof def === 'object') {
    const out = {};
    const v = val && typeof val === 'object' ? val : {};
    for (const k of Object.keys(def)) out[k] = merge(def[k], v[k]);
    for (const k of Object.keys(v)) if (!(k in def)) out[k] = v[k];
    return out;
  }
  return val === undefined ? def : val;
}

class Settings extends EventEmitter {
  constructor(file) {
    super();
    this.file = file;
    let raw = {};
    try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    this.data = merge(DEFAULTS, raw);
    // the old default order moves to the new default (a custom order is kept)
    if (this.data.layout.tools.join() === OLD_TOOL_ORDER) this.data.layout.tools = [...DEFAULTS.layout.tools];
    // new tools added in updates show up at the end of the user's tool order
    for (const t of DEFAULTS.layout.tools) if (!this.data.layout.tools.includes(t)) this.data.layout.tools.push(t);
    this._timer = null;
  }
  get(k) { return this.data[k]; }
  all() { return this.data; }
  /** Deep-merges a partial object, e.g. { layout: { dashWidth: 60 } }. */
  patch(p) {
    this.data = merge(this.data, p);
    this.saveSoon();
    this.emit('change', p, this.data);
  }
  reset(keys) {
    const p = {};
    for (const k of keys) p[k] = JSON.parse(JSON.stringify(DEFAULTS[k]));
    // arrays/objects must be replaced, not merged
    for (const k of keys) this.data[k] = p[k];
    this.saveSoon();
    this.emit('change', p, this.data);
  }
  saveSoon() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.saveNow(), 300);
  }
  saveNow() {
    clearTimeout(this._timer);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Settings, DEFAULTS, DEFAULT_SYSTEM_PROMPT };
