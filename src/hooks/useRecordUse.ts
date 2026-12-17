import { useEffect } from 'react';
import type { Functions } from 'firebase/functions';
import { isUseDue, recordUse } from '../services/usage';

// Al abrir la app, después de lo que necesita para arrancar (comprobar el acceso, cargar los datos)
const START_DELAY_MS = 8_000;
// Con la ventana delante mucho rato, cada cuánto se mira si toca apuntarlo
const CHECK_EVERY_MS = 5 * 60_000;

// Apunta que la cuenta usa CLAR (src/services/usage.ts) poco después de abrirla, al volver a ella y mientras está a la
// vista, como mucho una vez por hora o al empezar otro día. Sin conexión no se apunta: se intenta al recuperarla
export const useRecordUse = (functions: Functions, uid: string, hasAccess: boolean) => {
  useEffect(() => {
    if (!hasAccess) return;
    let started = false;
    let last: Date | null = null;
    const record = () => {
      const now = new Date();
      if (!started || document.visibilityState !== 'visible' || !navigator.onLine || !isUseDue(last, now)) return;
      const previous = last;
      last = now;
      recordUse(functions).catch((e) => {
        last = previous;
        console.warn('Could not record the use of the app:', e);
      });
    };
    const start = window.setTimeout(() => {
      started = true;
      record();
    }, START_DELAY_MS);
    const interval = window.setInterval(record, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', record);
    window.addEventListener('focus', record);
    window.addEventListener('online', record);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', record);
      window.removeEventListener('focus', record);
      window.removeEventListener('online', record);
    };
  }, [functions, uid, hasAccess]);
};
