CREATE TABLE IF NOT EXISTS demo_daily_demand (
 pharmacy_id uuid, product_id uuid, day date, units integer NOT NULL CHECK(units >= 0),
 PRIMARY KEY(pharmacy_id,product_id,day),
 FOREIGN KEY(pharmacy_id,product_id) REFERENCES inventory
);
CREATE TABLE IF NOT EXISTS inbound_stock (
 pharmacy_id uuid, product_id uuid, due date, units integer NOT NULL CHECK(units > 0),
 PRIMARY KEY(pharmacy_id,product_id,due),
 FOREIGN KEY(pharmacy_id,product_id) REFERENCES inventory
);
CREATE TABLE IF NOT EXISTS forecast_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), generated_at timestamptz NOT NULL DEFAULT now(),
 actor uuid REFERENCES users, results jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS shortage_alerts (
 run_id uuid REFERENCES forecast_runs, pharmacy_id uuid, product_id uuid,
 severity text NOT NULL, shortage date NOT NULL,
 PRIMARY KEY(run_id,pharmacy_id,product_id),
 FOREIGN KEY(pharmacy_id,product_id) REFERENCES inventory
);
CREATE INDEX IF NOT EXISTS pickup_lookup ON inventory_movements(order_id,pharmacy_id,product_id) WHERE kind='PICKUP';

-- A single timestamp per order/site/SKU prevents repeated movement rows multiplying line quantities.
CREATE OR REPLACE VIEW fulfilled_daily AS
WITH committed AS (
 SELECT order_id,pharmacy_id,product_id,
 (min(created_at) AT TIME ZONE 'Asia/Dhaka')::date AS day
 FROM inventory_movements WHERE kind='PICKUP'
 GROUP BY order_id,pharmacy_id,product_id
)
SELECT po.pharmacy_id,l.product_id,m.day,sum(l.qty)::float8 AS units
FROM orders o JOIN pharmacy_orders po ON po.order_id=o.id
JOIN pharmacy_order_lines l ON l.pharmacy_order_id=po.id
JOIN committed m ON m.order_id=o.id AND m.pharmacy_id=po.pharmacy_id AND m.product_id=l.product_id
WHERE o.status='DELIVERED'
GROUP BY po.pharmacy_id,l.product_id,m.day;
