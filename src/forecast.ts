export type Observation = {
  day: string;
  units: number;
  source: 'fulfilled' | 'fictional' | 'tracked';
};
export type Delivery = { day: string; units: number };
export type Scenario = {
  days: number;
  change: number;
  delay: number;
  stock?: number;
  quantity?: number;
};
export type Limits = { critical: number; high: number; medium: number };
export const defaults: Limits = { critical: 2, high: 5, medium: 10 };
export const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const mean = (v: number[]) => sum(v) / v.length;
export const models = {
  SMA: (v: number[]) => mean(v.slice(-7)),
  WMA: (v: number[]) => {
    const w = v.slice(-7);
    return (
      sum(w.map((n, i) => n * (i + 1))) / ((w.length * (w.length + 1)) / 2)
    );
  },
  SES: (v: number[]) => v.reduce((level, x) => level + 0.3 * (x - level)),
};
export function metrics(errors: number[]) {
  return {
    mae: mean(errors.map(Math.abs)),
    rmse: Math.sqrt(mean(errors.map((e) => e * e))),
  };
}
export function evaluate(v: number[]) {
  if (v.length < 14) return [];
  return Object.entries(models)
    .map(([name, predict]) => {
      const errors = v
        .slice(-7)
        .map((actual, i) => predict(v.slice(0, v.length - 7 + i)) - actual);
      return { name, ...metrics(errors), rate: predict(v) };
    })
    .sort((a, b) => a.mae - b.mae || a.rmse - b.rmse);
}
export function dateAfter(day: string, n: number) {
  return new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
}
export function classify(day: number | null | undefined, t = defaults) {
  if (day === undefined) return 'UNKNOWN';
  if (day === null || day > t.medium) return 'LOW';
  return day <= t.critical ? 'CRITICAL' : day <= t.high ? 'HIGH' : 'MEDIUM';
}
export function project(
  today: string,
  available: number,
  rate: number,
  schedule: Delivery[],
  days: number,
  t = defaults,
) {
  let stock = available;
  const points = Array.from({ length: Math.max(30, days) }, (_, i) => {
    const day = dateAfter(today, i + 1);
    const incoming = sum(
      schedule.filter((x) => x.day === day).map((x) => x.units),
    );
    const balance = stock + incoming - rate;
    stock = Math.max(0, balance);
    return { day, incoming, stock, unmet: balance < -1e-8 ? -balance : 0 };
  });
  const first = points.findIndex((p) => p.unmet > 0);
  const span = points.slice(0, days);
  return {
    available,
    rate,
    coverage: rate ? available / rate : null,
    points: span,
    risk: classify(first < 0 ? null : first + 1, t),
    shortage: points[first]?.day ?? null,
    first: first < 0 ? null : first + 1,
    unmet: sum(span.map((p) => p.unmet)),
    incoming: sum(span.map((p) => p.incoming)),
  };
}
export function simulate(
  today: string,
  available: number,
  rate: number,
  schedule: Delivery[],
  s: Scenario,
  t = defaults,
) {
  const shipments = schedule.map((x, i) => ({
    day: dateAfter(x.day, s.delay),
    units: i === 0 ? (s.quantity ?? x.units) : x.units,
  }));
  if (!shipments.length && s.quantity)
    shipments.push({ day: dateAfter(today, 1 + s.delay), units: s.quantity });
  return project(
    today,
    s.stock ?? available,
    (rate * (100 + s.change)) / 100,
    shipments,
    s.days,
    t,
  );
}
export function surplus(p: ReturnType<typeof project>) {
  // Taking units now must preserve every intermediate balance, even before a late shipment.
  if (p.risk !== 'LOW' || p.unmet > 0) return 0;
  return Math.floor(Math.min(p.available, ...p.points.map((x) => x.stock)));
}
export type Item = {
  pharmacy: string;
  product: string;
  name: string;
  sku: string;
  medicine: string;
  onhand: number;
  reserved: number;
  history: Observation[];
  schedule: Delivery[];
};
export function analyze(item: Item, today: string, t: Limits) {
  const v = item.history.map((x) => x.units),
    scores = evaluate(v);
  const available = item.onhand - item.reserved;
  const forecast = scores.length
    ? project(today, available, scores[0].rate, item.schedule, 30, t)
    : null;
  const trend = forecast ? mean(v.slice(-7)) - mean(v.slice(-14, -7)) : null;
  return {
    ...item,
    available,
    scores,
    trend,
    forecast,
    risk: forecast?.risk ?? classify(undefined),
  };
}
export type Row = ReturnType<typeof analyze>;
export function alternatives(
  rows: Row[],
  target: Row,
  today: string,
  days: number,
  unmet: number,
  t: Limits,
) {
  let gap = Math.ceil(unmet);
  return rows.flatMap((r) => {
    if (
      !gap ||
      r.pharmacy === target.pharmacy ||
      r.product !== target.product ||
      !r.forecast
    )
      return [];
    const spare = surplus(
      project(today, r.available, r.forecast.rate, r.schedule, days, t),
    );
    if (!spare) return [];
    const cover = Math.min(gap, spare);
    gap -= cover;
    return [{ name: r.name, spare, cover }];
  });
}
