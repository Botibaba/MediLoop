import assert from 'node:assert/strict';
import pg from 'pg';
const url = new URL(process.env.DATABASE_URL);
assert.ok(
  url.hostname === 'localhost' && /^\/ml_test_\d+$/.test(url.pathname),
  'Use a dedicated temporary test database',
);
const c = new pg.Client({ connectionString: url.href });
await c.connect();
async function call(
  path,
  cookie,
  body,
  status = 200,
  method = body ? 'POST' : 'GET',
) {
  const res = await fetch(process.env.TEST_URL + '/api/' + path, {
    method,
    headers: { 'content-type': 'application/json', cookie: cookie || '' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  assert.equal(res.status, status, JSON.stringify(json).slice(0, 200));
  return path === 'login' ? res.headers.get('set-cookie').split(';')[0] : json;
}
const login = (name) =>
  call('login', null, {
    email: name + '@mediloop.demo',
    password: process.env.DEMO_PASSWORD,
  });
try {
  const admin = await login('admin'),
    a = await login('pharmacya'),
    patient = await login('patient');
  await call('shortage', null, undefined, 401);
  await call('shortage', patient, undefined, 403);
  const own = (await call('shortage', a)).rows;
  assert.equal(own.length, 12);
  assert.equal(new Set(own.map((r) => r.pharmacy)).size, 1);
  const { rows, today } = await call('shortage', admin);
  assert.equal(rows.length, 48);
  const target = own.find((x) => x.sku === 'DEMO-D');
  const pair = { pharmacy: target.pharmacy, product: target.product };
  const body = { ...pair, days: 7, stock: 120, change: 100, delay: 0 };
  await call(
    'shortage/simulate',
    a,
    { ...body, pharmacy: rows.at(-1).pharmacy },
    403,
  );
  await call('shortage/simulate', admin, { ...body, days: 0 }, 400);
  await call('shortage/snapshot', a, {}, 403);
  const d = new Date(today);
  d.setUTCDate(d.getUTCDate() + 2);
  const shipment = { ...pair, day: d.toISOString().slice(0, 10), units: 34 };
  await call('shortage/schedule', a, shipment, 403, 'PATCH');
  await call('shortage/schedule', admin, shipment, 200, 'PATCH');
  assert.equal(
    (await call('shortage', a)).rows.find((x) => x.product === pair.product)
      .schedule[0].units,
    34,
  );
  await call(
    'shortage/schedule',
    admin,
    { ...shipment, units: 0 },
    200,
    'PATCH',
  );
  assert.ok((await call('shortage/snapshot', admin, {})).alerts.length);
  const snapshot = async () => {
    const tables = [];
    for (const t of [
      'inventory',
      'orders',
      'inventory_holds',
      'forecast_runs',
      'inbound_stock',
    ]) {
      tables.push(
        (await c.query('SELECT to_jsonb(t) data FROM ' + t + ' t ORDER BY 1'))
          .rows,
      );
    }
    return tables;
  };
  const before = await snapshot();
  const sim = await call('shortage/simulate', admin, body);
  assert.equal(sim.base.coverage, 6);
  assert.equal(sim.result.coverage, 3);
  assert.ok(sim.options.length);
  assert.deepEqual((await call('shortage/simulate', a, body)).options, []);
  assert.deepEqual(await snapshot(), before);
  await c.query(
    "UPDATE inventory_movements SET created_at=now()-interval '1 day'",
  );
  await c.query(
    "INSERT INTO inventory_movements(pharmacy_id,product_id,order_id,kind,before_value,after_value,created_at) SELECT pharmacy_id,product_id,order_id,kind,before_value,after_value,created_at FROM inventory_movements WHERE kind='PICKUP'",
  );
  const facts = (await c.query('SELECT sum(units) total FROM fulfilled_daily'))
    .rows;
  assert.equal(facts[0].total, 35);
  const observed = (await call('shortage', a)).rows
    .find((r) => r.sku === 'DEMO-A')
    .history.at(-1);
  assert.equal(observed.units, 10);
  assert.equal(observed.source, 'fulfilled');
  console.log(
    'PASS: scope, schedules, alerts, coverage, isolation, deduplication, actual precedence',
  );
} finally {
  await c.end();
}
