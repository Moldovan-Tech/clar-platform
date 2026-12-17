import { adminDb } from './adminApp';

// El último uso de una cuenta (ver usage.ts). Va aparte de usage.ts para que access.ts lo use sin importarlo (usage.ts
// importa de access.ts).
export const activityDoc = (uid: string) => adminDb().doc(`activity/${uid}`);

// Al eliminar la cuenta. Los totales (usage) se quedan: no dicen de quién son
export const forgetActivity = async (uid: string) => {
  await activityDoc(uid).delete();
};
