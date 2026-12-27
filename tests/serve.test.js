const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');

test('the local server gives out page files only, and survives a malformed address', async (t) => {
  const port = 20000 + (process.pid % 20000);
  const server = spawn(process.execPath, [path.join(__dirname, '../scripts/serve.js')], {
    env: { ...process.env, PORT: port },
  });
  t.after(() => server.kill());
  await new Promise((ready, fail) => {
    server.stdout.once('data', ready);
    server.once('exit', () => fail(Error('the server did not start')));
  });
  const status = async (address) => (await fetch(`http://127.0.0.1:${port}${address}`)).status;
  assert.equal(await status('/'), 200);
  assert.equal(await status('/assets/logo/logo.png'), 200);
  assert.equal(await status('/.git/config'), 404);
  assert.equal(await status('/package.json'), 404);
  assert.equal(await status('/%zz'), 400);
  assert.equal(await status('/x%00.html'), 400);
  assert.equal(await status('/'), 200);
});
