const { Client } = require('pg'),
  { execFileSync, spawn } = require('child_process');
(async () => {
  const url = new URL(process.env.DATABASE_URL);
  if (url.hostname !== 'localhost') throw Error('local only');
  const c = new Client({ connectionString: url.href });
  await c.connect();
  const name = 'ml_test_' + Date.now();
  await c.query('CREATE DATABASE ' + name);
  console.log(name);
  url.pathname = '/' + name;
  const env = {
    ...process.env,
    DATABASE_URL: url.href,
    TEST_URL: 'http://127.0.0.1:3198',
  };
  const run = (...args) =>
    execFileSync(process.execPath, args, { env, stdio: 'inherit' });
  let server;
  try {
    run('--import', 'tsx', 'db/setup.ts', '--seed');
    run('--import', 'tsx', 'db/seed-demand.ts');
    const probe = require('node:net').createServer();
    await new Promise((resolve, reject) =>
      probe.once('error', reject).listen(0, '127.0.0.1', resolve),
    );
    const port = String(probe.address().port);
    await new Promise((resolve) => probe.close(resolve));
    env.TEST_URL = 'http://127.0.0.1:' + port;
    server = spawn(
      process.execPath,
      [
        'node_modules/next/dist/bin/next',
        'start',
        '-H',
        '127.0.0.1',
        '-p',
        port,
      ],
      { env, stdio: 'inherit', windowsHide: true },
    );
    let ready = false;
    for (let n = 0; n < 40; n++) {
      await new Promise((r) => setTimeout(r, 500));
      if (
        await fetch(env.TEST_URL + '/api/health')
          .then((r) => r.ok)
          .catch(() => false)
      ) {
        ready = true;
        break;
      }
    }
    if (!ready || server.exitCode !== null)
      throw Error('Test server failed to start');
    run('tests/integration.mjs');
    run('tests/shortage.mjs');
  } finally {
    server?.kill();
    await c.query('DROP DATABASE ' + name + ' WITH (FORCE)');
    await c.end();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
