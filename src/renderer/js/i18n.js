// Interface language. Three modes (Settings → General):
//   'en'    — everything in English
//   'ja'    — everything in Japanese
//   'mixed' — buttons and labels in Japanese, explanations and messages in English
import { store, html } from './lib.js';

const S = {
  // tools
  home: ['Home', 'ホーム'], dictionary: ['Dictionary', '辞書'], translate: ['Translate', '翻訳'], ai: ['AI', 'AI'],
  screentext: ['Screen text', '画面テキスト'], reader: ['Screen reader', '画面読み'], history: ['History', '履歴'], settings: ['Settings', '設定'],
  backToReader: ['Back to reader', '読みに戻る'],
  // common buttons
  search: ['Search', '検索'], clear: ['Clear', 'クリア'], cancel: ['Cancel', 'キャンセル'],
  radicals: ['Radicals', '部首'], handwriting: ['Draw', '手書き'], resetRadicals: ['Reset', 'リセット'], undoStroke: ['Undo', '戻す'],
  radicalHelp: ["Pick the parts you can see. Kanji that contain all of them appear above; parts that can't be combined fade out. Click a kanji to add it to the search.", '見える部首を選んでください。すべてを含む漢字が上に出ます。漢字を押すと検索欄に入ります。'],
  drawHelp: ['Draw one kanji with the mouse or a pen, in the right stroke order if you can. Click a match to add it to the search.', 'マウスかペンで漢字を一つ書いてください。候補を押すと検索欄に入ります。'],
  noRadicalMatch: ['No kanji contain all of these parts', 'これらをすべて含む漢字はありません'],
  handwritingMissing: ['Handwriting data is missing — run npm run build:data', '手書きデータがありません'],
  copy: ['Copy', 'コピー'], copied: ['Copied', 'コピーしました'], close: ['Close', '閉じる'],
  send: ['Send', '送信'], stop: ['Stop', '停止'], rescan: ['Rescan', '再読込'], download: ['Download', 'ダウンロード'], downloading: ['Downloading…', 'ダウンロード中…'],
  reset: ['Reset', 'リセット'], remove: ['Remove', '削除'], add: ['Add', '追加'], choose: ['Choose…', '選択…'], record: ['Record', '記録'],
  on: ['On', 'オン'], off: ['Off', 'オフ'], none: ['None', 'なし'], more: ['More', 'もっと'], loadMore: ['Load more', 'さらに表示'],
  toDict: ['Dictionary', '辞書へ'], toAI: ['Ask AI', 'AIへ'], toTranslate: ['Translate', '翻訳へ'], openReader: ['Screen reader', '画面読み'],
  kotobaAdd: ['Add to deck', 'デッキに追加'], kotobaRemove: ['Remove from deck', 'デッキから削除'], kotobaSetup: ['Set up Kotoba', 'Kotoba設定'],
  hide: ['Hide', '隠す'], quit: ['Quit', '終了'], hideToTray: ['Hide to tray', 'トレイに隠す'], openApp: ['Open the DictSquared app', 'アプリを開く'],
  dragHint: ['Drag to move · double-click to dock', 'ドラッグで移動・ダブルクリックで戻す'],
  // dictionary
  searchPlaceholder: ['Japanese, romaji or English… (#n5 #verb  食*  "exact")', '日本語・ローマ字・英語で検索…（#n5 #verb 食*）'],
  words: ['Words', '単語'], kanji: ['Kanji', '漢字'], sentences: ['Example sentences', '例文'], names: ['Names', '人名・地名'],
  otherForms: ['Other forms', '他の表記'], common: ['common', '常用'], noResults: ['No results', '見つかりませんでした'],
  wordsInText: ['Words in this text', 'この文の単語'], readings: ['Readings', '読み'], meanings: ['Meanings', '意味'],
  strokes: ['strokes', '画'], grade: ['grade', '学年'], wordsWith: ['Words with this kanji', 'この漢字を含む単語'],
  results: ['results', '件'], conjugated: ['Conjugation', '活用'],
  // reader
  readerHelp: ['←→ word · ↑↓ line · Enter dictionary · K deck · C copy · Esc close', '←→ 単語 · ↑↓ 行 · Enter 辞書 · K デッキ · C コピー · Esc 閉じる'],
  readerPadHelp: ['D-pad move · A dictionary · Y deck · X copy · RS pointer · B close', '十字キー 移動 · A 辞書 · Y デッキ · X コピー · Rスティック ポインタ · B 閉じる'],
  noText: ['No text found on screen', '画面に文字が見つかりませんでした'], reading: ['Reading the screen…', '画面を読み取り中…'],
  noEntry: ['Not in the dictionary', '辞書にありません'],
  // translate
  sourceText: ['Text to translate', '翻訳する文'], result: ['Translation', '訳文'], auto: ['Auto', '自動'], engine: ['Engine', 'エンジン'],
  swap: ['Swap', '入替'], translating: ['Translating…', '翻訳中…'],
  // ai
  aiPlaceholder: ['Ask anything, or paste Japanese text…', '質問や日本語の文を入力…'], breakdown: ['Breakdown', '文法分解'], explain: ['Explain', '解説'],
  ask: ['Ask', '質問'], newChat: ['New chat', '新しいチャット'], aiOffline: ['The local AI server is not running.', 'ローカルAIサーバーが起動していません。'],
  thinking: ['Thinking…', '考え中…'], model: ['Model', 'モデル'],
  // screen text
  screenTextHelp: ['Text read from your screen. Edit it, select part of it, then send it somewhere.', '画面から読み取った文字です。編集・選択して送れます。'],
  joinLines: ['Join lines', '行を結合'],
  // history
  recentSearches: ['Recent searches', '最近の検索'], recentWords: ['Looked-up words', '調べた単語'], clearHistory: ['Clear history', '履歴を消去'],
  // home
  welcome: ['Welcome to DictSquared', 'ようこそ 辞書² へ'],
  welcomeSub: ['Your offline Japanese companion. It lives in the tray — summon it over any game with a shortcut or your controller.', 'オフラインの日本語アシスタント。トレイに常駐し、ショートカットやコントローラーでゲームの上に呼び出せます。'],
  quickSearch: ['Quick search', 'クイック検索'], status: ['Status', '状態'], shortcuts: ['Shortcuts', 'ショートカット'],
  controllerShort: ['Controller', 'コントローラー'], keyboard: ['Keyboard', 'キーボード'],
  dictReady: ['Dictionary ready', '辞書 準備完了'], entries: ['entries', '語'], aiReady: ['AI ready', 'AI 準備完了'], aiNotReady: ['AI not set up', 'AI 未設定'],
  translatorReady: ['Translator ready', '翻訳 準備完了'], translatorMissing: ['Translator model not downloaded', '翻訳モデル未ダウンロード'],
  kotobaReady: ['Kotoba deck', 'Kotobaデッキ'], kotobaOff: ['Kotoba not connected', 'Kotoba 未接続'], padConnected: ['Controller connected', 'コントローラー接続中'], padNone: ['No controller', 'コントローラーなし'],
  openDashboard: ['Open dashboard', 'ダッシュボード'], readScreen: ['Read the screen', '画面を読む'], grabText: ['Grab screen text', '画面の文字を取得'],
  hideHint: ['Esc / B hides the overlay. DictSquared keeps running in the tray.', 'Esc / B で隠れます。トレイで動き続けます。'],
  // settings sections
  sGeneral: ['General', '一般'], sInput: ['Shortcuts & controller', 'ショートカット・コントローラー'], sAppearance: ['Appearance', '外観'],
  sLayout: ['Layout', 'レイアウト'], sReader: ['Screen reader', '画面読み'], sDictionary: ['Dictionary', '辞書'], sTranslator: ['Translator', '翻訳'],
  sAI: ['AI', 'AI'], sKotoba: ['Kotoba decks', 'Kotobaデッキ'], sAbout: ['About', '情報'],
  uiLanguage: ['Interface language', '表示言語'], langMixed: ['日本語 buttons + English', 'ボタン日本語＋英語'], langJa: ['日本語', '日本語'], langEn: ['English', 'English'],
  buttonHints: ['English hints under buttons', 'ボタンの下に英語ヒント'],
  launchAtLogin: ['Start with Windows', 'Windows起動時に開始'], startHidden: ['Start hidden in the tray', 'トレイに隠して起動'],
  keepGameFocus: ["Don't take focus from the game", 'ゲームのフォーカスを奪わない'],
  restoreFocus: ['Give focus back to the game when closing', '閉じたらゲームにフォーカスを戻す'],
  overlayDisplay: ['Open the overlay on', 'オーバーレイを表示する画面'], dispCursor: ['Monitor with the mouse', 'マウスのある画面'], dispFg: ['Monitor with the game', 'ゲームの画面'], dispPrimary: ['Primary monitor', 'メイン画面'],
  hkDashboard: ['Dashboard', 'ダッシュボード'], hkReader: ['Screen reader', '画面読み'], hkScreenText: ['Screen text panel', '画面テキスト'], hkHide: ['Hide overlay', 'オーバーレイを隠す'],
  pressKeys: ['Press keys…', 'キーを押して…'], pressButtons: ['Press buttons…', 'ボタンを押して…'], hkFailed: ['In use by another app', '他のアプリが使用中'],
  ctrlEnabled: ['Controller support', 'コントローラー対応'], ctrlNav: ['Navigate the overlay with the controller', 'コントローラーで操作'], swapAB: ['Swap A / B (Nintendo layout)', 'A/B入替（任天堂配置）'],
  stickPointer: ['Right stick moves a pointer in the reader', '右スティックでポインタ操作'], pointerSpeed: ['Pointer speed', 'ポインタ速度'],
  theme: ['Theme', 'テーマ'], accent: ['Accent colour', 'アクセント色'], colours: ['Colours', '色'], font: ['Font', 'フォント'], fontScale: ['Text size', '文字サイズ'], radius: ['Corner roundness', '角の丸み'],
  panelOpacity: ['Window opacity', 'ウィンドウ不透明度'], backdrop: ['Screen behind the overlay', '背景の画面'], bdNone: ['Unchanged', 'そのまま'], bdDim: ['Dim', '暗く'], bdBlur: ['Blur + dim', 'ぼかし＋暗く'],
  dimAmount: ['Dim amount', '暗さ'], blurAmount: ['Blur amount', 'ぼかし量'], readerDim: ['Dim while reading', '読み取り中の暗さ'],
  backgrounds: ['Background images', '背景画像'], bgDashboard: ['Dashboard', 'ダッシュボード'], bgMini: ['Half panel', 'ハーフパネル'], bgPopup: ['Word popup', '単語ポップアップ'],
  backgroundTint: ['Image tint', '画像の色かぶせ'], animations: ['Animations', 'アニメーション'], animStyle: ['Animation style', 'アニメーションの種類'],
  animOff: ['Off', 'なし'], animFast: ['Fast', '速い'], animNormal: ['Normal', '普通'], animSlow: ['Slow', '遅い'],
  styleFade: ['Fade', 'フェード'], styleSlide: ['Slide', 'スライド'], styleScale: ['Zoom', 'ズーム'], stylePop: ['Pop', 'ポップ'],
  dashAnchor: ['Dashboard position', 'ダッシュボードの位置'], dashSize: ['Dashboard size', 'ダッシュボードの大きさ'], miniAnchor: ['Half panel position', 'ハーフパネルの位置'], miniSize: ['Half panel size', 'ハーフパネルの大きさ'],
  shortcutView: ['Shortcuts open', 'ショートカットで開く表示'], viewHalf: ['Half panel', 'ハーフパネル'], viewFull: ['Full dashboard', '全体ダッシュボード'],
  sizePreset: ['Half panel size preset', 'サイズのプリセット'], szThird: ['⅓', '⅓'], szHalf: ['½', '½'], szTwoThirds: ['⅔', '⅔'], szFull: ['Full', '全幅'],
  panelMoved: ['The half panel was moved by hand', 'ハーフパネルは手動で移動されています'], resetPos: ['Dock it again', '元の位置に戻す'],
  overlayViews: ['Overlay views', 'オーバーレイの表示'],
  width: ['Width', '幅'], height: ['Height', '高さ'], anCenter: ['Center', '中央'], anLeft: ['Left', '左'], anRight: ['Right', '右'], anTop: ['Top', '上'], anBottom: ['Bottom', '下'], anFull: ['Full screen', '全画面'],
  sidebarSide: ['Tool list side', 'ツール一覧の位置'], sidebarStyle: ['Tool list style', 'ツール一覧の表示'], sbFull: ['Icon + name', 'アイコン＋名前'], sbCompact: ['Icon only', 'アイコンのみ'],
  toolsOrder: ['Tools (order and visibility)', 'ツール（順番と表示）'], up: ['Up', '上へ'], down: ['Down', '下へ'],
  popupPosition: ['Word popup position', 'ポップアップの位置'], popAuto: ['Auto', '自動'], popAbove: ['Above the word', '単語の上'], popBelow: ['Below the word', '単語の下'],
  popupWidth: ['Popup width', 'ポップアップの幅'], popupMeanings: ['Meanings shown in the popup', 'ポップアップの意味の数'], highlightStyle: ['Highlight style', 'ハイライトの種類'],
  hlBox: ['Box', '枠'], hlUnderline: ['Underline', '下線'], hlGlow: ['Glow', '光'],
  ocrLanguage: ['Text language on screen', '画面の言語'], ocrScale: ['OCR upscale (small text)', 'OCR拡大（小さい文字用）'], readerRefreshMs: ['Read the screen again every', '画面の読み直し間隔'],
  hideFromCapture: ['Hide the overlay from screenshots and streams', 'スクショ・配信にオーバーレイを映さない'], readerShowFurigana: ['Furigana in the popup', 'ポップアップにふりがな'],
  readerAutoCopy: ['Copy each selected word', '選択した単語を自動コピー'], readerHoverSelect: ['Select the word under the mouse', 'マウスの下の単語を選択'], readerShowTokens: ['Outline every word', 'すべての単語に枠'],
  dictDir: ['Dictionary folder', '辞書フォルダ'], includeNames: ['Include names (JMnedict)', '人名・地名を含める'], sentenceCount: ['Example sentences per search', '検索ごとの例文数'],
  showRomaji: ['Show romaji', 'ローマ字を表示'], historyEnabled: ['Keep history', '履歴を保存'],
  translateEngine: ['Translation engine', '翻訳エンジン'], translateAuto: ['Translate while typing', '入力中に翻訳'], installed: ['Installed', 'インストール済み'], notInstalled: ['Not downloaded', '未ダウンロード'],
  aiBackend: ['AI server', 'AIサーバー'], aiUrl: ['Server address', 'サーバーのアドレス'], aiModel: ['Model', 'モデル'], aiSystemPrompt: ['System prompt', 'システムプロンプト'],
  aiAnswerLanguage: ['Answer language', '回答の言語'], aiAnswerLength: ['Answer length', '回答の長さ'], aiTemperature: ['Creativity (temperature)', '創造性（温度）'],
  aiUseDictionary: ['Give the AI dictionary entries (more accurate)', 'AIに辞書情報を渡す（正確）'], aiThink: ['Allow thinking (slower)', '思考モード（遅い）'], aiKeepAlive: ['Keep model loaded for', 'モデルを保持する時間'],
  lenShort: ['Short', '短い'], lenMedium: ['Medium', '普通'], lenLong: ['Long', '長い'], lenUnlimited: ['Unlimited', '無制限'], installModel: ['Install a model', 'モデルをインストール'],
  kotobaSignIn: ['Sign in with Discord', 'Discordでログイン'], kotobaSignOut: ['Sign out', 'ログアウト'], kotobaLoad: ['Load my decks', '自分のデッキを読み込む'],
  kotobaLink: ['Paste a deck link…', 'デッキのリンクを貼り付け…'], kotobaActive: ['New words go to', '新しい単語の追加先'],
  kotobaHelp: ['Adds words from the screen reader to your KotobaWeb custom decks: question = word, answers = readings, comment = meaning. This is the only feature that needs internet.',
    'スクリーンリーダーの単語をKotobaWebのカスタムデッキに追加します（問題＝単語、答え＝読み、コメント＝意味）。インターネットが必要な唯一の機能です。'],
  resetSection: ['Reset this section', 'このセクションをリセット'], saved: ['Saved', '保存しました'],
  offlineNote: ['Everything runs on this PC. After the one-time downloads, no internet is needed (except Kotoba).', 'すべてこのPCで動作します。初回ダウンロード後はインターネット不要です（Kotobaを除く）。'],
};

export function lang() { return store.settings?.uiLanguage || 'mixed'; }

/** Interface text (sentences, descriptions, messages). */
export function t(key) {
  const s = S[key];
  if (!s) return key;
  return lang() === 'ja' ? s[1] : s[0];
}

/** Button / label text. */
export function tb(key) {
  const s = S[key];
  if (!s) return key;
  return lang() === 'en' ? s[0] : s[1];
}

/** English hint shown under Japanese buttons in mixed mode. */
export function hint(key) {
  const s = S[key];
  if (!s || lang() !== 'mixed' || !store.settings?.buttonHints) return '';
  return s[0] === s[1] ? '' : s[0];
}

/** Button label with optional hint. */
export function L({ k }) {
  const hn = hint(k);
  return hn ? html`<span class="lbl"><span>${tb(k)}</span><small>${hn}</small></span>` : html`<span class="lbl">${tb(k)}</span>`;
}

/** Setting label: Japanese/English per mode, plus the English hint in mixed mode. */
export function lh(k) {
  const hn = hint(k);
  return hn ? html`<span class="lh">${tb(k)}<small>${hn}</small></span>` : tb(k);
}

/** Pick between two literals by interface language. */
export const tt = (en, ja) => (lang() === 'ja' ? ja : en);
