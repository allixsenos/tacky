// `node tests/mac-app.mjs "<path>/Tacky.app"`: starts a packaged app with its
// own empty data and no reachable printer, and checks that it works.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'label-maker-app-'));
const app = spawn(path.join(process.argv[2], 'Contents/MacOS/Tacky'),
  [`--user-data-dir=${dir}/user`, '--remote-debugging-port=9350', '--host-resolver-rules=MAP *.umami.is ~NOTFOUND'],
  { stdio: 'ignore', env: { ...process.env, LABEL_DATA: `${dir}/data`, LABEL_PRINTER: 'tcp://127.0.0.1:9', LABEL_PRINTER_MODEL: 'QL-570' } });
const stop = code => { app.once('exit', () => { rmSync(dir, { recursive: true, force: true }); process.exit(code); }); app.kill(); };
setTimeout(() => { console.log('Gave up after 60 seconds.'); stop(1); }, 60000);

try {
  let page;
  while (!page) { // the first start of a new build is slow
    await new Promise(r => setTimeout(r, 300));
    page = await fetch('http://127.0.0.1:9350/json').then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null);
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => { socket.onopen = r; });
  const ask = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { awaitPromise: true, returnByValue: true, userGesture: true, expression: `(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), all = s => [...document.querySelectorAll(s)];
    await wait(1500);
    const printer = document.getElementById('printer').textContent, blocks = all('.block').length;
    all('.setting').find(b => b.textContent.startsWith('Font')).click(); await wait(300);
    const suggested = all('#picker .tile').length;
    all('.picker-head button').find(b => b.textContent === 'Show all fonts').click(); await wait(3000);
    return { printer, blocks, suggested, fonts: all('#picker .tile').length };
  })()` } }));
  // Asked while the page is still loading, it answers with an error: ask again.
  const { result, exceptionDetails } = await new Promise(done => {
    socket.onmessage = m => { const { result, error } = JSON.parse(m.data); if (error) setTimeout(ask, 500); else done(result); };
    ask();
  });
  assert.ok(!exceptionDetails, exceptionDetails?.exception.description);
  console.log(page.url, result.value);
  assert.equal(result.value.blocks, 1);
  assert.ok(result.value.fonts > result.value.suggested && result.value.suggested > 33);
  stop(0);
} catch (e) { console.log(e); stop(1); }
