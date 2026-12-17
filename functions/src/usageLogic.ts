// USO DE LA APP, reglas puras: en qué día, semana, mes y año cae un uso, y en cuáles cuenta por primera vez una cuenta.
// Los periodos van en hora de España, para todas las cuentas igual. La app calcula los mismos (src/services/usage.ts).
export const USAGE_TIME_ZONE = 'Europe/Madrid';

export type UsagePeriod = 'day' | 'week' | 'month' | 'year';

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: USAGE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

// day: 2026-12-16 · week: su lunes, 2026-12-14 · month: 2026-12 · year: 2026
export const usageKeys = (at: Date): Record<UsagePeriod, string> => {
  const day = dayFormat.format(at);
  const monday = new Date(`${day}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return { day, week: monday.toISOString().slice(0, 10), month: day.slice(0, 7), year: day.slice(0, 4) };
};

// Los contadores en los que la cuenta entra con este uso: los periodos en los que aún no había usado CLAR. Basta con su
// último uso, así que no hace falta guardar qué días entró
export const newUsageIds = (previous: string | undefined, now: Date): string[] => {
  const current = usageKeys(now);
  const last = previous && !Number.isNaN(Date.parse(previous)) ? usageKeys(new Date(previous)) : null;
  return (Object.keys(current) as UsagePeriod[])
    .filter((period) => !last || current[period] > last[period])
    .map((period) => `${period}-${current[period]}`);
};

// Entre dos apuntes de una cuenta: varios dispositivos o recargas seguidas no escriben cada vez
export const USAGE_MIN_INTERVAL_MS = 5 * 60_000;

export const isTooSoon = (previous: string | undefined, now: Date) => {
  const elapsed = now.getTime() - Date.parse(previous ?? '');
  return elapsed < USAGE_MIN_INTERVAL_MS;
};
