/* Small local server for development. Python's http.server drops connections when a page asks for this many files. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const port = Number(process.env.PORT) || 8765;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const server = http.createServer((req, res) => {
  const fail = (code, text) => res.writeHead(code, { 'Content-Type': 'text/plain' }).end(text);
  let name;
  try {
    name = decodeURIComponent(req.url.split('?')[0]);
    if (name.includes('\0')) throw Error('bad name');
  } catch {
    return fail(400, 'Bad address');
  }
  if (name.endsWith('/')) name += 'index.html';
  const file = path.join(root, name);
  const type = types[path.extname(file)];
  // only page files inside the project, never hidden ones such as .git
  if (!file.startsWith(root + path.sep) || !type || name.split('/').some((part) => part.startsWith('.')))
    return fail(404, 'Not found');
  fs.readFile(file, (err, data) => {
    if (err) return fail(404, 'Not found');
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }).end(data);
  });
});
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try: PORT=8800 npm start` : e.message);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => console.log(`Pugchha is running at http://localhost:${port}`));
