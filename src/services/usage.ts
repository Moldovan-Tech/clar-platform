import { collection, documentId, onSnapshot, query, where, type Firestore } from 'firebase/firestore';
import { httpsCallable, type Functions } from 'firebase/functions';
import { LOCALE, LOCALE_TAG, messages, type Locale } from '../i18n/locale';

// USO DE LA APP: el último uso de cada cuenta (activity/{uid}) y cuántas cuentas distintas la usaron en cada periodo
// (usage/{periodo}). Solo los escribe el servidor (functions/src/usage.ts) y solo los lee la administración.

export const recordUse = async (functions: Functions) => {
  await httpsCallable<{ language: Locale }>(functions, 'recordUse')({ language: LOCALE });
};

// Sin conexión, Firestore responde con lo que haya en la caché de este dispositivo. Vacía no quiere decir que no haya
// datos: se da null («no se sabe»), nunca ceros. Con `includeMetadataChanges` se sabe cuándo lo confirma el servidor

// Solo para la administración: el último uso de cada cuenta, por uid
export const subscribeToActivity = (
  db: Firestore,
  onChange: (lastUsed: Record<string, string> | null) => void,
  onError: (error: Error) => void
) =>
  onSnapshot(
    collection(db, 'activity'),
    { includeMetadataChanges: true },
    (snapshot) =>
      onChange(
        snapshot.empty && snapshot.metadata.fromCache
          ? null
          : Object.fromEntries(snapshot.docs.map((d) => [d.id, String(d.data().lastUsedAt ?? '')] as const))
      ),
    onError
  );

// Verde: en las últimas 24 horas. Amarillo: en la última semana. Rojo: hace más. Sin datos: desde que se apunta el uso
// (1.7.0), la cuenta no ha entrado
export type ActivityLevel = 'recent' | 'week' | 'older' | 'unknown';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const activityLevel = (lastUsedAt: string | undefined, now: Date): ActivityLevel => {
  const elapsed = now.getTime() - Date.parse(lastUsedAt ?? '');
  if (Number.isNaN(elapsed)) return 'unknown';
  if (elapsed <= DAY) return 'recent';
  return elapsed <= 7 * DAY ? 'week' : 'older';
};

const relative = new Intl.RelativeTimeFormat(LOCALE_TAG);
const m = messages(
  {
    unknown: 'Sin datos de uso',
    recent: 'Último uso: hace menos de una hora',
    overWeek: 'Último uso: hace más de 7 días',
    last: (ago: string) => `Último uso: ${ago}`
  },
  {
    unknown: 'No usage data',
    recent: 'Last used: less than an hour ago',
    overWeek: 'Last used: more than 7 days ago',
    last: (ago) => `Last used: ${ago}`
  }
);

export const lastUseLabel = (lastUsedAt: string | undefined, now: Date) => {
  const elapsed = now.getTime() - Date.parse(lastUsedAt ?? '');
  if (Number.isNaN(elapsed)) return m.unknown;
  if (elapsed < HOUR) return m.recent;
  // Hasta 24 horas, en horas, como el círculo verde
  if (elapsed <= DAY) return m.last(relative.format(-Math.floor(elapsed / HOUR), 'hour'));
  // Entre 7 y 8 días ya es rojo: que el texto también lo diga
  if (elapsed > 7 * DAY && elapsed < 8 * DAY) return m.overWeek;
  return m.last(relative.format(-Math.floor(elapsed / DAY), 'day'));
};

export type UsagePeriod = 'day' | 'week' | 'month' | 'year';

export interface UsagePoint {
  key: string;
  // El día con el que empieza el periodo (a medianoche, UTC)
  start: Date;
  accounts: number;
}

// Cuántos periodos se ven en cada gráfica, con el actual
export const USAGE_RANGE: Record<UsagePeriod, number> = { day: 30, week: 12, month: 12, year: 5 };

// Los periodos van en hora de España, como los cuenta el servidor (functions/src/usageLogic.ts)
const spainDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

// Lo mínimo entre dos apuntes del uso de una ventana, salvo que haya empezado otro día en España: ese día cuenta aparte
const RECORD_GAP = HOUR;
export const isUseDue = (last: Date | null, now: Date) =>
  !last || now.getTime() - last.getTime() >= RECORD_GAP || spainDay.format(last) !== spainDay.format(now);

const KEY_LENGTH: Record<UsagePeriod, number> = { day: 10, week: 10, month: 7, year: 4 };

// Los últimos periodos, del más antiguo al actual
export const usagePeriods = (period: UsagePeriod, now: Date): { key: string; start: Date }[] => {
  const [year, month, day] = spainDay.format(now).split('-').map(Number);
  const weekday = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
  const startOf: Record<UsagePeriod, (ago: number) => number> = {
    day: (ago) => Date.UTC(year, month - 1, day - ago),
    week: (ago) => Date.UTC(year, month - 1, day - weekday - 7 * ago),
    month: (ago) => Date.UTC(year, month - 1 - ago, 1),
    year: (ago) => Date.UTC(year - ago, 0, 1)
  };
  return Array.from({ length: USAGE_RANGE[period] }, (_, i) => {
    const start = new Date(startOf[period](USAGE_RANGE[period] - 1 - i));
    return { key: start.toISOString().slice(0, KEY_LENGTH[period]), start };
  });
};

// Con los periodos sin uso, a cero
export const usageSeries = (period: UsagePeriod, counts: Record<string, number>, now: Date): UsagePoint[] =>
  usagePeriods(period, now).map(({ key, start }) => ({ key, start, accounts: counts[key] ?? 0 }));

// Solo para la administración: las cuentas de cada periodo desde `firstKey`, por su clave
export const subscribeToUsage = (
  db: Firestore,
  period: UsagePeriod,
  firstKey: string,
  onChange: (counts: Record<string, number> | null, fromCache: boolean) => void,
  onError: (error: Error) => void
) =>
  onSnapshot(
    query(
      collection(db, 'usage'),
      where(documentId(), '>=', `${period}-${firstKey}`),
      where(documentId(), '<=', `${period}-9999-99-99`)
    ),
    { includeMetadataChanges: true },
    (snapshot) =>
      onChange(
        snapshot.empty && snapshot.metadata.fromCache
          ? null
          : Object.fromEntries(
              snapshot.docs.map((d) => [d.id.slice(period.length + 1), Number(d.data().accounts ?? 0)] as const)
            ),
        snapshot.metadata.fromCache
      ),
    onError
  );
