// Test server. Python's http.server drops connections when tests download thousands of tiles at once.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

createServer((req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (/[\\/]$/.test(path)) path += 'index.html';
  const file = join('site', path);
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'text/plain', 'cache-control': 'max-age=600' }); // as GitHub Pages does
  createReadStream(file).pipe(res);
}).listen(8000, 'localhost');
