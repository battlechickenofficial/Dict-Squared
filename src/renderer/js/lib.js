// Small shared toolkit: Preact + htm, a global store, IPC helpers.
import { h, render, Fragment } from 'preact';
import { useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect } from 'preact/hooks';
import htm from 'htm';

export const html = htm.bind(h);
export { h, render, Fragment, useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect };

export const api = window.dsq;
export const call = (ch, ...a) => api.call(ch, ...a);
/** True in the normal application window (false in the game overlay). */
export const IS_APP = !!api.isApp;

// ------------------------------------------------------------------ global store
const listeners = new Set();
export const store = {
  open: false,
  closing: false,
  view: 'dashboard',     // 'dashboard' (full) | 'half' (docked panel) | 'reader' | 'mini' (half panel over the reader)
  tool: 'home',
  settings: null,
  reader: null,          // { lines, text }
  capture: '',
  display: { width: 1920, height: 1080, scale: 1 },
  busy: false,
  error: '',
  pads: {},
  toasts: [],
  // cross-tool hand-offs
  dictQuery: null,       // { q, n } — n bumps so the same query re-triggers
  translateText: null,
  aiRequest: null,       // { text, mode, n }
  screenText: null,
  selection: 0,          // reader: selected token (flat index)
};
let n = 0;
export function setStore(patch) {
  Object.assign(store, typeof patch === 'function' ? patch(store) : patch);
  n++;
  for (const l of listeners) l(n);
}
export function useStore() {
  const [, set] = useState(0);
  const seen = n;
  useEffect(() => {
    listeners.add(set);
    if (n !== seen) set(n); // the store changed between render and subscribe
    return () => listeners.delete(set);
  }, []);
  return store;
}
let seq = 0;
export const bump = () => ++seq;

export function toast(text, kind = 'info', ms = 2600) {
  const id = bump();
  setStore({ toasts: [...store.toasts, { id, text, kind }] });
  setTimeout(() => setStore({ toasts: store.toasts.filter((t) => t.id !== id) }), ms);
}

export async function patchSettings(p) {
  const s = await call('settings:patch', p);
  setStore({ settings: s });
  return s;
}

export function useAsync(fn, deps) {
  const [st, set] = useState({ loading: true, value: null, error: null });
  useEffect(() => {
    let live = true;
    set((o) => ({ ...o, loading: true }));
    Promise.resolve().then(fn).then((value) => live && set({ loading: false, value, error: null }), (error) => live && set({ loading: false, value: null, error }));
    return () => { live = false; };
  }, deps);
  return st;
}

export const cls = (...a) => a.filter(Boolean).join(' ');
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const fmtBytes = (b) => (b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(0) + ' MB' : (b / 1e3).toFixed(0) + ' KB');

// ------------------------------------------------------------------ input handlers per view
// handlers.reader / handlers.dashboard receive (action, event?) where action is one of
// up/down/left/right/ok/back/x/y/prevTab/nextTab/pageUp/pageDown/menu/view/key and return true if handled.
export const handlers = {};

/** Opens a tool in the dashboard (switching from the reader to the mini dashboard if needed). */
export function openTool(tool, extra = {}) {
  const view = store.view === 'reader' ? 'mini' : store.view;
  setStore({ view, tool, ...extra });
}

// ------------------------------------------------------------------ animation timing
export function animMs() {
  const a = store.settings?.animations || 'normal';
  return { off: 0, fast: 120, normal: 220, slow: 380 }[a] ?? 220;
}
