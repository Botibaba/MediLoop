import { loadEnvFile } from 'node:process';
import { pool } from '../src/db';
for (const file of ['.env.local', '.env'])
  try {
    loadEnvFile(file);
  } catch {}
async function seed() {
  const c = await pool().connect();
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL TIME ZONE 'Asia/Dhaka'");
    const { rowCount } = await c.query(`
   WITH series AS (
    SELECT i.pharmacy_id,i.product_id,p.code,right(m.sku,1) letter,
     n,ascii(p.code)-65 site,ascii(right(m.sku,1))-65 item
    FROM inventory i JOIN pharmacies p ON p.id=i.pharmacy_id JOIN products m ON m.id=i.product_id
    CROSS JOIN generate_series(1,42) n
    WHERE m.sku ~ '^DEMO-[A-L]$' AND p.code IN ('A','B','C','D')
   )
   INSERT INTO demo_daily_demand
   SELECT pharmacy_id,product_id,current_date-43+n,
   CASE WHEN letter='D' AND code='A' THEN 20
        WHEN letter='E' AND code='A' THEN 10
        WHEN code='D' AND letter IN ('D','E','F') THEN 1
        WHEN item%5=0 THEN 2+site
        WHEN item%5=1 THEN 1+n/6+site
        WHEN item%5=2 THEN 9-n/6+site
        WHEN item%5=3 THEN (n*n+7*n+site*5+item)%13
        ELSE 2+site+CASE WHEN n IN (16,37,41) THEN 14 ELSE 0 END END
   FROM series WHERE letter<>'L' OR n>38
   ON CONFLICT DO NOTHING`);
    await c.query(`INSERT INTO inbound_stock
   SELECT i.pharmacy_id,i.product_id,current_date+3,24 FROM inventory i
   JOIN products m ON m.id=i.product_id WHERE m.sku='DEMO-F'
   AND NOT EXISTS (SELECT FROM inbound_stock s WHERE s.product_id=i.product_id AND s.pharmacy_id=i.pharmacy_id)
   ON CONFLICT DO NOTHING`);
    await c.query('COMMIT');
    console.log('Inserted fictional daily observations', rowCount);
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
seed().finally(() => pool().end());
