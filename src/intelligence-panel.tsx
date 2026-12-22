'use client';
import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  ChartNoAxesCombined,
} from 'lucide-react';
import type { Row, Limits, project, alternatives } from './forecast';
type Api = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
type Data = {
  rows: Row[];
  limits: Limits;
  today: string;
  alerts: {
    stamp: string;
    name: string;
    sku: string;
    severity: string;
    day: string;
  }[];
};
type Run = {
  base: ReturnType<typeof project>;
  result: ReturnType<typeof project>;
  options: ReturnType<typeof alternatives>;
};
const fmt = (x: number | null | undefined) =>
  x == null ? '—' : Number(x.toFixed(2)).toLocaleString('en-US');
const date = (x: string) =>
  new Date(x).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
const colors: Record<string, string> = {
  CRITICAL: '#ba3144',
  HIGH: '#b65314',
  MEDIUM: '#936700',
  LOW: '#08796a',
  UNKNOWN: '#596881',
};
function Risk({ risk }: { risk: string }) {
  return (
    <b
      className="si-risk"
      style={{ color: colors[risk], background: colors[risk] + '12' }}
    >
      {risk}
    </b>
  );
}
function Bars({
  title,
  values,
}: {
  title: string;
  values: [string, number][];
}) {
  const max = Math.max(1, ...values.map((x) => x[1]));
  return (
    <section className="card">
      <h2>{title}</h2>
      <small>Pharmacy–SKU pairs · next 30 days</small>
      {values.map(([label, n]) => (
        <div
          className="si-bar"
          key={label}
          title={label + ' · ' + n + ' pairs'}
        >
          <span>{label}</span>
          <div>
            <div
              style={{
                width: (n / max) * 100 + '%',
                background: colors[label] || '#0a8679',
              }}
            />
          </div>
          <strong>{n}</strong>
        </div>
      ))}
    </section>
  );
}
type Point = { day: string; a?: number; b?: number; note?: string };
function Lines({
  title,
  labels,
  points,
  unit,
}: {
  title: string;
  labels: string[];
  points: Point[];
  unit: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (!points.length)
    return <section className="card">No demand records</section>;
  const max = Math.max(
    1,
    Math.ceil(Math.max(...points.flatMap((p) => [p.a ?? 0, p.b ?? 0])) / 2) * 2,
  );
  const x = (i: number) => 52 + (i * 478) / Math.max(1, points.length - 1),
    y = (n: number) => 179 - (n / max) * 156;
  const focus =
    hover === null ? points.length - 1 : Math.min(hover, points.length - 1);
  const p = points[focus];
  return (
    <section className="card">
      <h2>{title}</h2>
      <div className="si-legend">
        {labels.map((l, i) => (
          <span key={l} style={{ color: i ? '#007e6e' : '#284f77' }}>
            {i ? '━━ ' : '┅┅ '}
            {l}
          </span>
        ))}{' '}
        · {unit}
      </div>
      <svg
        viewBox="0 0 570 220"
        role="img"
        aria-label={title + ' by date in ' + unit}
        onMouseLeave={() => setHover(null)}
      >
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <path d={'M52 ' + y(max * t) + 'H530'} stroke="#dbe6e9" />
            <text x="46" y={y(max * t) + 5} textAnchor="end">
              {fmt(max * t)}
            </text>
          </g>
        ))}
        {[
          ...new Set([0, Math.floor(points.length / 2), points.length - 1]),
        ].map((i) => (
          <text key={i} x={x(i)} y={207} textAnchor="middle">
            {date(points[i].day)}
          </text>
        ))}
        {(['a', 'b'] as const).map((k) => (
          <polyline
            key={k}
            points={points
              .map((p, i) => (p[k] == null ? '' : x(i) + ',' + y(p[k])))
              .join(' ')}
            fill="none"
            stroke={k === 'a' ? '#284f77' : '#009480'}
            strokeDasharray={k === 'a' ? '6 4' : ''}
            strokeWidth="3"
          />
        ))}
        <path
          d={'M' + x(focus) + ' 18V180'}
          stroke="#7896a9"
          strokeDasharray="3 4"
        />
        {points.map((p, i) => (
          <rect
            key={i}
            x={x(i) - 239 / points.length}
            width={480 / Math.max(1, points.length - 1)}
            y="12"
            height="172"
            fill="transparent"
            onMouseEnter={() => setHover(i)}
            onPointerDown={() => setHover(i)}
          />
        ))}
      </svg>
      <input
        className="si-range"
        type="range"
        min="0"
        max={points.length - 1}
        value={focus}
        aria-label={title + ' date'}
        onChange={(e) => setHover(+e.target.value)}
      />
      <div className="si-tip">
        {p.day} · {labels[0]} {fmt(p.a)} · {labels[1]} {fmt(p.b)} {p.note}
      </div>
    </section>
  );
}
const risks = Object.keys(colors);
const sorts = {
  Risk: (r: Row) => risks.indexOf(r.risk),
  Medicine: (r: Row) => r.sku,
  Pharmacy: (r: Row) => r.name,
  Available: (r: Row) => r.available,
  Demand: (r: Row) => r.forecast?.rate ?? -1,
  Coverage: (r: Row) => r.forecast?.coverage ?? Infinity,
  Shortage: (r: Row) => r.forecast?.shortage ?? 'z',
  Model: (r: Row) => r.scores[0]?.name ?? 'z',
};
export default function Intelligence({
  admin,
  api,
}: {
  admin: boolean;
  api: Api;
}) {
  const [data, set] = useState<Data>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [selected, select] = useState(''),
    [q, search] = useState(''),
    [site, filter] = useState(''),
    [level, limit] = useState(''),
    [sort, order] = useState<keyof typeof sorts>('Risk'),
    [desc, reverse] = useState(false);
  async function load(save = false) {
    fail('');
    wait(true);
    try {
      set(
        await api<Data>(
          save ? 'shortage/snapshot' : 'shortage',
          save ? 'POST' : 'GET',
          save ? {} : undefined,
        ),
      );
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const rows = data?.rows ?? [],
    sites = [...new Set(rows.map((r) => r.name))];
  const list = rows
    .filter(
      (r) =>
        (!site || site === r.name) &&
        (!level || level === r.risk) &&
        (r.medicine + ' ' + r.sku + ' ' + r.name)
          .toLowerCase()
          .includes(q.toLowerCase().trim()),
    )
    .sort((a, b) => {
      const x = sorts[sort](a),
        y = sorts[sort](b);
      return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1);
    });
  const key = (r: Row) => r.pharmacy + r.product;
  const row = rows.find((r) => key(r) === selected);
  const count = (risk: string) => rows.filter((r) => r.risk === risk).length;
  const kpis = [
    ['Medicines monitored', new Set(rows.map((r) => r.sku)).size],
    ['Critical risks', count('CRITICAL')],
    [
      'High-risk SKUs',
      new Set(rows.filter((r) => r.risk === 'HIGH').map((r) => r.sku)).size,
    ],
    [
      'Sites with gaps',
      new Set(rows.filter((r) => r.forecast?.shortage).map((r) => r.pharmacy))
        .size,
    ],
    [
      'SKUs lacking data',
      new Set(rows.filter((r) => !r.forecast).map((r) => r.sku)).size,
    ],
  ];
  function open(k: string) {
    select(k);
    window.scrollTo(0, 0);
  }
  return (
    <div className="si">
      <div className="si-head">
        <div>
          <small>
            INVENTORY ANALYTICS &nbsp; / &nbsp; {data?.today} · DHAKA
          </small>
          <h1>Shortage Intelligence</h1>
          <p>
            Simulated inventory forecasts · fictional demand and fulfilled demo
            orders
          </p>
        </div>
        <button className="secondary" disabled={busy} onClick={() => load()}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>
      {busy && <p role="status">Calculating forecasts…</p>}
      {error && <p role="alert">{error} Use Refresh to retry.</p>}
      {data &&
        (!rows.length ? (
          <p>No active pharmacy inventory to monitor.</p>
        ) : row ? (
          <>
            <div className="si-head">
              <button className="secondary" onClick={() => open('')}>
                <ArrowLeft size={16} /> Overview
              </button>
              <select
                aria-label="Pharmacy and medicine"
                value={selected}
                onChange={(e) => open(e.target.value)}
              >
                {rows.map((r) => (
                  <option key={key(r)} value={key(r)}>
                    {r.name} · {r.sku}
                  </option>
                ))}
              </select>
            </div>
            <Detail
              key={selected + JSON.stringify(row)}
              {...{ row, admin, api, data }}
              reload={() => load()}
            />
          </>
        ) : (
          <>
            <div className="si-kpi">
              {kpis.map(([l, n], i) => (
                <div key={l} className="card">
                  <small>{l}</small>
                  <strong
                    style={{
                      color:
                        i === 1
                          ? colors.CRITICAL
                          : i === 2
                            ? colors.HIGH
                            : undefined,
                    }}
                  >
                    {n}
                  </strong>
                </div>
              ))}
            </div>
            <div className="si-grid">
              <Bars
                title="Risk distribution"
                values={risks.map((l) => [l, count(l)])}
              />
              <Bars
                title="Projected shortages by pharmacy"
                values={sites.map((s) => [
                  s,
                  rows.filter((r) => r.name === s && r.forecast?.shortage)
                    .length,
                ])}
              />
            </div>
            {admin && (
              <section className="card">
                <div className="si-head">
                  <div>
                    <h2>Shortage alerts</h2>
                    <p>
                      Save the current forecast to record projected gaps for
                      review.
                    </p>
                  </div>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => load(true)}
                  >
                    <Activity size={16} /> Save forecast
                  </button>
                </div>
                <details>
                  <summary>Recent saved alerts ({data.alerts.length})</summary>
                  {data.alerts.map((a, i) => (
                    <p key={i}>
                      {new Date(a.stamp).toLocaleString()} · {a.name} · {a.sku}{' '}
                      · <Risk risk={a.severity} /> First gap {a.day}
                    </p>
                  ))}
                </details>
              </section>
            )}
            <section className="card">
              <div className="si-head">
                <h2>Stock outlook · 30 days</h2>
                <small>
                  {list.length} of {rows.length} pairs
                </small>
              </div>
              <div className="si-controls">
                <input
                  placeholder="Search medicine or SKU"
                  aria-label="Search medicines"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
                <select
                  aria-label="Pharmacy"
                  value={site}
                  onChange={(e) => filter(e.target.value)}
                >
                  <option value="">All pharmacies</option>
                  {sites.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <select
                  aria-label="Risk"
                  value={level}
                  onChange={(e) => limit(e.target.value)}
                >
                  <option value="">All risks</option>
                  {risks.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <select
                  aria-label="Sort by"
                  value={sort}
                  onChange={(e) => order(e.target.value as keyof typeof sorts)}
                >
                  {Object.keys(sorts).map((s) => (
                    <option key={s} value={s}>
                      Sort · {s}
                    </option>
                  ))}
                </select>
                <button className="secondary" onClick={() => reverse(!desc)}>
                  {desc ? '↓ Descending' : '↑ Ascending'}
                </button>
              </div>
              <div className="si-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Medicine',
                        'Pharmacy',
                        'Available',
                        'Units/day',
                        'Cover (days)',
                        'First gap',
                        'Model',
                        'Risk',
                        'Details',
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((r) => (
                      <tr key={key(r)}>
                        <td>
                          <strong>{r.medicine.split(' · ')[0]}</strong>
                          <small>{r.sku}</small>
                        </td>
                        <td>{r.name}</td>
                        <td>{r.available}</td>
                        <td>{fmt(r.forecast?.rate)}</td>
                        <td>
                          {r.forecast?.rate === 0
                            ? 'Unlimited'
                            : fmt(r.forecast?.coverage)}
                        </td>
                        <td>
                          {r.forecast ? (r.forecast.shortage ?? 'None') : '—'}
                        </td>
                        <td>{r.scores[0]?.name ?? '—'}</td>
                        <td>
                          <Risk risk={r.risk} />
                        </td>
                        <td>
                          <button
                            className="secondary"
                            onClick={() => open(key(r))}
                          >
                            View forecast <ArrowRight size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!list.length && (
                <p>No matching inventory. Try a different filter.</p>
              )}
            </section>
          </>
        ))}
    </div>
  );
}
const presets: [string, number, number][] = [
  ['Normal', 0, 0],
  ['+25%', 25, 0],
  ['+50%', 50, 0],
  ['+100%', 100, 0],
  ['3-day delay', 0, 3],
  ['7-day delay', 0, 7],
  ['+50% & 7-day delay', 50, 7],
];
function Detail({
  row: r,
  admin,
  api,
  data,
  reload,
}: {
  row: Row;
  admin: boolean;
  api: Api;
  data: Data;
  reload: () => void;
}) {
  const [days, duration] = useState(14),
    [change, demand] = useState('0'),
    [stock, adjust] = useState(''),
    [delay, postpone] = useState('0'),
    [qty, quantity] = useState('');
  const [run, show] = useState<Run>(),
    [error, fail] = useState(''),
    [message, status] = useState(''),
    [saving, wait] = useState(false);
  const f = r.forecast,
    t = data.limits;
  const pair = { pharmacy: r.pharmacy, product: r.product };
  const body = JSON.stringify({
    ...pair,
    days,
    change: +change,
    delay: +delay,
    stock: stock === '' ? undefined : +stock,
    quantity: qty === '' ? undefined : +qty,
  });
  useEffect(() => {
    if (!f) return;
    let active = true;
    show(undefined);
    fail('');
    const timer = setTimeout(
      () =>
        api<Run>('shortage/simulate', 'POST', JSON.parse(body))
          .then((x) => {
            if (active) show(x);
          })
          .catch((e) => {
            if (active) fail(e.message);
          }),
      150,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [body, api, f]);
  async function save(day: string, units: number) {
    wait(true);
    status('');
    try {
      await api('shortage/schedule', 'PATCH', { ...pair, day, units });
      reload();
    } catch (e) {
      status((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const points: Point[] = r.history.map((h) => ({
    day: h.day,
    a: h.units,
    note: h.source,
  }));
  if (f)
    points.push(
      ...f.points.slice(0, days).map((p) => ({ day: p.day, b: f.rate })),
    );
  const fields: [
    string,
    string,
    (s: string) => void,
    number,
    number,
    string,
  ][] = [
    ['Available units', stock, adjust, 0, 1000000, String(r.available)],
    ['Demand change (%)', change, demand, -100, 1000, '0'],
    [
      'Next delivery (units)',
      qty,
      quantity,
      0,
      1000000,
      String(r.schedule[0]?.units ?? 0),
    ],
    ['Delay (days)', delay, postpone, 0, 90, '0'],
  ];
  return (
    <>
      <section className="card si-intro">
        <div className="si-head">
          <div>
            <small>
              {r.name} / {r.sku}
            </small>
            <h2>{r.medicine}</h2>
          </div>
          <Risk risk={r.risk} />
        </div>
        <h3>Why this prediction?</h3>
        <p>
          {r.onhand} on hand − {r.reserved} reserved ={' '}
          <b>{r.available} available units</b>.{' '}
          {f ? (
            <>
              Demand changed by {fmt(r.trend)} units/day over the last two
              weekly averages. At {fmt(f.rate)} units/day with {f.incoming}{' '}
              units expected over 30 days,{' '}
              {f.first
                ? 'the first unmet demand falls on ' +
                  f.shortage +
                  ' (day ' +
                  f.first +
                  ')'
                : 'all projected demand is covered for 30 days'}
              . {r.scores[0].name} achieved the lowest validation MAE. Ties use
              RMSE, then model order.
            </>
          ) : (
            <>
              Insufficient history. {r.history.length} of 14 required
              observations available. Forecast and simulation unavailable.
            </>
          )}
        </p>
        <small>
          Academic thresholds · critical through day {t.critical}, high through{' '}
          {t.high}, medium through {t.medium}, low thereafter or no gap.
          Estimates only.
        </small>
      </section>
      <div className="si-grid">
        <Lines
          title="Daily demand"
          unit="units/day"
          labels={['Observed', 'Forecast']}
          points={points}
        />
        <section className="card">
          <h2>Model comparison</h2>
          <p>
            Seven one-day predictions, each using only earlier observations.
            Lower errors are better.
          </p>
          {f && (
            <table>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>MAE</th>
                  <th>RMSE</th>
                  <th>Units/day</th>
                </tr>
              </thead>
              <tbody>
                {r.scores.map((s, i) => (
                  <tr key={s.name}>
                    <td>
                      {s.name}
                      {!i ? ' ✓' : ''}
                    </td>
                    <td>{fmt(s.mae)}</td>
                    <td>{fmt(s.rmse)}</td>
                    <td>{fmt(s.rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p>
            SMA averages seven days. WMA weights them from 1 to 7, newest
            highest. SES smooths the series with α = 0.3.
          </p>
          <details>
            <summary>Demand records ({r.history.length})</summary>
            {r.history.map((h) => (
              <p key={h.day}>
                {h.day} · {h.units} units · {h.source}
              </p>
            ))}
          </details>
        </section>
      </div>
      <section className="card">
        <h2>Expected replenishment</h2>
        {!r.schedule.length && <p>No future deliveries scheduled.</p>}
        {r.schedule.map((d) => (
          <p key={d.day}>
            {d.day} · {d.units} units{' '}
            {admin && (
              <button
                className="secondary"
                disabled={saving}
                onClick={() => save(d.day, 0)}
              >
                Remove
              </button>
            )}
          </p>
        ))}
        {admin && (
          <form
            className="si-controls"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void save(String(form.get('day')), Number(form.get('units')));
            }}
          >
            <label>
              Arrival date
              <input type="date" required name="day" min={data.today} />
            </label>
            <label>
              Units
              <input
                name="units"
                type="number"
                required
                min="1"
                max="1000000"
              />
            </label>
            <button className="secondary" disabled={saving}>
              Set delivery for date
            </button>
          </form>
        )}
        {message && <p role="alert">{message}</p>}
      </section>
      {f && (
        <>
          <section className="card">
            <div className="si-head">
              <h2>
                <ChartNoAxesCombined size={19} /> Stock-stress simulator
              </h2>
              <select
                aria-label="Simulation duration"
                value={days}
                onChange={(e) => duration(+e.target.value)}
              >
                {Array.from({ length: 30 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1} days
                  </option>
                ))}
              </select>
            </div>
            <p>
              Starting units apply to both scenarios. Leave stock and quantity
              blank to use the saved values. With no schedule, a new shipment
              starts tomorrow. Delays shift all deliveries.
            </p>
            <div className="si-controls">
              {presets.map(([name, n, d]) => (
                <button
                  key={name}
                  className={
                    +change === n && +delay === d ? 'primary' : 'secondary'
                  }
                  onClick={() => {
                    demand(String(n));
                    postpone(String(d));
                  }}
                >
                  {name}
                </button>
              ))}
              <button
                className="secondary"
                onClick={() => {
                  adjust('');
                  quantity('');
                  demand('0');
                  postpone('0');
                  duration(14);
                }}
              >
                Reset
              </button>
            </div>
            <div className="si-controls">
              {fields.map(([l, v, set, min, max, placeholder]) => (
                <label key={l}>
                  {l}
                  <input
                    type="number"
                    {...{ min, max, placeholder }}
                    value={v}
                    onChange={(e) => set(e.target.value)}
                  />
                </label>
              ))}
            </div>
            {error && (
              <p role="alert">
                {error} Check input ranges and use whole units and days.
              </p>
            )}
            {!run && !error && <p role="status">Updating simulation…</p>}
            {run && (
              <div className="si-scroll" aria-live="polite">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Scenario',
                        'Available',
                        'Units/day',
                        'Cover (days)',
                        'First gap (30d)',
                        'Risk',
                        'Unmet (' + days + 'd)',
                        'End stock',
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[run.base, run.result].map((v, i) => (
                      <tr key={i}>
                        <td>{i ? 'Simulation' : 'Baseline'}</td>
                        <td>{v.available}</td>
                        <td>{fmt(v.rate)}</td>
                        <td>{v.rate ? fmt(v.coverage) : 'Unlimited'}</td>
                        <td>{v.shortage ?? 'None'}</td>
                        <td>
                          <Risk risk={v.risk} />
                        </td>
                        <td>{fmt(v.unmet)}</td>
                        <td>{fmt(v.points.at(-1)?.stock)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {run && (
            <div className="si-grid">
              <Lines
                title="Projected inventory"
                unit="units"
                labels={['Baseline', 'Simulation']}
                points={[
                  {
                    day: data.today,
                    a: run.base.available,
                    b: run.result.available,
                  },
                  ...run.result.points.map((p, i) => ({
                    day: p.day,
                    a: run.base.points[i].stock,
                    b: p.stock,
                    note:
                      ' · +' +
                      p.incoming +
                      ' incoming · ' +
                      fmt(p.unmet) +
                      ' unmet',
                  })),
                ]}
              />
              <section className="card">
                <h2>Simulated outlook</h2>
                <p>
                  {run.result.available} available · {fmt(run.result.rate)}{' '}
                  units/day · {run.result.incoming} incoming within {days} days.
                  First gap{' '}
                  {run.result.first
                    ? 'on day ' +
                      run.result.first +
                      ' (' +
                      run.result.shortage +
                      ')'
                    : 'outside the 30-day forecast'}
                  . Coverage excludes deliveries.
                </p>
                {admin && (
                  <>
                    <h3>Exact-SKU alternatives · {r.sku}</h3>
                    <p>
                      Low-risk sites with spare units after covering their own
                      demand for {days} days. No stock transfers or orders.
                    </p>
                    {run.options.map((o) => (
                      <p key={o.name}>
                        <b>{o.name}</b> · {o.spare} spare · could cover{' '}
                        {o.cover} units
                      </p>
                    ))}
                    {!run.options.length && (
                      <p>
                        {run.result.unmet
                          ? 'No eligible surplus for this gap.'
                          : 'No unmet demand in this window.'}
                      </p>
                    )}
                  </>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </>
  );
}
