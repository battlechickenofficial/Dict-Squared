// Settings: everything is customisable here.
import { html, store, setStore, useStore, call, api, toast, cls, useState, useEffect, useRef, patchSettings, fmtBytes } from '../lib.js';
import { t, tb, tt, lh } from '../i18n.js';
import { Btn, Toggle, Segmented, Slider, TextField, ColorField, Section, Spinner, Progress, Area, set } from '../components.js';
import { THEMES, FONTS, themeColors } from '../themes.js';
import { TOOL_ICONS } from '../dashboard.js';
import { focusEl } from '../nav.js';

const SECTIONS = [
  ['general', 'sGeneral'], ['input', 'sInput'], ['appearance', 'sAppearance'], ['layout', 'sLayout'], ['reader', 'sReader'],
  ['dictionary', 'sDictionary'], ['translator', 'sTranslator'], ['ai', 'sAI'], ['kotoba', 'sKotoba'], ['about', 'sAbout'],
];

const setIn = (group) => (k) => (v) => patchSettings({ [group]: { [k]: v } });
const lay = setIn('layout');
const ctl = setIn('controller');
const hkSet = setIn('hotkeys');

// ------------------------------------------------------------------ shortcut recorder
const CODE_KEYS = {
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'",
  Comma: ',', Period: '.', Slash: '/', Space: 'Space', Enter: 'Enter', Tab: 'Tab', Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Pause: 'Pause', ScrollLock: 'Scrolllock',
  NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec',
};
function accelFrom(e) {
  let key = null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (/^F\d{1,2}$/.test(e.code)) key = e.code;
  else if (/^Numpad\d$/.test(e.code)) key = 'num' + e.code.slice(6);
  else key = CODE_KEYS[e.code];
  if (!key) return null;
  const mods = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  if (!mods.length && !/^F\d/.test(key) && !['Pause', 'Scrolllock', 'Insert'].includes(key)) return null; // plain letters would block typing everywhere
  return [...mods, key].join('+');
}

function HotkeyRow({ action, label, failed }) {
  const s = store.settings;
  const [rec, setRec] = useState(false);
  const ref = useRef();
  const start = async () => { await call('overlay:focus').catch(() => {}); await call('sys:suspendHotkeys'); setRec(true); setTimeout(() => ref.current?.focus(), 0); };
  const stop = async (val) => {
    setRec(false);
    if (val !== undefined) await hkSet(action)(val);
    await call('sys:resumeHotkeys');
  };
  const onKey = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') return stop();
    if (e.key === 'Backspace' || e.key === 'Delete') return stop('');
    const a = accelFrom(e);
    if (a) stop(a);
  };
  const isFailed = failed?.some((f) => f.action === action);
  return html`<div class="row">
    <span class="row-text"><span>${label}</span>${isFailed ? html`<small class="warn">${t('hkFailed')}</small>` : html`<small>${tt('Click, then press the keys. Backspace clears.', 'クリックしてキーを押す。Backspaceで削除。')}</small>`}</span>
    <button ref=${ref} class=${cls('btn keycap', rec && 'recording')} data-recording=${rec ? '' : undefined} onClick=${() => (rec ? stop() : start())} onKeyDown=${rec ? onKey : undefined} onBlur=${() => rec && stop()}>
      ${rec ? t('pressKeys') : s.hotkeys[action] || '—'}
    </button>
  </div>`;
}

function PadRow({ action, label }) {
  const s = store.settings;
  const [rec, setRec] = useState(false);
  const start = async () => {
    setRec(true);
    const combo = await call('sys:captureCombo');
    setRec(false);
    if (combo) await ctl(action)(combo);
  };
  return html`<div class="row">
    <span class="row-text"><span>${label}</span><small>${tt('Click, then hold the buttons together and let go.', 'クリックしてボタンを同時に押して離す。')}</small></span>
    <span class="row-ctrl">
      <button class=${cls('btn keycap', rec && 'recording')} onClick=${start}>${rec ? t('pressButtons') : (s.controller[action] || '—').replace(/_/g, ' ').replace(/\+/g, ' + ')}</button>
      ${s.controller[action] ? html`<button class="btn btn-sm" title=${t('clear')} onClick=${() => ctl(action)('')}>✕</button>` : null}
    </span>
  </div>`;
}

// ------------------------------------------------------------------ sections
function General() {
  const s = store.settings;
  return html`
    <${Segmented} label=${lh('uiLanguage')} value=${s.uiLanguage} onChange=${set('uiLanguage')}
      options=${[['mixed', tb('langMixed')], ['ja', '日本語'], ['en', 'English']]} />
    ${s.uiLanguage === 'mixed' && html`<${Toggle} label=${lh('buttonHints')} value=${s.buttonHints} onChange=${set('buttonHints')} />`}
    <${Toggle} label=${lh('launchAtLogin')} value=${s.launchAtLogin} onChange=${set('launchAtLogin')} />
    <${Toggle} label=${lh('startHidden')} value=${s.startHidden} onChange=${set('startHidden')} />
    <${Toggle} label=${lh('keepGameFocus')} desc=${tt('Many games pause when they lose focus. The overlay still works with the mouse, keyboard and controller; it only takes focus when you click a text box.', '多くのゲームはフォーカスを失うと一時停止します。マウス・キーボード・コントローラーはそのまま使え、文字入力欄をクリックしたときだけフォーカスを取ります。')} value=${s.keepGameFocus} onChange=${set('keepGameFocus')} />
    <${Toggle} label=${lh('restoreFocus')} value=${s.restoreFocus} onChange=${set('restoreFocus')} />
    <${Segmented} label=${lh('overlayDisplay')} value=${s.overlayDisplay} onChange=${set('overlayDisplay')}
      options=${[['cursor', tb('dispCursor')], ['foreground', tb('dispFg')], ['primary', tb('dispPrimary')]]} />`;
}

function InputSec() {
  const s = store.settings;
  const [info, setInfo] = useState(null);
  useEffect(() => { call('app:info').then(setInfo); }, [s.hotkeys]);
  const c = s.controller;
  const pads = Object.entries(store.pads).filter(([, v]) => v).map(([k]) => Number(k) + 1);
  return html`
    <h4>${t('keyboard')}</h4>
    <${HotkeyRow} action="dashboard" label=${lh('hkDashboard')} failed=${info?.hotkeys.failed} />
    <${HotkeyRow} action="reader" label=${lh('hkReader')} failed=${info?.hotkeys.failed} />
    <${HotkeyRow} action="screenText" label=${lh('hkScreenText')} failed=${info?.hotkeys.failed} />
    <${HotkeyRow} action="hide" label=${lh('hkHide')} failed=${info?.hotkeys.failed} />
    <h4>${t('controllerShort')} <span class="muted small">${pads.length ? `${t('padConnected')} (#${pads.join(', #')})` : t('padNone')}</span></h4>
    <${Toggle} label=${lh('ctrlEnabled')} desc=${tt('Xbox and XInput controllers (Steam Input maps most others). Works while a game is focused.', 'Xbox/XInputコントローラー対応。ゲーム中でも動作します。')} value=${c.enabled} onChange=${ctl('enabled')} />
    ${c.enabled && html`
      <${PadRow} action="dashboard" label=${lh('hkDashboard')} />
      <${PadRow} action="reader" label=${lh('hkReader')} />
      <${PadRow} action="screenText" label=${lh('hkScreenText')} />
      <${PadRow} action="hide" label=${lh('hkHide')} />
      <${Toggle} label=${lh('ctrlNav')} desc=${tt('D-pad / left stick move, A select, B back, LB/RB switch tools, Start → settings.', '十字キー/左スティックで移動、Aで決定、Bで戻る、LB/RBでツール切替。')} value=${c.navInOverlay} onChange=${ctl('navInOverlay')} />
      <${Toggle} label=${lh('swapAB')} value=${c.swapAB} onChange=${ctl('swapAB')} />
      <${Toggle} label=${lh('stickPointer')} value=${c.stickPointer} onChange=${ctl('stickPointer')} />
      ${c.stickPointer && html`<${Slider} label=${lh('pointerSpeed')} min=${4} max=${40} value=${c.pointerSpeed} onChange=${ctl('pointerSpeed')} />`}`}
    <p class="muted small">${tt('Tip: many games still read the controller while the overlay is open. Pause the game first if your inputs reach it.', 'ヒント：オーバーレイ表示中もゲームが入力を受け取ることがあります。先にポーズしてください。')}</p>`;
}

function Appearance() {
  const s = store.settings;
  const c = themeColors(s);
  const custom = (k) => (v) => patchSettings({ themeCustom: { ...s.themeCustom, [k]: v } });
  return html`
    <h4>${t('theme')}</h4>
    <div class="theme-grid">
      ${Object.entries(THEMES).map(([id, th]) => html`<button class=${cls('theme-swatch', s.theme === id && 'active')}
          onClick=${() => call('settings:patch', { theme: id }).then(() => call('settings:reset', ['themeCustom']))}
          style=${{ background: th.bg, color: th.fg, borderColor: s.theme === id ? th.accent : 'transparent' }}>
        <span class="sw-dots"><i style=${{ background: th.accent }}></i><i style=${{ background: th.accent2 }}></i><i style=${{ background: th.surface }}></i></span>
        <span class="sw-name">${th.ja}</span><small>${th.name}</small>
      </button>`)}
    </div>
    <h4>${t('colours')}</h4>
    <div class="color-grid">
      <${ColorField} label=${tt('Accent', 'アクセント')} value=${c.accent} onChange=${custom('accent')} />
      <${ColorField} label=${tt('Second accent', 'サブ')} value=${c.accent2} onChange=${custom('accent2')} />
      <${ColorField} label=${tt('Highlight', 'ハイライト')} value=${c.hl} onChange=${custom('hl')} />
      <${ColorField} label=${tt('Background', '背景')} value=${c.bg} onChange=${custom('bg')} />
      <${ColorField} label=${tt('Cards', 'カード')} value=${c.surface} onChange=${custom('surface')} />
      <${ColorField} label=${tt('Buttons', 'ボタン')} value=${c.raised} onChange=${custom('raised')} />
      <${ColorField} label=${tt('Text', '文字')} value=${c.fg} onChange=${custom('fg')} />
      <${ColorField} label=${tt('Muted text', '薄い文字')} value=${c.muted} onChange=${custom('muted')} />
    </div>
    ${Object.keys(s.themeCustom || {}).length ? html`<${Btn} small k="reset" icon="↺" onClick=${() => call('settings:reset', ['themeCustom'])} />` : null}
    <h4>${t('font')}</h4>
    <div class="seg wrap-seg">${FONTS.map(([v, n]) => html`<button class=${cls('seg-btn', s.fontFamily === v && 'active')} style=${{ fontFamily: v || 'inherit' }} onClick=${() => patchSettings({ fontFamily: v })}>${n} 日本語</button>`)}</div>
    <${Slider} label=${lh('fontScale')} min=${0.8} max=${1.5} step=${0.05} value=${s.fontScale} fmt=${(v) => Math.round(v * 100) + '%'} onChange=${set('fontScale')} />
    <${Slider} label=${lh('radius')} min=${0} max=${28} value=${s.radius} fmt=${(v) => v + 'px'} onChange=${set('radius')} />
    <h4>${tt('Windows and screen', 'ウィンドウと画面')}</h4>
    <${Slider} label=${lh('panelOpacity')} min=${0.3} max=${1} step=${0.02} value=${s.panelOpacity} fmt=${(v) => Math.round(v * 100) + '%'} onChange=${set('panelOpacity')} />
    <${Segmented} label=${lh('backdrop')} value=${s.backdrop} onChange=${set('backdrop')} options=${[['none', tb('bdNone')], ['dim', tb('bdDim')], ['blur', tb('bdBlur')]]} />
    ${s.backdrop !== 'none' && html`<${Slider} label=${lh('dimAmount')} min=${0} max=${0.9} step=${0.05} value=${s.dimAmount} fmt=${(v) => Math.round(v * 100) + '%'} onChange=${set('dimAmount')} />`}
    ${s.backdrop === 'blur' && html`<${Slider} label=${lh('blurAmount')} min=${2} max=${30} value=${s.blurAmount} fmt=${(v) => v + 'px'} onChange=${set('blurAmount')} />`}
    <${Slider} label=${lh('readerDim')} min=${0} max=${0.8} step=${0.05} value=${s.readerDim} fmt=${(v) => Math.round(v * 100) + '%'} onChange=${set('readerDim')} />
    <h4>${t('backgrounds')}</h4>
    ${[['dashboard', 'bgDashboard'], ['mini', 'bgMini'], ['popup', 'bgPopup']].map(([slot, k]) => html`<div class="row">
      <span class="row-text"><span>${tb(k)}</span></span>
      <span class="row-ctrl">
        ${s.backgrounds[slot] ? html`<span class="bg-thumb" style=${{ backgroundImage: `url(dsq://bg/${encodeURIComponent(s.backgrounds[slot])})` }}></span>` : null}
        <${Btn} small k="choose" onClick=${() => call('sys:pickImage', slot)} />
        ${s.backgrounds[slot] ? html`<${Btn} small k="remove" onClick=${() => call('sys:clearImage', slot)} />` : null}
      </span>
    </div>`)}
    <${Slider} label=${lh('backgroundTint')} min=${0} max=${0.95} step=${0.05} value=${s.backgroundTint} fmt=${(v) => Math.round(v * 100) + '%'} onChange=${set('backgroundTint')} />
    <h4>${t('animations')}</h4>
    <${Segmented} label=${lh('animations')} value=${s.animations} onChange=${set('animations')}
      options=${[['off', tb('animOff')], ['fast', tb('animFast')], ['normal', tb('animNormal')], ['slow', tb('animSlow')]]} />
    ${s.animations !== 'off' && html`<${Segmented} label=${lh('animStyle')} value=${s.animationStyle} onChange=${set('animationStyle')}
      options=${[['fade', tb('styleFade')], ['slide', tb('styleSlide')], ['scale', tb('styleScale')], ['pop', tb('stylePop')]]} />`}`;
}

function Layout() {
  const s = store.settings;
  const l = s.layout;
  const anchors = [['center', tb('anCenter')], ['left', tb('anLeft')], ['right', tb('anRight')], ['top', tb('anTop')], ['bottom', tb('anBottom')], ['full', tb('anFull')]];
  const moveTool = (i, d) => {
    const tools = [...l.tools];
    const j = i + d;
    if (j < 0 || j >= tools.length) return;
    [tools[i], tools[j]] = [tools[j], tools[i]];
    lay('tools')(tools);
  };
  const toggleTool = (x) => lay('hiddenTools')(l.hiddenTools.includes(x) ? l.hiddenTools.filter((y) => y !== x) : [...l.hiddenTools, x]);
  // half panel: docking side + size presets (width for left/right/centre, height for top/bottom)
  const vertical = l.miniAnchor === 'top' || l.miniAnchor === 'bottom';
  const presets = { third: 33, half: 50, twothirds: 66, full: 100 };
  const sizeKey = vertical ? 'miniHeight' : 'miniWidth';
  const preset = Object.keys(presets).find((k) => presets[k] === l[sizeKey]) || '';
  const setAnchor = (a) => {
    const v = a === 'top' || a === 'bottom';
    const p = { miniAnchor: a, miniPos: { x: -1, y: -1 } };
    if (v && !vertical) Object.assign(p, { miniWidth: 100, miniHeight: 50 });       // docked along an edge: span it
    if (!v && vertical && a !== 'full') Object.assign(p, { miniWidth: 36, miniHeight: 92 });
    patchSettings({ layout: p });
  };
  const setPreset = (k) => patchSettings({ layout: { [sizeKey]: presets[k], [vertical ? 'miniWidth' : 'miniHeight']: vertical ? l.miniWidth : Math.max(l.miniHeight, 80), miniPos: { x: -1, y: -1 } } });
  const moved = l.miniPos && l.miniPos.x >= 0;
  return html`
    <h4>${t('overlayViews')}</h4>
    <${Segmented} label=${lh('shortcutView')} value=${l.shortcutView} onChange=${lay('shortcutView')}
      options=${[['half', tb('viewHalf')], ['full', tb('viewFull')]]} />
    <${Segmented} label=${lh('miniAnchor')} value=${l.miniAnchor} onChange=${setAnchor}
      options=${[['left', tb('anLeft')], ['right', tb('anRight')], ['top', tb('anTop')], ['bottom', tb('anBottom')], ['center', tb('anCenter')], ['full', tb('anFull')]]} />
    ${l.miniAnchor !== 'full' && html`
      <${Segmented} label=${lh('sizePreset')} value=${preset} onChange=${setPreset}
        options=${[['third', tb('szThird')], ['half', tb('szHalf')], ['twothirds', tb('szTwoThirds')], ['full', tb('szFull')]]} />
      <${Slider} label=${`${tb('miniSize')} · ${tb('width')}`} min=${22} max=${100} value=${l.miniWidth} fmt=${(v) => v + '%'} onChange=${lay('miniWidth')} />
      <${Slider} label=${`${tb('miniSize')} · ${tb('height')}`} min=${25} max=${100} value=${l.miniHeight} fmt=${(v) => v + '%'} onChange=${lay('miniHeight')} />
      <div class="set-row"><span class="muted">${moved ? t('panelMoved') : t('dragHint')}</span>
        ${moved && html`<${Btn} small k="resetPos" icon="⇲" onClick=${() => lay('miniPos')({ x: -1, y: -1 })} />`}</div>`}
    <h4>${tb('viewFull')}</h4>
    <${Segmented} label=${lh('dashAnchor')} value=${l.dashAnchor} onChange=${lay('dashAnchor')} options=${anchors} />
    ${l.dashAnchor !== 'full' && html`
      <${Slider} label=${`${tb('dashSize')} · ${tb('width')}`} min=${40} max=${100} value=${l.dashWidth} fmt=${(v) => v + '%'} onChange=${lay('dashWidth')} />
      <${Slider} label=${`${tb('dashSize')} · ${tb('height')}`} min=${40} max=${100} value=${l.dashHeight} fmt=${(v) => v + '%'} onChange=${lay('dashHeight')} />`}
    <h4>${tt('Tool list', 'ツール一覧')}</h4>
    <${Segmented} label=${lh('sidebarSide')} value=${l.sidebarSide} onChange=${lay('sidebarSide')} options=${[['left', tb('anLeft')], ['right', tb('anRight')]]} />
    <${Segmented} label=${lh('sidebarStyle')} value=${l.sidebarStyle} onChange=${lay('sidebarStyle')} options=${[['full', tb('sbFull')], ['compact', tb('sbCompact')]]} />
    <h4>${t('toolsOrder')}</h4>
    <div class="tool-order">
      ${l.tools.map((x, i) => html`<div class=${cls('tool-order-row', l.hiddenTools.includes(x) && 'hidden-tool')}>
        <span class="side-ico">${TOOL_ICONS[x]}</span><span class="grow">${tb(x)}</span>
        <button class="btn btn-sm" title=${t('up')} onClick=${() => moveTool(i, -1)} disabled=${i === 0}>↑</button>
        <button class="btn btn-sm" title=${t('down')} onClick=${() => moveTool(i, 1)} disabled=${i === l.tools.length - 1}>↓</button>
        ${x !== 'settings' && html`<button class="btn btn-sm" onClick=${() => toggleTool(x)}>${l.hiddenTools.includes(x) ? tb('off') : tb('on')}</button>`}
      </div>`)}
    </div>
    <h4>${tt('Word popup', '単語ポップアップ')}</h4>
    <${Segmented} label=${lh('popupPosition')} value=${l.popupPosition} onChange=${lay('popupPosition')} options=${[['auto', tb('popAuto')], ['above', tb('popAbove')], ['below', tb('popBelow')]]} />
    <${Slider} label=${lh('popupWidth')} min=${240} max=${560} step=${10} value=${l.popupWidth} fmt=${(v) => v + 'px'} onChange=${lay('popupWidth')} />
    <${Slider} label=${lh('popupMeanings')} min=${1} max=${8} value=${l.popupMeanings} onChange=${lay('popupMeanings')} />
    <${Segmented} label=${lh('highlightStyle')} value=${l.highlightStyle} onChange=${lay('highlightStyle')} options=${[['box', tb('hlBox')], ['underline', tb('hlUnderline')], ['glow', tb('hlGlow')]]} />`;
}

function ReaderSec() {
  const s = store.settings;
  const [langs, setLangs] = useState([]);
  useEffect(() => { call('sys:ocrLangs').then(setLangs, () => setLangs([])); }, []);
  return html`
    <${Segmented} label=${lh('ocrLanguage')} value=${s.ocrLanguage} onChange=${set('ocrLanguage')}
      options=${(langs.length ? langs : ['ja']).map((l) => [l, l === 'ja' ? '日本語' : l])} />
    ${langs.length && !langs.includes('ja') ? html`<p class="warn">${tt('Japanese OCR is not installed in Windows: Settings → Time & language → Language & region → add Japanese (with "Optical character recognition").', 'WindowsにJapanese OCRがありません。設定 → 時刻と言語 → 言語 → 日本語を追加してください。')}</p>` : null}
    <${Slider} label=${lh('ocrScale')} desc=${tt('Higher reads small text better but is slower', '大きいほど小さい文字を読めますが遅くなります')} min=${1} max=${3} step=${0.25} value=${s.ocrScale} fmt=${(v) => v + '×'} onChange=${set('ocrScale')} />
    <${Segmented} label=${lh('readerRefreshMs')} desc=${tt('The reader keeps reading the screen while it is open, so the game can keep moving. Faster follows the game more closely but uses more CPU. Nothing is read again while the screen stays still.', '開いている間、画面を読み続けます。速いほどゲームに追従しますがCPUを使います。画面が動かないときは読み直しません。')}
      value=${s.readerRefreshMs} onChange=${set('readerRefreshMs')} options=${[[500, '0.5 s'], [1000, '1 s'], [2000, '2 s'], [4000, '4 s']]} />
    <${Toggle} label=${lh('readerHoverSelect')} value=${s.readerHoverSelect} onChange=${set('readerHoverSelect')} />
    <${Toggle} label=${lh('readerShowTokens')} value=${s.readerShowTokens} onChange=${set('readerShowTokens')} />
    <${Toggle} label=${lh('readerShowFurigana')} value=${s.readerShowFurigana} onChange=${set('readerShowFurigana')} />
    <${Toggle} label=${lh('readerAutoCopy')} value=${s.readerAutoCopy} onChange=${set('readerAutoCopy')} />
    <${Toggle} label=${lh('hideFromCapture')} desc=${tt('Viewers of your stream won\'t see the overlay.', '配信の視聴者にオーバーレイが見えなくなります。')} value=${s.hideFromCapture} onChange=${set('hideFromCapture')} />`;
}

function DictionarySec() {
  const s = store.settings;
  const [info, setInfo] = useState(null);
  useEffect(() => { call('app:info').then(setInfo); }, [s.dictDir, s.includeNames]);
  return html`
    <div class="row"><span class="row-text"><span>${tb('dictDir')}</span><small class="mono">${info?.dictDir || ''}</small>
      ${info?.dictError ? html`<small class="warn">${info.dictError}</small>` : info?.dictMeta ? html`<small>JMdict ${Number(info.dictMeta.entries).toLocaleString()} · ${tt('sentences', '例文')} ${Number(info.dictMeta.sentences).toLocaleString()} · ${tt('kanji', '漢字')} ${Number(info.dictMeta.kanji).toLocaleString()} · ${info.dictMeta.built}</small>` : null}</span>
      <span class="row-ctrl"><${Btn} small k="choose" onClick=${async () => { const d = await call('sys:pickFolder'); if (d) patchSettings({ dictDir: d }); }} />
      ${s.dictDir ? html`<${Btn} small k="reset" onClick=${() => patchSettings({ dictDir: '' })} />` : null}</span></div>
    <${Toggle} label=${lh('includeNames')} value=${s.includeNames} onChange=${set('includeNames')} />
    <${Slider} label=${lh('sentenceCount')} min=${0} max=${30} value=${s.sentenceCount} onChange=${set('sentenceCount')} />
    <${Toggle} label=${lh('showRomaji')} value=${s.showRomaji} onChange=${set('showRomaji')} />
    <${Toggle} label=${lh('historyEnabled')} value=${s.historyEnabled} onChange=${set('historyEnabled')} />
    <div class="row"><span class="row-text"><span>${tb('clearHistory')}</span></span><${Btn} small kind="danger" k="clear" onClick=${async () => { await call('history:clear'); toast(t('saved')); }} /></div>`;
}

function TranslatorSec() {
  const s = store.settings;
  const [st, setSt] = useState(null);
  const [dl, setDl] = useState(null);
  useEffect(() => { call('translate:status').then(setSt); return api.onTranslateProgress((p) => setDl(p.done ? null : p)); }, []);
  const download = async (e) => {
    setDl({ engine: e, loaded: 0, total: 0 });
    try { setSt(await call('translate:download', e)); toast(tt('Installed', 'インストールしました'), 'ok'); } catch (err) { toast(err.message, 'error', 5000); } finally { setDl(null); }
  };
  return html`
    <${Segmented} label=${lh('translateEngine')} value=${s.translateEngine} onChange=${set('translateEngine')} options=${[['opus', 'Opus-MT'], ['nllb', 'NLLB-200'], ['ai', 'AI']]} />
    ${st && ['opus', 'nllb'].map((e) => html`<div class="row engine-row">
      <span class="row-text"><span>${st[e].name} <span class="muted small">${st[e].size}</span></span><small>${st[e].note}</small></span>
      <span class="row-ctrl">${st[e].installed ? html`<span class="badge badge-common">✓ ${tb('installed')}</span>`
        : dl?.engine === e ? html`<${Progress} value=${dl.total ? dl.loaded / dl.total : 0} label=${dl.total ? `${fmtBytes(dl.loaded)} / ${fmtBytes(dl.total)}` : t('downloading')} />`
        : html`<${Btn} small kind="primary" k="download" icon="↓" disabled=${!!dl} onClick=${() => download(e)} />`}</span>
    </div>`)}
    <${Toggle} label=${lh('translateAuto')} value=${s.translateAuto} onChange=${set('translateAuto')} />
    <p class="muted small">${tt('Models are downloaded once from Hugging Face and then run offline on your CPU.', 'モデルはHugging Faceから一度だけダウンロードされ、その後はオフラインで動作します。')}</p>`;
}

function AiSec() {
  const s = store.settings;
  const [st, setSt] = useState(null);
  const [pull, setPull] = useState(null);
  const [custom, setCustom] = useState('');
  const refresh = () => call('ai:status').then(setSt);
  useEffect(() => { refresh(); return api.onAiPull((p) => setPull(p.done ? null : p)); }, [s.aiBackend, s.ollamaUrl, s.openaiUrl]);
  const install = async (m) => {
    if (!m) return;
    setPull({ model: m, status: 'starting' });
    try { await call('ai:pull', m); await patchSettings({ aiModel: m }); toast(tt(`Installed ${m}`, `${m} をインストールしました`), 'ok'); }
    catch (e) { toast(e.message, 'error', 6000); } finally { setPull(null); refresh(); }
  };
  const have = new Set((st?.models || []).map((m) => m.id));
  return html`
    <${Segmented} label=${lh('aiBackend')} value=${s.aiBackend} onChange=${set('aiBackend')} options=${[['ollama', 'Ollama'], ['openai', tt('OpenAI-compatible (LM Studio, llama.cpp…)', 'OpenAI互換（LM Studio等）')]]} />
    ${s.aiBackend === 'ollama'
      ? html`<${TextField} label=${lh('aiUrl')} value=${s.ollamaUrl} onChange=${set('ollamaUrl')} mono />`
      : html`<${TextField} label=${lh('aiUrl')} value=${s.openaiUrl} onChange=${set('openaiUrl')} mono />`}
    <div class="row"><span class="row-text"><span>${t('status')}</span>
      <small>${!st ? '…' : st.online ? tt(`Connected · ${st.models.length} models`, `接続済み · ${st.models.length} モデル`) : html`<span class="warn">${t('aiOffline')}</span> ${s.aiBackend === 'ollama' ? html`<a href="https://ollama.com/download" target="_blank">ollama.com</a>` : ''}`}</small></span>
      <${Btn} small icon="⟳" label=${tt('Refresh', '更新')} onClick=${refresh} /></div>
    ${st?.models.length ? html`<h4>${tb('aiModel')}</h4><div class="model-list">${st.models.map((m) => html`<button class=${cls('model-item', (st.models.some((x) => x.id === s.aiModel) ? s.aiModel : st.defaultModel) === m.id && 'active')} onClick=${() => patchSettings({ aiModel: m.id })}>
        <b>${m.id}</b><small class="muted">${[m.params, m.family, m.size ? fmtBytes(m.size) : ''].filter(Boolean).join(' · ')}</small></button>`)}</div>` : null}
    ${s.aiBackend === 'ollama' && st?.online ? html`<h4>${tb('installModel')}</h4>
      ${pull ? html`<${Progress} value=${pull.total ? pull.loaded / pull.total : 0} label=${`${pull.model} · ${pull.status || ''} ${pull.total ? fmtBytes(pull.loaded) + ' / ' + fmtBytes(pull.total) : ''}`} />` : null}
      <div class="model-list">${st.recommended.map((m) => html`<button class="model-item" disabled=${!!pull || have.has(m.id)} onClick=${() => install(m.id)}>
        <b>${m.id}</b><small class="muted">${m.size} · ${m.note}</small>${have.has(m.id) ? html`<span class="badge badge-common">✓</span>` : html`<span class="badge">↓</span>`}</button>`)}</div>
      <div class="row"><input class="input mono" placeholder=${tt('Any Ollama model, e.g. qwen3:14b', '任意のモデル（例：qwen3:14b）')} value=${custom} onInput=${(e) => setCustom(e.target.value)} />
        <${Btn} small k="download" icon="↓" disabled=${!!pull || !custom.trim()} onClick=${() => install(custom.trim())} /></div>` : null}
    <h4>${tb('aiSystemPrompt')}</h4>
    <${Area} value=${s.aiSystemPrompt} rows=${5} onInput=${(e) => patchSettings({ aiSystemPrompt: e.target.value })} />
    <${Btn} small k="reset" icon="↺" onClick=${async () => patchSettings({ aiSystemPrompt: await call('ai:defaultPrompt') })} />
    <${Segmented} label=${lh('aiAnswerLanguage')} value=${s.aiAnswerLanguage} onChange=${set('aiAnswerLanguage')} options=${[['en', 'English'], ['ja', '日本語']]} />
    <${Segmented} label=${lh('aiAnswerLength')} value=${s.aiAnswerLength} onChange=${set('aiAnswerLength')}
      options=${[['short', tb('lenShort')], ['medium', tb('lenMedium')], ['long', tb('lenLong')], ['unlimited', tb('lenUnlimited')]]} />
    <${Slider} label=${lh('aiTemperature')} min=${0} max=${1.5} step=${0.05} value=${s.aiTemperature} onChange=${set('aiTemperature')} />
    <${Toggle} label=${lh('aiUseDictionary')} value=${s.aiUseDictionary} onChange=${set('aiUseDictionary')} />
    ${s.aiBackend === 'ollama' && html`
      <${Toggle} label=${lh('aiThink')} value=${s.aiThink} onChange=${set('aiThink')} />
      <${Segmented} label=${lh('aiKeepAlive')} value=${s.aiKeepAlive} onChange=${set('aiKeepAlive')} options=${[['0', tt('Unload now', 'すぐ解放')], ['5m', '5 min'], ['10m', '10 min'], ['30m', '30 min'], ['-1', tt('Always', '常に')]]} />`}`;
}

function KotobaSec() {
  const s = store.settings;
  const [busy, setBusy] = useState('');
  const [mine, setMine] = useState(null);
  const [link, setLink] = useState('');
  const run = async (what, fn) => { setBusy(what); try { return await fn(); } catch (e) { toast(e.message, 'error', 5000); } finally { setBusy(''); } };
  const signedIn = !!s.kotobaCookie;
  const decks = s.kotobaDecks || [];
  const active = s.kotobaActiveDeck || decks[0]?.id;
  return html`
    <p class="muted small">${t('kotobaHelp')}</p>
    <div class="row"><span class="row-text"><span>KotobaWeb</span><small>${signedIn ? tt('Signed in', 'ログイン済み') : tt('Not signed in', '未ログイン')}</small></span>
      ${signedIn ? html`<${Btn} small k="kotobaSignOut" onClick=${() => call('kotoba:logout')} />`
        : html`<${Btn} small kind="primary" k="kotobaSignIn" icon=${busy === 'login' ? html`<${Spinner} small />` : '↗'} disabled=${!!busy} onClick=${() => run('login', () => call('kotoba:login'))} />`}</div>
    ${signedIn && html`
      <div class="row-actions">
        <${Btn} small k="kotobaLoad" icon=${busy === 'mine' ? html`<${Spinner} small />` : '⟳'} disabled=${!!busy} onClick=${() => run('mine', async () => setMine(await call('kotoba:myDecks')))} />
      </div>
      ${mine && html`<div class="model-list">${mine.map((d) => html`<button class="model-item" disabled=${decks.some((x) => x.id === d.id)} onClick=${() => call('kotoba:addDeck', d)}>
        <b>${d.name}</b><small class="muted">${d.shortName}</small>${decks.some((x) => x.id === d.id) ? html`<span class="badge badge-common">✓</span>` : html`<span class="badge">＋</span>`}</button>`)}
        ${!mine.length ? html`<p class="muted">${tt('No custom decks on your account yet.', 'カスタムデッキがありません。')}</p>` : null}</div>`}
      <div class="row"><input class="input" placeholder=${t('kotobaLink')} value=${link} onInput=${(e) => setLink(e.target.value)} />
        <${Btn} small k="add" disabled=${!link.trim() || !!busy} onClick=${() => run('link', async () => { await call('kotoba:addByLink', link); setLink(''); })} /></div>`}
    ${decks.length ? html`<h4>${t('kotobaActive')}</h4><div class="model-list">${decks.map((d) => html`<div class=${cls('model-item deck-item', active === d.id && 'active')}>
        <button class="grow deck-pick" onClick=${() => call('kotoba:setActive', d.id)}><b>${active === d.id ? '● ' : '○ '}${d.name}</b><small class="muted">${d.shortName}</small></button>
        <button class="btn btn-sm" title=${t('remove')} onClick=${() => call('kotoba:removeDeck', d.id)}>✕</button></div>`)}</div>` : null}`;
}

function About() {
  const [info, setInfo] = useState(null);
  useEffect(() => { call('app:info').then(setInfo); }, []);
  return html`
    <p><b class="jp">辞書²</b> DictSquared ${info?.version || ''} <span class="muted small">Electron ${info?.electron || ''}</span></p>
    <p class="muted small">${t('offlineNote')}</p>
    <p class="muted small">${tt('Dictionary data', '辞書データ')}: JMdict, JMnedict, KANJIDIC2, RADKFILE (EDRDG, CC BY-SA 4.0) · Tatoeba (CC BY 2.0 FR) · JmdictFurigana · ${tt('JLPT lists by Jonathan Waller', 'JLPTリスト：Jonathan Waller')}.
      ${tt('OCR', 'OCR')}: Windows.Media.Ocr. ${tt('Translation', '翻訳')}: Helsinki-NLP Opus-MT, Meta NLLB-200 (transformers.js).</p>
    ${info && html`<div class="row"><span class="row-text"><span>${tt('Settings folder', '設定フォルダ')}</span><small class="mono">${info.user}</small></span><${Btn} small label=${tt('Open', '開く')} onClick=${() => call('sys:openPath', info.user)} /></div>
      <div class="row"><span class="row-text"><span>${tt('Models folder', 'モデルフォルダ')}</span><small class="mono">${info.storage}</small></span><${Btn} small label=${tt('Open', '開く')} onClick=${() => call('sys:openPath', info.storage)} /></div>
      ${!info.helper ? html`<p class="warn">${tt('Native helper missing (OCR and controller disabled). Run "npm run build:native".', 'ネイティブヘルパーがありません。')}</p>` : null}`}
    <div class="row-actions"><${Btn} kind="danger" k="quit" icon="⏻" onClick=${() => call('sys:quit')} /></div>`;
}

const BODIES = { general: General, input: InputSec, appearance: Appearance, layout: Layout, reader: ReaderSec, dictionary: DictionarySec, translator: TranslatorSec, ai: AiSec, kotoba: KotobaSec, about: About };
const RESET_KEYS = {
  general: ['uiLanguage', 'buttonHints', 'startHidden', 'keepGameFocus', 'restoreFocus', 'overlayDisplay'], input: ['hotkeys', 'controller'],
  appearance: ['theme', 'themeCustom', 'fontFamily', 'fontScale', 'radius', 'panelOpacity', 'backdrop', 'dimAmount', 'blurAmount', 'readerDim', 'backgroundTint', 'animations', 'animationStyle'],
  layout: ['layout'], reader: ['ocrLanguage', 'ocrScale', 'readerRefreshMs', 'hideFromCapture', 'readerShowFurigana', 'readerAutoCopy', 'readerHoverSelect', 'readerShowTokens'],
  dictionary: ['includeNames', 'sentenceCount', 'showRomaji', 'historyEnabled'], translator: ['translateEngine', 'translateAuto'],
  ai: ['aiSystemPrompt', 'aiAnswerLanguage', 'aiAnswerLength', 'aiTemperature', 'aiUseDictionary', 'aiThink', 'aiKeepAlive'],
};

export function SettingsTool() {
  useStore();
  const [sec, setSec] = useState(store.settingsSection || 'general');
  useEffect(() => {
    if (store.settingsSection) { setSec(store.settingsSection); setStore({ settingsSection: null }); }
  }, [store.settingsSection]);
  const Body = BODIES[sec];
  return html`<div class="settings">
    <div class="settings-nav">
      ${SECTIONS.map(([id, k]) => html`<button class=${cls('chip', sec === id && 'active')} onClick=${() => setSec(id)}>${tb(k)}</button>`)}
    </div>
    <div class="settings-body" key=${sec}>
      <${Section} title=${tb(SECTIONS.find((x) => x[0] === sec)[1])}
        actions=${RESET_KEYS[sec] ? html`<${Btn} small k="resetSection" icon="↺" onClick=${() => call('settings:reset', RESET_KEYS[sec])} />` : null}>
        <${Body} />
      </${Section}>
    </div>
  </div>`;
}
