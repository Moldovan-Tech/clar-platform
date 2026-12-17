import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './adminApp';
import { REGION, adminEmail } from './access';
import { isAdminToken, type AccessRecord } from './accessLogic';
import { onUserCall, requireAuth } from './callable';
import { activityDoc } from './usageCleanup';
import { isTooSoon, newUsageIds } from './usageLogic';

// USO DE LA APP, para la administración: activity/{uid} ({ lastUsedAt }) guarda solo el último uso de cada cuenta, y
// usage/{periodo} ({ accounts }) cuántas cuentas distintas la usaron ese día, semana, mes o año, sin decir cuáles. Los
// escribe solo este servidor y los lee solo la administración, cuya cuenta no suma en los totales.

// En una transacción: dos dispositivos a la vez no cuentan la cuenta dos veces, y una cuenta sin acceso (o que se está
// eliminando) no apunta nada
export const saveUse = (uid: string, { counts, now }: { counts: boolean; now: Date }) =>
  adminDb().runTransaction(async (tx) => {
    const [access, activity] = await Promise.all([tx.get(adminDb().doc(`access/${uid}`)), tx.get(activityDoc(uid))]);
    if ((access.data() as AccessRecord | undefined)?.status !== 'approved') return false;
    const previous = activity.data()?.lastUsedAt as string | undefined;
    // Un uso seguido de otro no se vuelve a apuntar, salvo que entretanto haya empezado otro día (pasada la medianoche)
    const ids = newUsageIds(previous, now);
    if (ids.length === 0 && isTooSoon(previous, now)) return false;
    tx.set(activityDoc(uid), { lastUsedAt: now.toISOString() });
    if (counts) {
      for (const id of ids)
        tx.set(adminDb().doc(`usage/${id}`), { accounts: FieldValue.increment(1) }, { merge: true });
    }
    return true;
  });

// La app la llama poco después de abrirse, al volver a ella y mientras está a la vista (src/hooks/useRecordUse.ts)
export const recordUse = onUserCall({ region: REGION }, async (request) => {
  const auth = requireAuth(request);
  await saveUse(auth.uid, { counts: !isAdminToken(auth.token, adminEmail()), now: new Date() });
  return { ok: true };
});
