// Dev tool: talk to the running app over the Chrome DevTools Protocol.
//   node tools/cdp.js eval "<js expression>"
//   node tools/cdp.js shot out.png
const [, , cmd, arg] = process.argv;
(async () => {
  const list = await (await fetch('http://127.0.0.1:9223/json')).json();
  // DSQ_TARGET=app picks the application window, otherwise the overlay
  const wantApp = process.env.DSQ_TARGET === 'app';
  const page = list.find((p) => p.type === 'page' && p.url.includes('index.html') && p.url.includes('app=1') === wantApp);
  if (!page) throw new Error('no page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const send = (method, params = {}) => new Promise((res) => {
    const my = ++id;
    ws.addEventListener('message', function h(ev) { const m = JSON.parse(ev.data); if (m.id === my) { ws.removeEventListener('message', h); res(m); } });
    ws.send(JSON.stringify({ id: my, method, params }));
  });
  if (cmd === 'eval') {
    const r = await send('Runtime.evaluate', { expression: arg, awaitPromise: true, returnByValue: true });
    console.log(JSON.stringify(r.result.result?.value ?? r.result, null, 1));
  } else if (cmd === 'shot') {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    require('fs').writeFileSync(arg, Buffer.from(r.result.data, 'base64'));
    console.log('saved', arg);
  }
  ws.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
