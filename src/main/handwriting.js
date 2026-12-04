'use strict';
// Offline handwritten-kanji recognition.
//
// This is a port of the recogniser in KanjiCanvas by Dominik Klein (MIT licence,
// https://github.com/asdfjkl/kanjicanvas): moment normalisation, feature extraction at fixed
// intervals, then a coarse (end-point) and fine (whole-stroke) match against reference patterns
// using the stroke-mapping method from the paper it is based on. Only the reference patterns are
// taken from KanjiCanvas, and they are read as JSON data, never executed. The data file
// (ref-patterns.js, ~6.7 MB) lives in <dictDir>/handwriting.
const fs = require('fs');
const path = require('path');

// ------------------------------------------------------------------ normalisation
const m00 = (p) => p.reduce((s, st) => s + st.length, 0);
const m10 = (p) => p.reduce((s, st) => st.reduce((a, q) => a + q[0], s), 0);
const m01 = (p) => p.reduce((s, st) => st.reduce((a, q) => a + q[1], s), 0);
const mu20 = (p, xc) => p.reduce((s, st) => st.reduce((a, q) => a + (q[0] - xc) ** 2, s), 0);
const mu02 = (p, yc) => p.reduce((s, st) => st.reduce((a, q) => a + (q[1] - yc) ** 2, s), 0);
const aran = (w, h) => Math.sqrt(Math.sin((Math.PI / 2) * (h > w ? w / h : h / w)));

function momentNormalize(pattern) {
  const N = 256;
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const st of pattern) for (const [x, y] of st) {
    if (x < xMin) xMin = x; if (x > xMax) xMax = x;
    if (y < yMin) yMin = y; if (y > yMax) yMax = y;
  }
  const oldW = Math.abs(xMax - xMin), oldH = Math.abs(yMax - yMin);
  const r2 = aran(oldW, oldH);
  let aw = N, ah = N;
  if (oldH > oldW) aw = r2 * N; else ah = r2 * N;
  const xOff = (N - aw) / 2, yOff = (N - ah) / 2;
  const n0 = m00(pattern);
  const xc = m10(pattern) / n0, yc = m01(pattern) / n0;
  const alpha = aw / (4 * Math.sqrt(mu20(pattern, xc) / n0)) || 0;
  const beta = ah / (4 * Math.sqrt(mu02(pattern, yc) / n0)) || 0;
  return pattern.map((st) => st.map(([x, y]) => [alpha * (x - xc) + aw / 2 + xOff, beta * (y - yc) + ah / 2 + yOff]));
}

const euclid = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Resamples each stroke to points `interval` apart. */
function extractFeatures(pattern, interval) {
  return pattern.map((st) => {
    const out = [];
    let dist = 0;
    for (let j = 0; j < st.length; j++) {
      if (j === 0) out.push(st[0]);
      if (j > 0) dist += euclid(st[j - 1], st[j]);
      if (dist >= interval && j > 1) { dist -= interval; out.push(st[j]); }
    }
    if (out.length === 1) out.push(st[st.length - 1]);
    else if (dist > 0.75 * interval) out.push(st[st.length - 1]);
    return out;
  });
}

// ------------------------------------------------------------------ distances
const manhattan = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

function endPointDistance(p1, p2) {
  const l1 = p1 ? p1.length : 0, l2 = p2 ? p2.length : 0;
  if (!l1 || !l2) return 0;
  return manhattan(p1[0], p2[0]) + manhattan(p1[l1 - 1], p2[l2 - 1]);
}

function initialDistance(p1, p2) {
  const lmin = Math.min(p1.length, p2.length), lmax = Math.max(p1.length, p2.length);
  let d = 0;
  for (let i = 0; i < lmin; i++) d += manhattan(p1[i], p2[i]);
  return d * (lmax / lmin);
}

/** [longer, shorter, n, m] with n >= m (the paper's notation). */
function larger(p1, p2) {
  const l1 = p1 ? p1.length : 0, l2 = p2 ? p2.length : 0;
  return l1 < l2 ? [p2, p1, l2, l1] : [p1, p2, l1, l2];
}

function wholeWholeDistance(p1, p2) {
  const [k1, k2, n, m] = larger(p1, p2);
  let d = 0;
  for (let i = 0; i < m; i++) d += manhattan(k1[Math.trunc(Math.trunc(n / m) * i)], k2[i]);
  return Math.trunc(d / m);
}

// ------------------------------------------------------------------ stroke maps
function initStrokeMap(p1, p2, metric) {
  const [k1, k2, n, m] = larger(p1, p2);
  const map = new Array(n).fill(-1), free = new Array(n).fill(true);
  for (let i = 0; i < m; i++) {
    let minD = 1e7, minJ = -1;
    for (let j = 0; j < n; j++) if (free[j]) { const d = metric(k1[j], k2[i]); if (d < minD) { minD = d; minJ = j; } }
    free[minJ] = false;
    map[minJ] = i;
  }
  return map;
}

function getMap(p1, p2, metric) {
  const [k1, k2] = larger(p1, p2);
  const map = initStrokeMap(k1, k2, metric);
  for (let l = 0; l < 3; l++) {
    for (let i = 0; i < map.length; i++) {
      if (map[i] === -1) continue;
      let dii = metric(k1[i], k2[map[i]]);
      for (let j = 0; j < map.length; j++) {
        if (map[i] === -1) continue;
        if (map[j] !== -1) {
          const djj = metric(k1[j], k2[map[j]]);
          const dij = metric(k1[j], k2[map[i]]);
          const dji = metric(k1[i], k2[map[j]]);
          if (dji + dij < dii + djj) { const t = map[j]; map[j] = map[i]; map[i] = t; dii = dij; }
        } else {
          const dij = metric(k1[j], k2[map[i]]);
          if (dij < dii) { map[j] = map[i]; map[i] = -1; dii = dij; }
        }
      }
    }
  }
  return map;
}

function completeMap(p1, p2, metric, map) {
  const [k1, k2] = larger(p1, p2);
  if (!map.includes(-1)) return map;
  // fill unassigned strokes at the end and the beginning
  let lastUnassigned, mapLastTo = -1;
  for (let i = map.length - 1; i >= 0; i--) {
    if (map[i] === -1) lastUnassigned = i; else { mapLastTo = map[i]; break; }
  }
  if (lastUnassigned !== undefined) for (let i = lastUnassigned; i < map.length; i++) map[i] = mapLastTo;
  let firstUnassigned = -1, mapFirstTo = -1;
  for (let i = 0; i < map.length; i++) {
    if (map[i] === -1) firstUnassigned = i; else { mapFirstTo = map[i]; break; }
  }
  for (let i = 0; i <= firstUnassigned; i++) map[i] = mapFirstTo;
  // split runs of unassigned strokes between their neighbours where it fits best
  for (let i = 0; i < map.length; i++) {
    if (!(i + 1 < map.length && map[i + 1] === -1)) continue;
    const start = i;
    let stop = i + 1;
    while (stop < map.length && map[stop] === -1) stop++;
    let div = start, best = 1e6;
    for (let j = start; j < stop; j++) {
      let ab = k1[start];
      for (let t = start + 1; t <= j; t++) ab = ab.concat(k1[t]);
      let bc = k1[j + 1];
      for (let t = j + 2; t <= stop; t++) bc = bc.concat(k1[t]);
      const d = metric(ab, k2[map[start]]) + metric(bc, k2[map[stop]]);
      if (d < best) { div = j; best = d; }
    }
    for (let j = start; j <= div; j++) map[j] = map[start];
    for (let j = div + 1; j < stop; j++) map[j] = map[stop];
  }
  return map;
}

/** Walks runs of strokes mapped to the same counterpart. */
function eachRun(p1, p2, map, fn) {
  const [k1, k2, n] = larger(p1, p2);
  let d = 0, idx = 0;
  while (idx < n) {
    const target = k2[map[idx]];
    let stop = idx + 1;
    while (stop < map.length && map[stop] === map[idx]) stop++;
    let concat = k1[idx];
    for (let t = idx + 1; t < stop; t++) concat = concat.concat(k1[t]);
    d += fn(target, concat, stop - idx > 1);
    idx = stop;
  }
  return d;
}

const computeDistance = (p1, p2, metric, map) => eachRun(p1, p2, map, (a, b) => metric(a, b));

function computeWholeDistanceWeighted(p1, p2, map) {
  return eachRun(p1, p2, map, (target, concat, joined) => {
    let d = wholeWholeDistance(target, concat);
    if (joined) {
      let mm = target ? target.length : 0, nn = concat.length;
      if (nn < mm) [nn, mm] = [mm, nn];
      d *= nn / mm;
    }
    return d;
  });
}

// ------------------------------------------------------------------ recogniser
class Handwriting {
  constructor(dir) {
    this.dir = dir;
    this.refs = null;
  }

  file() { return path.join(this.dir, 'ref-patterns.js'); }
  available() { return fs.existsSync(this.file()); }

  /** Reads the reference patterns as data: the array literal after `KanjiCanvas.refPatterns =`. */
  load() {
    if (this.refs) return this.refs;
    if (!this.available()) throw new Error(`Handwriting data not found in ${this.dir}. Run "npm run build:data".`);
    const src = fs.readFileSync(this.file(), 'utf8');
    const at = src.indexOf('KanjiCanvas.refPatterns');
    if (at < 0) throw new Error('Unexpected handwriting data format');
    let body = src.slice(src.indexOf('[', at)).trim().replace(/;\s*$/, '');
    body = body.replace(/,\s*\]$/, ']'); // trailing comma before the closing bracket
    const refs = JSON.parse(body);
    this.refs = refs.filter((r) => Array.isArray(r) && typeof r[0] === 'string' && Array.isArray(r[2]));
    return this.refs;
  }

  /**
   * strokes: [[[x, y], …], …] in any coordinate space. Returns up to `max` characters, best first.
   */
  recognize(strokes, max = 20) {
    const refs = this.load();
    const pattern = (strokes || []).filter((s) => Array.isArray(s) && s.length).map((s) => s.map((p) => [+p[0], +p[1]]));
    if (!pattern.length) return [];
    for (const s of pattern) if (s.length === 1) s.push([s[0][0] + 1, s[0][1] + 1]); // a dot
    const feats = extractFeatures(momentNormalize(pattern), 20);
    const n = feats.length;
    // coarse: end points only, over every pattern with a similar stroke count
    const coarse = [];
    for (let i = 0; i < refs.length; i++) {
      const [, len, ref] = refs[i];
      if (!(n < len + 2 && n > len - 3)) continue;
      let map = getMap(ref, feats, endPointDistance);
      map = completeMap(ref, feats, endPointDistance, map);
      const d = computeDistance(ref, feats, endPointDistance, map);
      const lo = Math.min(len, ref.length), hi = Math.max(len, ref.length);
      coarse.push([i, d * (lo / hi)]);
    }
    coarse.sort((a, b) => a[1] - b[1]);
    // fine: whole-stroke shapes for the best 100
    const fine = [];
    for (const [j] of coarse.slice(0, 100)) {
      const ref = refs[j][2];
      let map = getMap(ref, feats, initialDistance);
      map = completeMap(ref, feats, wholeWholeDistance, map);
      fine.push([j, computeWholeDistanceWeighted(ref, feats, map) / Math.min(ref.length, n)]);
    }
    fine.sort((a, b) => a[1] - b[1]);
    const out = [];
    for (const [j] of fine) {
      const c = refs[j][0];
      if (!out.includes(c)) out.push(c);
      if (out.length >= max) break;
    }
    return out;
  }
}

module.exports = { Handwriting };
