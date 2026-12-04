'use strict';
// Kana / romaji helpers (ported from Below Dict 2.0)

const inR = (c, a, b) => c >= a && c <= b;
const isHiragana = (c) => inR(c, 'ぁ', 'ゟ');
const isKatakana = (c) => inR(c, '゠', 'ヿ') || inR(c, 'ㇰ', 'ㇿ') || inR(c, 'ｦ', 'ﾟ');
const isKana = (c) => isHiragana(c) || isKatakana(c);
function isKanjiCp(cp) {
  return (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x20000 && cp <= 0x2ffff) ||
    (cp >= 0xf900 && cp <= 0xfaff) || cp === 0x3005 || cp === 0x3006 || cp === 0x30f6;
}
const isKanji = (c) => c != null && isKanjiCp(c.codePointAt(0));
const isSurrogate = (c) => { const x = c.charCodeAt(0); return x >= 0xd800 && x <= 0xdfff; };
const hasJapanese = (s) => [...s].some((c) => isKana(c) || isKanji(c));
const hasKanji = (s) => [...s].some(isKanji);
const isWordChar = (c) => isKana(c) || isKanji(c) || c === 'ー' || c === '々' || isSurrogate(c);

function toHiragana(s) {
  let o = '';
  for (const c of s) o += inR(c, 'ァ', 'ヶ') ? String.fromCharCode(c.charCodeAt(0) - 0x60) : c;
  return o;
}
function toKatakana(s) {
  let o = '';
  for (const c of s) o += inR(c, 'ぁ', 'ゖ') ? String.fromCharCode(c.charCodeAt(0) + 0x60) : c;
  return o;
}
function normalizeInput(s) {
  let o = '';
  for (const c of s) {
    if (inR(c, '！', '～')) o += String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    else if (c === '　') o += ' ';
    else o += c;
  }
  return o.trim().replace(/\s+/g, ' ');
}
/** OCR slips: a dash / 一 right after katakana is really the long-vowel mark ー. */
function normalizeOcr(s) {
  let o = '';
  for (const c of s) {
    const prev = o[o.length - 1];
    if (prev && isKatakana(prev) && prev !== '・' && '-－‐‑–—―一ｰ~〜'.includes(c)) o += 'ー';
    else o += c;
  }
  return o;
}

const ROWS = [
  ['a', 'あ'], ['i', 'い'], ['u', 'う'], ['e', 'え'], ['o', 'お'],
  ['ka', 'か'], ['ki', 'き'], ['ku', 'く'], ['ke', 'け'], ['ko', 'こ'],
  ['sa', 'さ'], ['shi', 'し'], ['si', 'し'], ['su', 'す'], ['se', 'せ'], ['so', 'そ'],
  ['ta', 'た'], ['chi', 'ち'], ['ti', 'ち'], ['tsu', 'つ'], ['tu', 'つ'], ['te', 'て'], ['to', 'と'],
  ['na', 'な'], ['ni', 'に'], ['nu', 'ぬ'], ['ne', 'ね'], ['no', 'の'],
  ['ha', 'は'], ['hi', 'ひ'], ['fu', 'ふ'], ['hu', 'ふ'], ['he', 'へ'], ['ho', 'ほ'],
  ['ma', 'ま'], ['mi', 'み'], ['mu', 'む'], ['me', 'め'], ['mo', 'も'],
  ['ya', 'や'], ['yu', 'ゆ'], ['yo', 'よ'], ['ye', 'いぇ'],
  ['ra', 'ら'], ['ri', 'り'], ['ru', 'る'], ['re', 'れ'], ['ro', 'ろ'],
  ['la', 'ら'], ['li', 'り'], ['lu', 'る'], ['le', 'れ'], ['lo', 'ろ'],
  ['wa', 'わ'], ['wi', 'うぃ'], ['we', 'うぇ'], ['wo', 'を'], ['wu', 'う'],
  ['ga', 'が'], ['gi', 'ぎ'], ['gu', 'ぐ'], ['ge', 'げ'], ['go', 'ご'],
  ['za', 'ざ'], ['ji', 'じ'], ['zi', 'じ'], ['zu', 'ず'], ['ze', 'ぜ'], ['zo', 'ぞ'],
  ['da', 'だ'], ['di', 'ぢ'], ['du', 'づ'], ['dzu', 'づ'], ['de', 'で'], ['do', 'ど'],
  ['ba', 'ば'], ['bi', 'び'], ['bu', 'ぶ'], ['be', 'べ'], ['bo', 'ぼ'],
  ['pa', 'ぱ'], ['pi', 'ぴ'], ['pu', 'ぷ'], ['pe', 'ぺ'], ['po', 'ぽ'],
  ['va', 'ゔぁ'], ['vi', 'ゔぃ'], ['vu', 'ゔ'], ['ve', 'ゔぇ'], ['vo', 'ゔぉ'],
  ['fa', 'ふぁ'], ['fi', 'ふぃ'], ['fe', 'ふぇ'], ['fo', 'ふぉ'], ['fyu', 'ふゅ'],
  ['ja', 'じゃ'], ['ju', 'じゅ'], ['jo', 'じょ'], ['je', 'じぇ'],
  ['jya', 'じゃ'], ['jyu', 'じゅ'], ['jyo', 'じょ'], ['zya', 'じゃ'], ['zyu', 'じゅ'], ['zyo', 'じょ'],
  ['sha', 'しゃ'], ['shu', 'しゅ'], ['sho', 'しょ'], ['she', 'しぇ'], ['sya', 'しゃ'], ['syu', 'しゅ'], ['syo', 'しょ'],
  ['cha', 'ちゃ'], ['chu', 'ちゅ'], ['cho', 'ちょ'], ['che', 'ちぇ'], ['tya', 'ちゃ'], ['tyu', 'ちゅ'], ['tyo', 'ちょ'],
  ['cya', 'ちゃ'], ['cyu', 'ちゅ'], ['cyo', 'ちょ'],
  ['dya', 'ぢゃ'], ['dyu', 'ぢゅ'], ['dyo', 'ぢょ'],
  ['thi', 'てぃ'], ['dhi', 'でぃ'], ['tsa', 'つぁ'], ['tse', 'つぇ'], ['tso', 'つぉ'], ['twu', 'とぅ'], ['dwu', 'どぅ'],
  ['xa', 'ぁ'], ['xi', 'ぃ'], ['xu', 'ぅ'], ['xe', 'ぇ'], ['xo', 'ぉ'], ['xya', 'ゃ'], ['xyu', 'ゅ'], ['xyo', 'ょ'],
  ['xtu', 'っ'], ['xtsu', 'っ'], ['ltu', 'っ'], ['xwa', 'ゎ'], ['xka', 'ゕ'], ['xke', 'ゖ'],
  ["n'", 'ん'], ['-', 'ー'],
];
const ROMA = new Map(ROWS);
for (const [c, i] of Object.entries({ k: 'き', g: 'ぎ', n: 'に', h: 'ひ', b: 'び', p: 'ぴ', m: 'み', r: 'り', l: 'り' })) {
  ROMA.set(c + 'ya', i + 'ゃ'); ROMA.set(c + 'yu', i + 'ゅ'); ROMA.set(c + 'yo', i + 'ょ'); ROMA.set(c + 'ye', i + 'ぇ');
}
const MACRON = { ā: 'aa', ī: 'ii', ū: 'uu', ē: 'ee', ō: 'ou', â: 'aa', î: 'ii', û: 'uu', ê: 'ee', ô: 'ou' };

function romajiToHiragana(input) {
  let s = [...input.toLowerCase()].map((c) => MACRON[c] ?? c).join('').replace(/ /g, '');
  if (!s) return null;
  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (isKana(c) || c === 'ー' || c === '*' || c === '?') { out += c; i++; continue; }
    if (i + 1 < s.length && c === s[i + 1] && 'bcdfghjklmpqrstvwxyz'.includes(c)) { out += 'っ'; i++; continue; }
    if (c === 't' && s[i + 1] === 'c' && s[i + 2] === 'h') { out += 'っ'; i++; continue; }
    if (c === 'n' && s[i + 1] === 'n') { out += 'ん'; i += (i + 2 < s.length && 'aiueoy'.includes(s[i + 2])) ? 1 : 2; continue; }
    let matched = false;
    for (let len = 4; len >= 1; len--) {
      if (i + len > s.length) continue;
      const k = ROMA.get(s.substr(i, len));
      if (k == null) continue;
      out += k; i += len; matched = true; break;
    }
    if (matched) continue;
    if (c === 'n' || (c === 'm' && 'bmp'.includes(s[i + 1] ?? ''))) { out += 'ん'; i++; continue; }
    return null;
  }
  return out;
}
const looksLikeRomaji = (s) => s.trim() !== '' && [...s].every((c) => (/\p{L}/u.test(c) && c.charCodeAt(0) < 0x250) || " '-*?".includes(c));

let KANA_ROMA = null;
function kanaRoma() {
  if (KANA_ROMA) return KANA_ROMA;
  const m = new Map();
  const worse = new Set(['si', 'ti', 'tu', 'hu', 'zi', 'di', 'du', 'sya', 'syu', 'syo', 'tya', 'tyu', 'tyo', 'zya', 'zyu', 'zyo', 'jya', 'jyu', 'jyo', 'cya', 'cyu', 'cyo', 'dzu', 'wu']);
  for (const [k, v] of ROMA) {
    if (!v || k.length > 3 || k.startsWith('x') || k.startsWith('l') || k === "n'") continue;
    const prefer = !worse.has(k);
    if (prefer || !m.has(v)) if (!m.has(v) || (prefer && m.get(v).length >= k.length)) m.set(v, k);
  }
  m.set('ん', 'n'); m.set('を', 'o'); m.set('ー', '-');
  return (KANA_ROMA = m);
}
function toRomaji(kana) {
  const m = kanaRoma();
  const s = toHiragana(kana);
  let sb = '';
  let i = 0;
  let gem = false;
  while (i < s.length) {
    if (s[i] === 'っ') { gem = true; i++; continue; }
    let piece = null;
    if (i + 1 < s.length && m.has(s.substr(i, 2))) { piece = m.get(s.substr(i, 2)); i += 2; }
    if (piece == null) { piece = m.get(s[i]) ?? s[i]; i++; }
    if (gem) { if (piece.startsWith('ch')) sb += 't'; else if (/[a-z]/.test(piece[0])) sb += piece[0]; gem = false; }
    if (piece === '-' && sb) { sb += sb[sb.length - 1]; continue; }
    if (sb.endsWith('n') && piece && 'aiueoy'.includes(piece[0])) sb += "'";
    sb += piece;
  }
  return sb;
}

module.exports = {
  isHiragana, isKatakana, isKana, isKanji, isKanjiCp, hasJapanese, hasKanji, isWordChar,
  toHiragana, toKatakana, normalizeInput, normalizeOcr, romajiToHiragana, looksLikeRomaji, toRomaji,
};
