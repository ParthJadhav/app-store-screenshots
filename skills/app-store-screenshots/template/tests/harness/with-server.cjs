// Starts a disposable copy of the editor, runs one harness script against it,
// then stops it: node tests/harness/with-server.cjs <script.cjs> [port]
// SCREENSHOTS_E2E_PRODUCTION=1 serves the production build (run `bun run build` first).
const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');

const [script, port = '4313'] = process.argv.slice(2);
if (!script) throw new Error('Name the harness script to run, e.g. cross-browser.cjs');
const base = `http://127.0.0.1:${port}`;
const root = path.resolve(__dirname, '../..');

const server = spawn(process.execPath, [path.join(root, 'e2e-army/server.cjs'), port], {
  cwd: root,
  stdio: ['ignore', 'ignore', 'inherit'],
});
const stop = () => server.exitCode === null && server.kill('SIGTERM');
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => (stop(), process.exit(1)));

(async () => {
  const deadline = Date.now() + 120_000;
  for (;;) {
    if (server.exitCode !== null) throw new Error(`The editor server exited with code ${server.exitCode}`);
    const up = await fetch(base).then((response) => response.ok, () => false);
    if (up) break;
    if (Date.now() > deadline) throw new Error(`The editor did not start on ${base} within two minutes`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const run = spawnSync(process.execPath, [path.join(__dirname, script), base], { stdio: 'inherit' });
  return run.status ?? 1;
})()
  .then(
    (status) => status,
    (error) => (console.error(error.message), 1),
  )
  .then((status) => {
    stop();
    process.exit(status);
  });
