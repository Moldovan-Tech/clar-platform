import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isTooSoon, newUsageIds, usageKeys } from '../src/usageLogic';

describe('usage periods', () => {
  it('uses the day in Spain, the Monday of its week, its month and its year', () => {
    assert.deepEqual(usageKeys(new Date('2026-12-16T10:00:00Z')), {
      day: '2026-12-16',
      week: '2026-12-14',
      month: '2026-12',
      year: '2026'
    });
    // En España ya es el día siguiente (verano, UTC+2) y año nuevo (invierno, UTC+1)
    assert.equal(usageKeys(new Date('2026-07-15T22:30:00Z')).day, '2026-07-16');
    assert.deepEqual(usageKeys(new Date('2026-12-31T23:30:00Z')), {
      day: '2027-01-01',
      week: '2026-12-28',
      month: '2027-01',
      year: '2027'
    });
    // El domingo es de la semana que empezó el lunes anterior
    assert.equal(usageKeys(new Date('2026-12-20T10:00:00Z')).week, '2026-12-14');
  });

  it('counts an account once in each period', () => {
    const now = new Date('2026-12-16T10:00:00Z');
    const all = ['day-2026-12-16', 'week-2026-12-14', 'month-2026-12', 'year-2026'];
    assert.deepEqual(newUsageIds(undefined, now), all);
    assert.deepEqual(newUsageIds('no es una fecha', now), all);
    assert.deepEqual(newUsageIds('2026-12-16T07:00:00Z', now), []);
    assert.deepEqual(newUsageIds('2026-12-15T10:00:00Z', now), ['day-2026-12-16']);
    assert.deepEqual(newUsageIds('2026-12-13T10:00:00Z', now), ['day-2026-12-16', 'week-2026-12-14']);
    assert.deepEqual(newUsageIds('2025-12-16T10:00:00Z', now), all);
    // Una semana a caballo entre dos años no se cuenta dos veces
    assert.deepEqual(newUsageIds('2026-12-30T10:00:00Z', new Date('2027-01-02T10:00:00Z')), [
      'day-2027-01-02',
      'month-2027-01',
      'year-2027'
    ]);
  });

  it('waits a few minutes between two records of the same account', () => {
    const now = new Date('2026-12-16T10:00:00Z');
    assert.equal(isTooSoon('2026-12-16T09:58:00Z', now), true);
    assert.equal(isTooSoon('2026-12-16T09:55:00Z', now), false);
    assert.equal(isTooSoon(undefined, now), false);
  });
});
