'use strict';
// Turns raw OCR output into selectable lines: text, a box per character, and dictionary tokens.
const K = require('./dict/kana');

const isLatin = (c) => /[A-Za-z0-9]/.test(c);

/**
 * @param ocr   helper result: { lines: [{ words: [{t,x,y,w,h}] }], w, h }  (physical px of the captured rect)
 * @param dict  Dictionary or null
 * @param scale display scale factor (physical px -> DIP)
 */
function buildReaderData(ocr, dict, scale) {
  const lines = [];
  for (const l of ocr.lines || []) {
    const words = (l.words || []).filter((w) => w.t && w.t.trim());
    if (!words.length) continue;
    // vertical text: words stacked top-to-bottom
    const minX = Math.min(...words.map((w) => w.x)), maxX = Math.max(...words.map((w) => w.x + w.w));
    const minY = Math.min(...words.map((w) => w.y)), maxY = Math.max(...words.map((w) => w.y + w.h));
    const vertical = words.length > 1 && (maxY - minY) > (maxX - minX) * 2.2;
    let text = '';
    const boxes = [];
    let prev = null;
    for (const w of words) {
      const chars = [...w.t];
      if (prev && isLatin(prev.t[prev.t.length - 1]) && isLatin(chars[0])) {
        // keep the space between latin words, give it a box spanning the gap
        text += ' ';
        boxes.push({ x: (prev.x + prev.w) / scale, y: w.y / scale, w: Math.max(1, w.x - prev.x - prev.w) / scale, h: w.h / scale });
      }
      const n = chars.length;
      chars.forEach((c, i) => {
        const vert = vertical || (n > 1 && w.h > w.w * 1.6);
        const b = vert
          ? { x: w.x, y: w.y + (w.h * i) / n, w: w.w, h: w.h / n }
          : { x: w.x + (w.w * i) / n, y: w.y, w: w.w / n, h: w.h };
        // a surrogate pair is one character but two UTF-16 code units: give both the same box
        for (let k = 0; k < c.length; k++) boxes.push({ x: b.x / scale, y: b.y / scale, w: b.w / scale, h: b.h / scale });
        text += c;
      });
      prev = w;
    }
    const norm = K.normalizeOcr(text);
    const x = minX / scale, y = minY / scale;
    lines.push({ text: norm, boxes, vertical, x, y, w: (maxX - minX) / scale, h: (maxY - minY) / scale });
  }
  // reading order: top-to-bottom, then left-to-right (right-to-left for vertical columns)
  lines.sort((a, b) => {
    if (a.vertical && b.vertical) return b.x - a.x;
    const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (overlap > Math.min(a.h, b.h) * 0.5) return a.x - b.x;
    return a.y - b.y;
  });
  for (const ln of lines) {
    ln.tokens = dict ? dict.tokenize(ln.text) : simpleTokens(ln.text);
  }
  return { lines, text: joinText(lines) };
}

function simpleTokens(text) {
  const out = [];
  const re = /[\p{L}\p{N}ー々]+/gu;
  let m;
  while ((m = re.exec(text))) out.push({ start: m.index, end: m.index + m[0].length, surface: m[0], base: m[0], entryId: null });
  return out;
}

/** Plain text for the Screen text panel: lines of one paragraph are joined. */
function joinText(lines, join = true) {
  let out = '';
  let prev = null;
  for (const l of lines) {
    if (prev) {
      const gap = l.y - (prev.y + prev.h);
      const sameBlock = join && !l.vertical && !prev.vertical && gap >= -2 && gap < Math.max(prev.h, l.h) * 0.9 && Math.abs(l.x - prev.x) < Math.max(prev.h, l.h) * 3;
      if (sameBlock) {
        const a = prev.text[prev.text.length - 1] || '', b = l.text[0] || '';
        out += isLatin(a) && isLatin(b) ? ' ' : '';
      } else out += '\n';
    }
    out += l.text;
    prev = l;
  }
  return out;
}

module.exports = { buildReaderData, joinText };
