// The web version. Settings come from the environment:
//   PORT, HOST        where to listen (default 5055, this computer only)
//   LABEL_DATA        folder for labels, templates and images
//   LABEL_PRINTER     "usb" or "tcp://address"
//   LABEL_PRINTER_MODEL  needed for tcp, for example QL-820NWB
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createHandler } from './handler.ts';
import { message, Printer } from '../shared/printer.ts';
import { finder } from './links.ts';
import { Store } from './store.ts';

const { PORT = '5055', HOST = '127.0.0.1', LABEL_PRINTER, LABEL_PRINTER_MODEL } = process.env;
const data = process.env.LABEL_DATA || path.join(os.homedir(), '.local/share/label-maker');
const handle = createHandler(path.join(import.meta.dirname, 'web'), new Store(data), new Printer(finder(LABEL_PRINTER, LABEL_PRINTER_MODEL)));

http.createServer(async (req, res) => {
  try {
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const answer = await handle(new Request(new URL(req.url ?? '/', 'http://label-maker'), {
      method: req.method, headers: req.headers as Record<string, string>,
      ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream, duplex: 'half' } : {}),
    } as RequestInit));
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  } catch (e) {
    console.error(message(e));
    if (!res.headersSent) res.writeHead(400);
    res.end();
  }
}).listen(Number(PORT), HOST, () => console.log(`Label Maker is at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT} (data in ${data})`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(0));
