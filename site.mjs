// `npm run site`: serves dist/site on this computer, to try the version without a back end.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const port = Number(process.env.PORT ?? 5056), root = path.resolve('dist/site');
export const server = createServer(async (req, res) => {
  const file = path.join(root, new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  const body = file.startsWith(root + path.sep) && await readFile(file).catch(() => null);
  res.writeHead(body ? 200 : 404, { 'content-type': types[path.extname(file)] ?? 'text/plain', 'cache-control': 'no-cache' }).end(body || 'Not found');
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${server.address().port}`));
