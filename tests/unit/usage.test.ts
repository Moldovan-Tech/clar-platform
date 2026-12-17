import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activityLevel, isUseDue, lastUseLabel, usagePeriods, usageSeries } from '../../src/services/usage.ts';
import { usageKeys, type UsagePeriod } from '../../functions/src/usageLogic.ts';

const now = new Date('2026-12-16T10:00:00Z');
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();

describe('last use of an account', () => {
  it('is green in the last 24 hours, yellow in the last week and red before that', () => {
    assert.equal(activityLevel(ago(0), now), 'recent');
    assert.equal(activityLevel(ago(24), now), 'recent');
    assert.equal(activityLevel(ago(24.1), now), 'week');
    assert.equal(activityLevel(ago(7 * 24), now), 'week');
    assert.equal(activityLevel(ago(7 * 24 + 0.1), now), 'older');
    assert.equal(activityLevel(undefined, now), 'unknown');
    assert.equal(activityLevel('', now), 'unknown');
    // El reloj de este dispositivo, algo atrasado respecto al del servidor
    assert.equal(activityLevel(ago(-0.1), now), 'recent');
  });

  it('is also written, not only a color', () => {
    assert.equal(lastUseLabel(ago(0.5), now), 'Último uso: hace menos de una hora');
    assert.equal(lastUseLabel(ago(5.5), now), 'Último uso: hace 5 horas');
    assert.equal(lastUseLabel(ago(24), now), 'Último uso: hace 24 horas');
    assert.equal(lastUseLabel(ago(80), now), 'Último uso: hace 3 días');
    assert.equal(lastUseLabel(ago(7 * 24), now), 'Último uso: hace 7 días');
    // Ya en rojo: el texto no es el mismo que en amarillo
    assert.equal(lastUseLabel(ago(7 * 24 + 1), now), 'Último uso: hace más de 7 días');
    assert.equal(lastUseLabel(ago(8 * 24), now), 'Último uso: hace 8 días');
    assert.equal(lastUseLabel(undefined, now), 'Sin datos de uso');
  });
});

describe('recording the use', () => {
  it('waits an hour in the same window, unless another day has started in Spain', () => {
    const at = (iso: string) => new Date(iso);
    assert.equal(isUseDue(null, now), true);
    assert.equal(isUseDue(at('2026-12-16T09:01:00Z'), now), false);
    assert.equal(isUseDue(at('2026-12-16T09:00:00Z'), now), true);
    assert.equal(isUseDue(at('2026-12-16T22:58:00Z'), at('2026-12-16T23:01:00Z')), true);
    // Medianoche en UTC, pero no en España
    assert.equal(isUseDue(at('2026-12-16T23:58:00Z'), at('2026-12-17T00:01:00Z')), false);
  });
});

describe('usage charts', () => {
  it('end in the current period and fill the ones without use with zero', () => {
    const days = usageSeries('day', { '2026-12-16': 3, '2026-12-14': 1 }, now);
    assert.equal(days.length, 30);
    assert.equal(days[0].key, '2026-11-17');
    assert.deepEqual(
      days.slice(-3).map((d) => [d.key, d.accounts]),
      [
        ['2026-12-14', 1],
        ['2026-12-15', 0],
        ['2026-12-16', 3]
      ]
    );
    assert.deepEqual(
      usagePeriods('week', now)
        .slice(-2)
        .map((w) => w.key),
      ['2026-12-07', '2026-12-14']
    );
    assert.deepEqual(
      usagePeriods('month', new Date('2027-01-31T10:00:00Z'))
        .slice(-3)
        .map((p) => p.key),
      ['2026-11', '2026-12', '2027-01']
    );
    assert.deepEqual(
      usagePeriods('year', now).map((p) => p.key),
      ['2022', '2023', '2024', '2025', '2026']
    );
  });

  it('use the same periods as the server', () => {
    for (const iso of [
      '2026-12-31T23:30:00Z',
      '2026-12-20T22:59:00Z',
      '2026-07-15T22:30:00Z',
      '2026-03-01T00:00:00Z',
      '2026-03-29T01:00:00Z',
      '2026-10-25T01:00:00Z'
    ]) {
      const at = new Date(iso);
      for (const [period, key] of Object.entries(usageKeys(at)))
        assert.equal(usagePeriods(period as UsagePeriod, at).at(-1)!.key, key, `${iso} ${period}`);
    }
  });
});
