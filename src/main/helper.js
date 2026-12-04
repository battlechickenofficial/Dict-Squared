'use strict';
// Runs native/out/DsqHelper.exe (screen capture, Windows OCR, XInput, focus) and talks JSON lines to it.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

class Helper extends EventEmitter {
  constructor(exePath) {
    super();
    this.exe = exePath;
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buf = '';
    this.restarts = 0;
    this.stopping = false;
  }

  available() { return fs.existsSync(this.exe); }

  start() {
    if (this.proc || !this.available()) return;
    const proc = spawn(this.exe, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, cwd: path.dirname(this.exe) });
    this.proc = proc;
    this.started = Date.now();
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => this.onData(d));
    proc.stderr.on('data', (d) => console.error('[helper]', String(d).trim()));
    // a request written just as the helper dies fails with EPIPE: that must not crash the app
    proc.stdin.on('error', () => {});
    proc.on('error', (e) => console.error('[helper] could not run:', e.message));
    proc.on('exit', (code, signal) => {
      if (this.proc === proc) this.proc = null;
      console.error('[helper] exited', code ?? signal);
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('helper exited')); }
      this.pending.clear();
      if (Date.now() - this.started > 60000) this.restarts = 0; // it had been running fine: keep restarting it
      if (!this.stopping && this.restarts++ < 5) setTimeout(() => { this.start(); this.emit('restarted'); }, 800);
    });
  }

  stop() { this.stopping = true; try { this.proc?.kill(); } catch {} }

  onData(d) {
    this.buf += d;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.ev) { this.emit(msg.ev, msg); continue; }
      const p = this.pending.get(msg.id);
      if (!p) continue;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg); else p.reject(new Error(msg.error || 'helper error'));
    }
  }

  call(cmd, args = {}, timeoutMs = 20000) {
    if (!this.proc) this.start();
    if (!this.proc) return Promise.reject(new Error('Native helper not found. Run "npm run build:native".'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(cmd + ' timed out')); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this.proc.stdin.write(JSON.stringify({ id, cmd, ...args }) + '\n'); }
      catch { clearTimeout(timer); this.pending.delete(id); reject(new Error('helper exited')); }
    });
  }
}

module.exports = { Helper };
