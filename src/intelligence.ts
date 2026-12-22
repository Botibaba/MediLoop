import { z } from 'zod';
import type { PoolClient } from 'pg';
import { HttpError, requireRole, type User } from './orders';
import {
  alternatives,
  analyze,
  defaults,
  project,
  simulate,
  type Item,
} from './forecast';

const pair = z.object({ pharmacy: z.uuid(), product: z.uuid() });
const quantity = z.int().min(0).max(1000000);
const scenario = pair
  .extend({
    days: z.int().min(1).max(30),
    stock: quantity.optional(),
    change: z.number().min(-100).max(1000),
    delay: z.int().min(0).max(90),
    quantity: quantity.optional(),
  })
  .strict();
const delivery = pair.extend({ day: z.iso.date(), units: quantity }).strict();
export function scope(u: User, requested?: string) {
  requireRole(u, 'pharmacy', 'admin');
  if (u.role === 'admin') return null;
  if (!u.pharmacy_id || (requested && requested !== u.pharmacy_id))
    throw new HttpError(403, 'Only your pharmacy is accessible');
  return u.pharmacy_id;
}

// Completed Dhaka days only. A fulfilled observation replaces a fictional value.
// From the first recorded fulfillment, quiet days without fixtures count as zero.
async function inventory(
  c: PoolClient,
  site: string | null,
  product: string | null,
) {
  return (
    await c.query<Item>(
      `
 WITH actual AS MATERIALIZED (
  SELECT * FROM fulfilled_daily WHERE ($1::uuid IS NULL OR pharmacy_id=$1)
    AND ($2::uuid IS NULL OR product_id=$2) AND day<current_date
 )
 SELECT i.pharmacy_id pharmacy,i.product_id product,p.name,m.sku,
 concat_ws(' · ',m.display_name,m.strength,m.form) medicine,i.on_hand_qty onhand,
 i.reserved_qty-coalesce((
  SELECT sum(h.qty) FROM inventory_holds h JOIN orders o ON o.id=h.order_id
  WHERE h.pharmacy_id=i.pharmacy_id AND h.product_id=i.product_id
  AND h.status='ACTIVE' AND o.status='AWAITING_PHARMACIES' AND h.expires_at<=now()
 ),0)::int reserved,
 coalesce((
  SELECT json_agg(json_build_object('day',d.day,'units',coalesce(a.units,f.units,0),
   'source',case when a.units is not null then 'fulfilled' when f.units is not null then 'fictional' else 'tracked' end)
   ORDER BY d.day)
  FROM (SELECT current_date-n AS day FROM generate_series(1,42) n) d
  LEFT JOIN actual a ON a.day=d.day AND a.pharmacy_id=i.pharmacy_id AND a.product_id=i.product_id
  LEFT JOIN demo_daily_demand f ON f.day=d.day AND f.pharmacy_id=i.pharmacy_id AND f.product_id=i.product_id
  WHERE f.day IS NOT NULL OR d.day >= (SELECT min(day) FROM actual WHERE pharmacy_id=i.pharmacy_id AND product_id=i.product_id)
 ),'[]') history,
 coalesce((SELECT json_agg(json_build_object('day',due,'units',units) ORDER BY due)
  FROM inbound_stock WHERE pharmacy_id=i.pharmacy_id AND product_id=i.product_id AND due>current_date),'[]') schedule
 FROM inventory i JOIN pharmacies p ON p.id=i.pharmacy_id JOIN products m ON m.id=i.product_id
 WHERE p.active AND ($1::uuid IS NULL OR i.pharmacy_id=$1) AND ($2::uuid IS NULL OR i.product_id=$2)
 ORDER BY p.code,m.sku`,
      [site, product],
    )
  ).rows;
}

export async function intelligence(
  c: PoolClient,
  u: User,
  path: string,
  method: string,
  body: unknown,
) {
  const site = scope(u);
  const test =
    path === 'shortage/simulate' && method === 'POST'
      ? scenario.parse(body)
      : null;
  if (test) scope(u, test.pharmacy);
  await c.query("SET LOCAL TIME ZONE 'Asia/Dhaka'");
  const today: string = (await c.query('select current_date::text AS day')).rows[0]
    .day;
  if (path === 'shortage/schedule' && method === 'PATCH') {
    requireRole(u, 'admin');
    const d = delivery.parse(body);
    if (d.day <= today)
      throw new HttpError(400, 'Choose a future delivery date');
    const values = [d.pharmacy, d.product, d.day];
    if (!d.units)
      await c.query(
        'DELETE FROM inbound_stock WHERE pharmacy_id=$1 AND product_id=$2 AND due=$3',
        values,
      );
    else if (
      !(
        await c.query(
          `INSERT INTO inbound_stock SELECT pharmacy_id,product_id,$3::date,$4::int FROM inventory
    WHERE pharmacy_id=$1 AND product_id=$2 ON CONFLICT(pharmacy_id,product_id,due) DO UPDATE SET units=excluded.units`,
          [...values, d.units],
        )
      ).rowCount
    )
      throw new HttpError(404, 'Inventory not found');
    return { ok: true };
  }
  const save = path === 'shortage/snapshot' && method === 'POST';
  if (save) requireRole(u, 'admin');
  if (!test && !save && !(path === 'shortage' && method === 'GET'))
    throw new HttpError(404, 'Endpoint not found');
  const limits = {
    critical: Number(process.env.RISK_CRITICAL ?? defaults.critical),
    high: Number(process.env.RISK_HIGH ?? defaults.high),
    medium: Number(process.env.RISK_MEDIUM ?? defaults.medium),
  };
  if (
    !Object.values(limits).every(Number.isInteger) ||
    !(
      0 < limits.critical &&
      limits.critical < limits.high &&
      limits.high < limits.medium &&
      limits.medium <= 30
    )
  )
    throw new HttpError(500, 'Check risk threshold configuration');
  const rows = (await inventory(c, site, test?.product ?? null)).map((i) =>
    analyze(i, today, limits),
  );
  if (test) {
    const r = rows.find((x) => x.pharmacy === test.pharmacy);
    if (!r) throw new HttpError(404, 'Inventory not found');
    if (!r.forecast) throw new HttpError(422, 'Insufficient history');
    const base = project(
      today,
      test.stock ?? r.available,
      r.forecast.rate,
      r.schedule,
      test.days,
      limits,
    );
    const result = simulate(
      today,
      r.available,
      r.forecast.rate,
      r.schedule,
      test,
      limits,
    );
    return {
      base,
      result,
      options: site
        ? []
        : alternatives(rows, r, today, test.days, result.unmet, limits),
    };
  }
  if (save) {
    const id = (
      await c.query(
        'INSERT INTO forecast_runs(actor,results) VALUES($1,$2) RETURNING id',
        [u.id, JSON.stringify({ today, limits, rows })],
      )
    ).rows[0].id;
    await c.query(
      `INSERT INTO shortage_alerts SELECT $1,(r->>'pharmacy')::uuid,(r->>'product')::uuid,r->>'risk',(r->'forecast'->>'shortage')::date
   FROM forecast_runs f CROSS JOIN jsonb_array_elements(f.results->'rows') r WHERE f.id=$1 AND r->'forecast'->>'shortage' IS NOT NULL`,
      [id],
    );
  }
  const alerts = site
    ? []
    : (
        await c.query(`SELECT f.generated_at stamp,p.name,m.sku,a.severity,a.shortage::text AS day
  FROM shortage_alerts a JOIN forecast_runs f ON a.run_id=f.id JOIN products m ON m.id=a.product_id
  JOIN pharmacies p ON p.id=a.pharmacy_id ORDER BY f.generated_at DESC,a.shortage,m.sku LIMIT 100`)
      ).rows;
  return { rows, today, limits, alerts };
}
