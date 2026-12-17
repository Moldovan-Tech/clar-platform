import React, { useEffect, useState } from 'react';
import type { Firestore } from 'firebase/firestore';
import { useNow } from '../hooks/useNow';
import { subscribeToUsage, usagePeriods, usageSeries, type UsagePeriod } from '../services/usage';
import { LOCALE_TAG, messages } from '../i18n/locale';

const m = messages(
  {
    title: 'Uso de CLAR',
    intro:
      'Cuántas cuentas distintas usaron CLAR en cada periodo, sin contar la tuya y en hora de España. Se cuenta desde la versión 1.7.0: antes no hay datos.',
    periodGroup: 'Periodo',
    periods: { day: 'Días', week: 'Semanas', month: 'Meses', year: 'Años' } satisfies Record<UsagePeriod, string>,
    current: { day: 'hoy', week: 'esta semana', month: 'este mes', year: 'este año' } satisfies Record<
      UsagePeriod,
      string
    >,
    captions: {
      day: 'Cuentas por día, últimos 30 días',
      week: 'Cuentas por semana, últimas 12 semanas',
      month: 'Cuentas por mes, últimos 12 meses',
      year: 'Cuentas por año, últimos 5 años'
    } satisfies Record<UsagePeriod, string>,
    accounts: (n: number) => `${n === 1 ? 'cuenta' : 'cuentas'}`,
    weekOf: (day: string) => `Semana del ${day}`,
    table: 'Ver los datos en una tabla',
    period: 'Periodo',
    accountsHeader: 'Cuentas',
    loading: 'Cargando…',
    failed: 'No se pudo cargar el uso. Comprueba la conexión.',
    offline: 'Sin conexión: no hay datos de uso guardados en este dispositivo.',
    stale: ' · sin confirmar con el servidor'
  },
  {
    title: 'CLAR usage',
    intro:
      "How many different accounts used CLAR in each period, not counting yours and in Spain's time zone. Counting starts with version 1.7.0: there is no earlier data.",
    periodGroup: 'Period',
    periods: { day: 'Days', week: 'Weeks', month: 'Months', year: 'Years' },
    current: { day: 'today', week: 'this week', month: 'this month', year: 'this year' },
    captions: {
      day: 'Accounts per day, last 30 days',
      week: 'Accounts per week, last 12 weeks',
      month: 'Accounts per month, last 12 months',
      year: 'Accounts per year, last 5 years'
    },
    accounts: (n) => `${n === 1 ? 'account' : 'accounts'}`,
    weekOf: (day) => `Week of ${day}`,
    table: 'View the data in a table',
    period: 'Period',
    accountsHeader: 'Accounts',
    loading: 'Loading…',
    failed: "Couldn't load the usage. Check your connection.",
    offline: "You're offline: there's no usage data saved on this device.",
    stale: ' · not confirmed with the server'
  }
);

const PERIODS: UsagePeriod[] = ['day', 'week', 'month', 'year'];

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat(LOCALE_TAG, { ...options, timeZone: 'UTC' });
  return (date: Date) => formatter.format(date);
};
const dayMonth = format({ day: 'numeric', month: 'short' });
const longDay = format({ day: 'numeric', month: 'long', year: 'numeric' });
const yearOnly = format({ year: 'numeric' });

// Debajo de las barras, corto; en la tabla y al señalar una barra, completo
const SHORT_LABEL: Record<UsagePeriod, (start: Date) => string> = {
  day: dayMonth,
  week: dayMonth,
  month: format({ month: 'short' }),
  year: yearOnly
};
const LONG_LABEL: Record<UsagePeriod, (start: Date) => string> = {
  day: longDay,
  week: (start) => m.weekOf(longDay(start)),
  month: format({ month: 'long', year: 'numeric' }),
  year: yearOnly
};
// Una etiqueta cada tantas barras, contando desde la actual: no caben todas
const LABEL_EVERY: Record<UsagePeriod, number> = { day: 7, week: 3, month: 2, year: 1 };

// Solo para la administración: cuentas que usan CLAR por días, semanas, meses y años
export const UsageAdminView: React.FC<{ db: Firestore }> = ({ db }) => {
  const [period, setPeriod] = useState<UsagePeriod>('day');
  const now = useNow();
  // Lo cargado va con su periodo: al cambiar de uno a otro no se ven los datos del anterior
  const [loaded, setLoaded] = useState<{
    period: UsagePeriod;
    counts: Record<string, number> | null;
    fromCache: boolean;
  } | null>(null);
  const [failed, setFailed] = useState<UsagePeriod | null>(null);
  const firstKey = usagePeriods(period, now)[0].key;
  useEffect(
    () =>
      subscribeToUsage(
        db,
        period,
        firstKey,
        (counts, fromCache) => {
          setLoaded({ period, counts, fromCache });
          setFailed(null);
        },
        (e) => {
          console.error('Error loading usage:', e);
          setFailed(period);
        }
      ),
    [db, period, firstKey]
  );

  const shown = loaded?.period === period ? loaded : null;
  const series = shown?.counts ? usageSeries(period, shown.counts, now) : null;
  const max = Math.max(1, ...(series ?? []).map((p) => p.accounts));
  const current = series?.at(-1)?.accounts ?? 0;

  return (
    <section
      aria-labelledby="usage-title"
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      <div className="space-y-1">
        <h3 id="usage-title" className="text-sm font-bold text-slate-900">
          {m.title}
        </h3>
        <p className="text-xs text-slate-600">{m.intro}</p>
      </div>
      <div role="group" aria-label={m.periodGroup} className="flex flex-wrap gap-2">
        {PERIODS.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setPeriod(value);
              setFailed(null);
            }}
            aria-pressed={period === value}
            className={`min-h-11 rounded-xl px-3 text-xs font-bold ${
              period === value ? 'bg-slate-900 text-white' : 'border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {m.periods[value]}
          </button>
        ))}
      </div>

      {failed === period ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {m.failed}
        </p>
      ) : !series ? (
        <p role="status" className="text-xs text-slate-600">
          {shown ? m.offline : m.loading}
        </p>
      ) : (
        <>
          <p className="text-xs text-slate-600">
            <strong className="mr-1.5 text-3xl font-extrabold text-slate-900">{current}</strong>
            {m.accounts(current)} {m.current[period]}
            {shown?.fromCache && m.stale}
          </p>
          <figure className="space-y-2">
            <figcaption className="text-xs font-semibold text-slate-700">{m.captions[period]}</figcaption>
            {/* Los mismos datos están en la tabla de debajo */}
            <div aria-hidden="true" data-usage-chart>
              <div className="relative flex h-40 items-end gap-0.5 border-b border-slate-300 pt-5">
                <span className="absolute top-0 left-0 text-[10px] text-slate-500 tabular-nums">{max}</span>
                <span className="absolute inset-x-0 top-5 border-t border-slate-100" />
                {series.map(({ key, start, accounts }) => (
                  <div key={key} className="group flex h-full min-w-0 flex-1 items-end justify-center">
                    <div
                      className="w-full max-w-6 rounded-t bg-indigo-600 group-hover:bg-indigo-800"
                      style={{ height: accounts ? `max(4px, ${(accounts / max) * 100}%)` : 0 }}
                    />
                    {/* En una línea fija encima de la gráfica: junto a su barra se saldría de la pantalla en el móvil */}
                    <span className="pointer-events-none absolute top-0 right-0 z-10 hidden max-w-full rounded bg-slate-900 px-1.5 text-[11px] leading-5 whitespace-nowrap text-white group-hover:block">
                      <strong>{accounts}</strong> {m.accounts(accounts)} · {LONG_LABEL[period](start)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex gap-0.5 pt-1">
                {series.map(({ key, start }, i) => (
                  <div key={key} className="relative h-4 min-w-0 flex-1">
                    {(series.length - 1 - i) % LABEL_EVERY[period] === 0 && (
                      <span className="absolute top-0 left-1/2 -translate-x-1/2 text-[10px] whitespace-nowrap text-slate-600">
                        {SHORT_LABEL[period](start)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </figure>
          <details className="text-xs text-slate-700">
            <summary className="cursor-pointer py-2 font-semibold">{m.table}</summary>
            <table className="w-full max-w-sm text-left">
              <caption className="sr-only">{m.captions[period]}</caption>
              <thead>
                <tr className="border-b border-slate-200">
                  <th scope="col" className="py-1.5">
                    {m.period}
                  </th>
                  <th scope="col" className="py-1.5 text-right">
                    {m.accountsHeader}
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...series].reverse().map(({ key, start, accounts }) => (
                  <tr key={key} className="border-b border-slate-100">
                    <th scope="row" className="py-1.5 font-normal">
                      {LONG_LABEL[period](start)}
                    </th>
                    <td className="py-1.5 text-right tabular-nums">{accounts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
};
