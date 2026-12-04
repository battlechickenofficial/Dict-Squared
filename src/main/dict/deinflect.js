'use strict';
// Turns conjugated Japanese (食べなかった, 行きます, 高くない …) back into dictionary forms.
// Rule tables ported from Below Dict 2.0.

const V1 = 1, V5 = 2, VS = 4, VK = 8, ADJ_I = 16;

function build() {
  const r = [];
  const add = (from, to, inType, outType, name) => r.push({ from, to, inType, outType, name });
  const godan = [
    ['う', 'わ', 'い', 'え', 'お', 'って', 'った'], ['く', 'か', 'き', 'け', 'こ', 'いて', 'いた'],
    ['ぐ', 'が', 'ぎ', 'げ', 'ご', 'いで', 'いだ'], ['す', 'さ', 'し', 'せ', 'そ', 'して', 'した'],
    ['つ', 'た', 'ち', 'て', 'と', 'って', 'った'], ['ぬ', 'な', 'に', 'ね', 'の', 'んで', 'んだ'],
    ['ぶ', 'ば', 'び', 'べ', 'ぼ', 'んで', 'んだ'], ['む', 'ま', 'み', 'め', 'も', 'んで', 'んだ'],
    ['る', 'ら', 'り', 'れ', 'ろ', 'って', 'った'],
  ];
  const teAux = [['いる', V1], ['る', V1], ['しまう', V5], ['おく', V5], ['ある', V5], ['みる', V1], ['いく', V5], ['くる', VK], ['あげる', V1], ['くれる', V1], ['もらう', V5]];
  for (const [u, a, i, e, o, te, ta] of godan) {
    const g = (from, inT, name) => add(from, u, inT, V5, name);
    g(a + 'ない', ADJ_I, 'negative'); g(a + 'ず', 0, '-zu'); g(a + 'ずに', 0, '-zu ni'); g(a + 'ぬ', 0, '-nu'); g(a + 'ん', 0, 'negative (colloquial)');
    g(a + 'れる', V1, 'passive'); g(a + 'せる', V1, 'causative'); g(a + 'す', V5, 'causative (short)'); g(a + 'される', V1, 'causative passive');
    g(i, 0, 'masu stem'); g(i + 'ます', 0, 'polite'); g(i + 'ません', 0, 'polite negative'); g(i + 'ました', 0, 'polite past');
    g(i + 'ませんでした', 0, 'polite past negative'); g(i + 'ましょう', 0, 'polite volitional'); g(i + 'まして', 0, 'polite te');
    g(i + 'たい', ADJ_I, 'want to'); g(i + 'たがる', V5, 'want to (3rd person)'); g(i + 'そう', 0, 'looks like'); g(i + 'ながら', 0, 'while');
    g(i + 'なさい', 0, 'polite command'); g(i + 'すぎる', V1, 'too much'); g(i + 'やすい', ADJ_I, 'easy to'); g(i + 'にくい', ADJ_I, 'hard to');
    g(e, 0, 'imperative'); g(e + 'る', V1, 'potential'); g(e + 'ば', 0, 'conditional'); g(o + 'う', 0, 'volitional');
    g(te, 0, 'te'); g(ta, 0, 'past'); g(ta + 'ら', 0, '-tara'); g(ta + 'り', 0, '-tari');
    for (const [aux, t] of teAux) g(te + aux, t, 'te + ' + aux);
    const voiced = te.endsWith('で');
    g(te.slice(0, -1) + (voiced ? 'じゃう' : 'ちゃう'), V5, '-chau');
    g(te.slice(0, -1) + (voiced ? 'どく' : 'とく'), V5, '-toku');
    g(te + 'ください', 0, 'please');
  }
  for (const base of ['いく', '行く']) {
    const st = base.slice(0, -1);
    add(st + 'って', base, 0, V5, 'te'); add(st + 'った', base, 0, V5, 'past');
    add(st + 'ったら', base, 0, V5, '-tara'); add(st + 'ったり', base, 0, V5, '-tari');
    for (const [aux, t] of teAux) add(st + 'って' + aux, base, t, V5, 'te + ' + aux);
    add(st + 'っちゃう', base, V5, V5, '-chau');
  }
  const ich = (s, inT, name) => add(s, 'る', inT, V1, name);
  ich('ない', ADJ_I, 'negative'); ich('ず', 0, '-zu'); ich('ずに', 0, '-zu ni'); ich('ぬ', 0, '-nu'); ich('ん', 0, 'negative (colloquial)');
  ich('られる', V1, 'passive/potential'); ich('れる', V1, 'potential (ra-nuki)'); ich('させる', V1, 'causative'); ich('さす', V5, 'causative (short)');
  ich('させられる', V1, 'causative passive'); ich('', 0, 'masu stem');
  ich('ます', 0, 'polite'); ich('ません', 0, 'polite negative'); ich('ました', 0, 'polite past'); ich('ませんでした', 0, 'polite past negative');
  ich('ましょう', 0, 'polite volitional'); ich('まして', 0, 'polite te');
  ich('たい', ADJ_I, 'want to'); ich('たがる', V5, 'want to (3rd person)'); ich('そう', 0, 'looks like'); ich('ながら', 0, 'while'); ich('なさい', 0, 'polite command');
  ich('すぎる', V1, 'too much'); ich('やすい', ADJ_I, 'easy to'); ich('にくい', ADJ_I, 'hard to');
  ich('ろ', 0, 'imperative'); ich('よ', 0, 'imperative'); ich('れば', 0, 'conditional'); ich('よう', 0, 'volitional');
  ich('て', 0, 'te'); ich('た', 0, 'past'); ich('たら', 0, '-tara'); ich('たり', 0, '-tari');
  for (const [aux, t] of teAux) ich('て' + aux, t, 'te + ' + aux);
  ich('ちゃう', V5, '-chau'); ich('とく', V5, '-toku'); ich('てください', 0, 'please');

  const suru = (f, inT, name) => add(f, 'する', inT, VS, name);
  suru('しない', ADJ_I, 'negative'); suru('せず', 0, '-zu'); suru('せずに', 0, '-zu ni'); suru('せん', 0, 'negative (colloquial)');
  suru('される', V1, 'passive'); suru('させる', V1, 'causative'); suru('させられる', V1, 'causative passive'); suru('できる', V1, 'potential');
  suru('し', 0, 'masu stem'); suru('します', 0, 'polite'); suru('しません', 0, 'polite negative'); suru('しました', 0, 'polite past');
  suru('しませんでした', 0, 'polite past negative'); suru('しましょう', 0, 'polite volitional'); suru('しまして', 0, 'polite te');
  suru('したい', ADJ_I, 'want to'); suru('しそう', 0, 'looks like'); suru('しながら', 0, 'while'); suru('しなさい', 0, 'polite command');
  suru('しすぎる', V1, 'too much'); suru('しろ', 0, 'imperative'); suru('せよ', 0, 'imperative'); suru('すれば', 0, 'conditional'); suru('しよう', 0, 'volitional');
  suru('して', 0, 'te'); suru('した', 0, 'past'); suru('したら', 0, '-tara'); suru('したり', 0, '-tari');
  for (const [aux, t] of teAux) suru('して' + aux, t, 'te + ' + aux);
  suru('しちゃう', V5, '-chau'); suru('しとく', V5, '-toku'); suru('してください', 0, 'please');

  for (const [k, ko, ki, ku] of [['くる', 'こ', 'き', 'く'], ['来る', '来', '来', '来']]) {
    const kuru = (f, inT, name) => add(f, k, inT, VK, name);
    kuru(ko + 'ない', ADJ_I, 'negative'); kuru(ko + 'ず', 0, '-zu'); kuru(ko + 'られる', V1, 'passive/potential'); kuru(ko + 'れる', V1, 'potential');
    kuru(ko + 'させる', V1, 'causative'); kuru(ki + 'ます', 0, 'polite'); kuru(ki + 'ません', 0, 'polite negative'); kuru(ki + 'ました', 0, 'polite past');
    kuru(ki + 'ませんでした', 0, 'polite past negative'); kuru(ki + 'ましょう', 0, 'polite volitional'); kuru(ki + 'たい', ADJ_I, 'want to');
    kuru(ki + 'て', 0, 'te'); kuru(ki + 'た', 0, 'past'); kuru(ki + 'たら', 0, '-tara'); kuru(ki + 'たり', 0, '-tari'); kuru(ki + 'そう', 0, 'looks like');
    kuru(ko + 'い', 0, 'imperative'); kuru(ku + 'れば', 0, 'conditional'); kuru(ko + 'よう', 0, 'volitional');
    for (const [aux, t] of teAux) kuru(ki + 'て' + aux, t, 'te + ' + aux);
    kuru(ki + 'ちゃう', V5, '-chau');
  }
  const adj = (f, inT, name) => add(f, 'い', inT, ADJ_I, name);
  adj('くない', ADJ_I, 'negative'); adj('かった', 0, 'past'); adj('くて', 0, 'te'); adj('く', 0, 'adverb'); adj('ければ', 0, 'conditional');
  adj('かったら', 0, '-tara'); adj('かったり', 0, '-tari'); adj('さ', 0, 'noun (-sa)'); adj('そう', 0, 'looks like'); adj('すぎる', V1, 'too much');
  adj('くなる', V5, 'become'); adj('くする', VS, 'make'); adj('かろう', 0, 'volitional'); adj('き', 0, 'classical attributive');
  adj('くありません', 0, 'polite negative'); adj('くありませんでした', 0, 'polite past negative'); adj('げ', 0, '-ge');
  add('よくない', 'いい', ADJ_I, ADJ_I, 'negative'); add('よかった', 'いい', 0, ADJ_I, 'past'); add('よくて', 'いい', 0, ADJ_I, 'te');
  add('よければ', 'いい', 0, ADJ_I, 'conditional'); add('よく', 'いい', 0, ADJ_I, 'adverb');
  add('なかった', 'ない', 0, ADJ_I, 'past'); add('なくて', 'ない', 0, ADJ_I, 'te'); add('なければ', 'ない', 0, ADJ_I, 'conditional');
  add('なきゃ', 'ない', 0, ADJ_I, 'must (colloquial)'); add('なくちゃ', 'ない', 0, ADJ_I, 'must (colloquial)'); add('ないで', 'ない', 0, ADJ_I, 'without');
  add('たかった', 'たい', 0, ADJ_I, 'past'); add('たくない', 'たい', ADJ_I, ADJ_I, 'negative'); add('たくて', 'たい', 0, ADJ_I, 'te');
  add('てた', 'てる', 0, V1, 'past'); add('てない', 'てる', ADJ_I, V1, 'negative'); add('てます', 'てる', 0, V1, 'polite');
  add('でた', 'でる', 0, V1, 'past'); add('でない', 'でる', ADJ_I, V1, 'negative');
  add('ちゃった', 'ちゃう', 0, V5, 'past'); add('じゃった', 'じゃう', 0, V5, 'past');
  return r;
}

const RULES = build();
const BY_LAST = new Map();
for (const rule of RULES) {
  if (!rule.from) continue;
  const k = rule.from[rule.from.length - 1];
  if (!BY_LAST.has(k)) BY_LAST.set(k, []);
  BY_LAST.get(k).push(rule);
}
const STEM_RULES = RULES.filter((r) => !r.from);

/** All plausible dictionary forms for `word`, including `word` itself: [{term, type, reasons}] */
function deinflect(word) {
  const results = [{ term: word, type: 0, reasons: [] }];
  const seen = new Set([word + '#0']);
  let i = 0;
  while (i < results.length && results.length < 400) {
    const cur = results[i++];
    if (cur.reasons.length >= 7) continue;
    const t = cur.term;
    if (!t) continue;
    const cands = (BY_LAST.get(t[t.length - 1]) || []).concat(t.length >= 2 ? STEM_RULES : []);
    for (const rule of cands) {
      if (rule.from && !t.endsWith(rule.from)) continue;
      if (cur.type !== 0 && (rule.inType === 0 || (cur.type & rule.inType) === 0)) continue;
      const base = t.slice(0, t.length - rule.from.length) + rule.to;
      if (!rule.from && base.length <= rule.to.length) continue;
      if (!base || base === t) continue;
      const key = base + '#' + rule.outType;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({ term: base, type: rule.outType, reasons: cur.reasons.concat(rule.name) });
    }
  }
  return results;
}

function posMatches(type, pos) {
  if (type === 0) return true;
  for (const p of pos) {
    if (type & V1 && (p === 'v1' || p === 'v1-s')) return true;
    if (type & V5 && p.startsWith('v5')) return true;
    if (type & VS && (p.startsWith('vs') || p === 'vz')) return true;
    if (type & VK && p === 'vk') return true;
    if (type & ADJ_I && (p === 'adj-i' || p === 'adj-ix')) return true;
  }
  return false;
}

module.exports = { deinflect, posMatches, V1, V5, VS, VK, ADJ_I };
