const assert = require('assert');
const cors = require('cors');
const express = require('express');
const {
  createCorsOptions,
  parseAllowedOrigins,
} = require('../backend/middleware/corsPolicy');
const { createRateLimiter } = require('../backend/middleware/rateLimits');

async function listen(app) {
  const server = await new Promise((resolve) => {
    const listeningServer = app.listen(0, '127.0.0.1', () => resolve(listeningServer));
  });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}

async function testCorsPolicy() {
  assert.deepStrictEqual(
    [...parseAllowedOrigins('https://portal.example,https://admin.example')],
    ['https://portal.example', 'https://admin.example']
  );
  assert.throws(() => parseAllowedOrigins('https://portal.example/path'));

  const options = createCorsOptions(new Set(['https://trusted.example']));
  const resolveOptions = (origin, protocol = 'https', host = 'school.example') => new Promise((resolve, reject) => {
    options({
      get: (name) => name.toLowerCase() === 'origin' ? origin : host,
      protocol,
    }, (error, result) => error ? reject(error) : resolve(result));
  });

  assert.strictEqual((await resolveOptions('https://school.example')).origin, 'https://school.example');
  assert.strictEqual((await resolveOptions('https://trusted.example')).origin, 'https://trusted.example');
  assert.strictEqual((await resolveOptions('https://attacker.example')).origin, false);
  assert.strictEqual((await resolveOptions(undefined)).origin, false);
}

async function testRateLimit() {
  const app = express();
  app.use(createRateLimiter({ windowMs: 60_000, limit: 2 }));
  app.post('/login', (req, res) => res.status(401).json({ error: 'Invalid credentials' }));

  const server = await listen(app);
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await fetch(`${server.origin}/login`, { method: 'POST' });
      assert.strictEqual(response.status, 401);
    }

    const limited = await fetch(`${server.origin}/login`, { method: 'POST' });
    assert.strictEqual(limited.status, 429);
    assert.ok(limited.headers.get('retry-after'));
    assert.deepStrictEqual(await limited.json(), { error: 'Too many requests. Please try again later.' });
  } finally {
    await server.close();
  }
}

async function run() {
  await testCorsPolicy();

  const corsApp = express();
  corsApp.use(cors(createCorsOptions(new Set())));
  corsApp.get('/', (req, res) => res.send('ok'));
  const corsServer = await listen(corsApp);
  try {
    const sameOrigin = await fetch(corsServer.origin, { headers: { Origin: corsServer.origin } });
    assert.strictEqual(sameOrigin.headers.get('access-control-allow-origin'), corsServer.origin);

    const rejected = await fetch(corsServer.origin, { headers: { Origin: 'https://attacker.example' } });
    assert.strictEqual(rejected.headers.get('access-control-allow-origin'), null);
  } finally {
    await corsServer.close();
  }

  await testRateLimit();
  console.log('Security middleware tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
