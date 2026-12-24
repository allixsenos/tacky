// The app's own back end: one function from Request to Response, so the web
// server and the desktop app share it.
import { readFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import path from 'node:path';
import { MAX_NAME, NameTaken } from '../shared/label.ts';
import { message, type Printer } from '../shared/printer.ts';
import type { Font } from '../web/fonts.ts';
import type { choices } from './links.ts';
import type { Store } from './store.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.txt': 'text/plain',
};
const MAX_BODY = 12 * 1024 * 1024;
// Another site that shows the page inside its own could trick people into clicking Print.
const ALONE = { 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY' };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });

/** Whether the app may answer under this name. A website can point its own domain
 *  at this computer and then counts as the same site as the app, header or not. It
 *  cannot do that with an IP address or with a name from inside the network.
 *  `more`: other names to answer to, with commas in between. */
export function knownHost(host = '', more = '') {
  const name = host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (isIP(name.replace(/^\[(.*)\]$/, '$1'))) return true;
  return /^[\w-]*$/.test(name) || /^[\w.-]+\.(localhost|local|lan|internal|home\.arpa)$/.test(name) || more.toLowerCase().split(',').some(n => n.trim() === name);
}

/** `choice`: which printer to use. `listFonts`: the fonts on this computer, where the app may ask for them. */
export function createHandler(webDir: string, store: Store, printer: Printer, choice?: Pick<ReturnType<typeof choices>, 'get' | 'set'>, listFonts?: () => Promise<Font[]>) {
  return async (req: Request): Promise<Response> => {
    const { pathname } = new URL(req.url);
    const route = `${req.method} ${pathname}`;
    // The ID of the browser or app that asks. Other sites cannot add this header
    // without permission we never give, so a web page elsewhere cannot print or
    // overwrite labels.
    const editor = req.headers.get('x-label-maker') ?? '', known = /^[0-9a-f]{32}$/.test(editor);
    if ((req.method !== 'GET' || pathname === '/state') && !known) return json({ error: 'Not allowed' }, 403);
    if (Number(req.headers.get('content-length')) > MAX_BODY) return json({ error: 'That file is too large.' }, 413);
    try {
      switch (route) {
        case 'GET /state': return json(await store.state(editor));
        case 'PUT /state': await store.setState(editor, await req.json()); return json({ ok: true });
        case 'GET /templates': return json(await store.templates());
        case 'PUT /templates': {
          const { name, label, replace } = await req.json();
          if (typeof name !== 'string' || !name.trim()) return json({ error: 'Give the template a name.' }, 400);
          if (name.trim().length > MAX_NAME) return json({ error: 'That name is too long.' }, 400);
          await store.setTemplate(name.trim(), label, replace === true);
          return json(await store.templates());
        }
        case 'POST /images': return json({ id: await store.addImage(new Uint8Array(await req.arrayBuffer())) });
        case 'GET /fonts': return listFonts ? json(await listFonts()) : json({ error: 'Not found' }, 404);
        case 'GET /printer': return json(await printer.state());
        case 'GET /printer/choice': return choice ? json(await choice.get()) : json({ error: 'Not found' }, 404);
        case 'PUT /printer/choice': {
          const wanted = await req.json();
          try { return json(await choice!.set(wanted)); } catch (e) { return json({ error: message(e) }, 400); }
        }
        case 'POST /print': {
          const { roll, width, height, bits, copies, id } = await req.json();
          // Somebody else can choose another printer, so a page must say which one it showed.
          if (choice && !id) return json({ error: 'Look which printer is connected, and print again.' }, 409);
          const count = Math.min(100, Math.max(1, Math.floor(Number(copies)) || 1));
          const image = { width, height, bits: new Uint8Array(Buffer.from(bits, 'base64')) };
          try { return json(await printer.print(roll, image, count, id)); }
          catch (e) { return json({ error: message(e) }, 502); }
        }
      }
      if (req.method !== 'GET') return json({ error: 'Not found' }, 404);
      if (pathname.startsWith('/images/')) {
        const data = await store.image(pathname.slice(8));
        return data ? new Response(new Uint8Array(data), { headers: { 'content-type': 'image/png', 'cache-control': 'max-age=31536000, immutable' } }) : json({ error: 'Not found' }, 404);
      }
      const file = path.join(webDir, path.normalize(pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
      const type = TYPES[path.extname(file)];
      if (!type || !file.startsWith(webDir + path.sep)) return json({ error: 'Not found' }, 404);
      const data = await readFile(file).catch(() => null);
      return data ? new Response(new Uint8Array(data), { headers: { 'content-type': type, 'cache-control': 'no-cache', ...(type === TYPES['.html'] && ALONE) } }) : json({ error: 'Not found' }, 404);
    } catch (e) {
      if (e instanceof NameTaken) return json({ error: e.message }, 409);
      console.error(route, e);
      return json({ error: message(e) }, 500);
    }
  };
}
