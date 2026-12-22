import { it, expect } from 'vitest';
import {
  analyze,
  models,
  metrics,
  evaluate,
  project,
  simulate,
  classify,
  defaults,
  alternatives,
  surplus,
} from '../src/forecast';
import { scope } from '../src/intelligence';
const day = '2026-12-28';
const scenario = { days: 7, change: 100, delay: 0 };
it('uses recent seven values, increasing weights and recursive smoothing', () => {
  expect(models.SMA([100, 1, 2, 3, 4, 5, 6, 7])).toBe(4);
  expect(models.WMA([1, 2, 3])).toBeCloseTo(14 / 6);
  expect(models.SES([10, 20, 10])).toBeCloseTo(12.1);
});
it('measures absolute and squared errors', () => {
  expect(metrics([-3, 4])).toEqual({ mae: 3.5, rmse: Math.sqrt(12.5) });
});
it('validates only from prior observations and selects the minimum', () => {
  const v = Array.from({ length: 14 }, (_, i) => i);
  const scores = evaluate(v);
  expect(scores[0].name).toBe('WMA');
  expect(scores.find((x) => x.name === 'SMA')?.mae).toBe(4);
  expect(evaluate([...Array(13).fill(0), 70])[0].mae).toBe(10);
  expect(evaluate(Array(15).fill(2))[0].name).toBe('SMA');
});
it('distinguishes zero demand from insufficient data', () => {
  expect(evaluate(Array(13).fill(1))).toEqual([]);
  expect(classify(undefined)).toBe('UNKNOWN');
  expect(project(day, 0, 0, [], 7)).toMatchObject({
    coverage: null,
    risk: 'LOW',
    shortage: null,
    unmet: 0,
  });
});
it('covers six full days then three under double demand', () => {
  const schedule = Object.freeze([]) as unknown as {
    day: string;
    units: number;
  }[];
  expect(project(day, 120, 20, schedule, 7)).toMatchObject({
    coverage: 6,
    shortage: '2027-01-04',
    unmet: 20,
  });
  expect(simulate(day, 120, 20, schedule, scenario)).toMatchObject({
    coverage: 3,
    shortage: '2027-01-01',
    unmet: 160,
  });
});
it('applies arrivals before demand and never backfills unmet units', () => {
  const shipments = [{ day: '2026-12-29', units: 40 }];
  const p = simulate(day, 0, 10, shipments, {
    ...scenario,
    change: 0,
    delay: 2,
  });
  expect(p.points[0]).toMatchObject({ stock: 0, unmet: 10 });
  expect(p.points[2].stock).toBe(30);
  expect(p.unmet).toBe(30);
  expect(shipments[0].day).toBe('2026-12-29');
  expect(project(day, 0, 10000000, [], 14).unmet).toBe(140000000);
});
it('uses inclusive thresholds', () => {
  expect([1, 2, 3, 5, 6, 10, 11, null].map((d) => classify(d))).toEqual([
    'CRITICAL',
    'CRITICAL',
    'HIGH',
    'HIGH',
    'MEDIUM',
    'MEDIUM',
    'LOW',
    'LOW',
  ]);
  expect(classify(3, { ...defaults, critical: 3 })).toBe('CRITICAL');
});
it('limits shared units by lowest balance and exact product', () => {
  expect(
    surplus(project(day, 10, 2, [{ day: '2027-01-01', units: 50 }], 7)),
  ).toBe(4);
  const input = {
    pharmacy: 'A',
    name: 'A',
    product: 'X',
    medicine: 'X',
    sku: 'X',
    onhand: 20,
    reserved: 3,
    history: Array(14).fill({ units: 1 }),
    schedule: [],
  };
  const target = analyze(input, day, defaults);
  expect(target.available).toBe(17);
  expect(
    alternatives(
      [
        target,
        analyze({ ...input, pharmacy: 'B', product: 'Y' }, day, defaults),
        analyze({ ...input, name: 'C', pharmacy: 'C' }, day, defaults),
      ],
      target,
      day,
      7,
      4,
      defaults,
    ),
  ).toEqual([{ name: 'C', spare: 10, cover: 4 }]);
});
it('denies patients and cross-site simulations', () => {
  const u = { id: '1', email: '', pharmacy_id: 'A' };
  expect(() => scope({ ...u, role: 'patient' })).toThrow();
  expect(() => scope({ ...u, role: 'pharmacy' }, 'B')).toThrow();
  expect(scope({ ...u, role: 'pharmacy' })).toBe('A');
});
