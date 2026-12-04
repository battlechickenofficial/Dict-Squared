'use strict';
const { contextBridge, ipcRenderer } = require('electron');

async function call(ch, ...args) {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
const on = (ch) => (cb) => {
  const fn = (_e, d) => cb(d);
  ipcRenderer.on(ch, fn);
  return () => ipcRenderer.removeListener(ch, fn);
};

contextBridge.exposeInMainWorld('dsq', {
  call,
  isApp: new URLSearchParams(location.search).has('app'),
  onAppShow: on('app:show'),
  onOverlayOpen: on('overlay:open'),
  onOverlayClose: on('overlay:close'),
  onOverlayBusy: on('overlay:busy'),
  onReaderUpdate: on('reader:update'),
  onKey: on('input:key'),
  onSettings: on('settings:changed'),
  onNav: on('input:nav'),
  onAxes: on('input:axes'),
  onPad: on('input:pad'),
  onAiChunk: on('ai:chunk'),
  onAiPull: on('ai:pullProgress'),
  onTranslateProgress: on('translate:progress'),
});
