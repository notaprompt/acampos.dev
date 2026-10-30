import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCashScenario } from '../src/lib/impairment.ts';

test('reference case pays operating and financing costs over 36 months', () => {
  const result = calculateCashScenario({ delay: 0, utilization: 80, price: 100 });
  assert.equal(result.onlineMonths, 36);
  assert.equal(result.revenue, 28_800_000);
  assert.equal(result.operatingCosts, 14_400_000);
  assert.equal(result.financingAndHoldingCosts, 12_600_000);
  assert.equal(result.cash, 1_800_000);
});

test('six-month delay removes earnings but not ongoing financing and holding costs', () => {
  const result = calculateCashScenario({ delay: 6, utilization: 80, price: 100 });
  assert.equal(result.onlineMonths, 30);
  assert.equal(result.cash, -600_000);
});

test('lower realized price reduces revenue without reducing utilization-linked costs', () => {
  const result = calculateCashScenario({ delay: 0, utilization: 80, price: 70 });
  assert.equal(result.operatingCosts, 14_400_000);
  assert.equal(result.cash, -6_840_000);
});

test('idle but online facility still pays fixed operating costs', () => {
  assert.equal(calculateCashScenario({ delay: 0, utilization: 0, price: 100 }).cash, -19_800_000);
});

test('facility delayed beyond the horizon earns nothing and pays only carrying obligations', () => {
  const result = calculateCashScenario({ delay: 36, utilization: 100, price: 120 });
  assert.equal(result.revenue, 0);
  assert.equal(result.operatingCosts, 0);
  assert.equal(result.cash, -12_600_000);
});

test('stronger case can improve rather than always impair cash generation', () => {
  assert.equal(calculateCashScenario({ delay: 0, utilization: 100, price: 120 }).cash, 14_400_000);
});

test('rejects non-finite and out-of-range assumptions rather than reporting misleading results', () => {
  for (const inputs of [
    { delay: -1, utilization: 80, price: 100 },
    { delay: 37, utilization: 80, price: 100 },
    { delay: 0, utilization: 101, price: 100 },
    { delay: 0, utilization: -1, price: 100 },
    { delay: 0, utilization: 80, price: -1 },
    { delay: 0, utilization: 80, price: 121 },
    { delay: NaN, utilization: 80, price: 100 },
  ]) assert.throws(() => calculateCashScenario(inputs), RangeError);
});
