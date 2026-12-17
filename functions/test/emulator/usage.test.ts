import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { adminDb } from '../../src/adminApp';
import type { CallableRequest } from 'firebase-functions/https';
import { recordUse, saveUse } from '../../src/usage';
import { forgetActivity } from '../../src/usageCleanup';
import { usageKeys } from '../../src/usageLogic';

// Se ejecuta contra el emulador de Firestore (npm run test:push): el último uso de cada cuenta y los totales
// El proyecto del emulador: firebase-admin lo lee al usarse por primera vez (adminDb), no al importarse
process.env.GCLOUD_PROJECT ??= 'demo-neuroproductivity';

const db = adminDb();
const access = (uid: string, status: string) => db.doc(`access/${uid}`).set({ status, email: `${uid}@example.com` });
const lastUse = async (uid: string) => (await db.doc(`activity/${uid}`).get()).data()?.lastUsedAt as unknown;
const accounts = async (id: string) => (await db.doc(`usage/${id}`).get()).data()?.accounts as unknown;

const UIDS = ['uso-a', 'uso-b', 'uso-c'];
const clear = async () => {
  await Promise.all(UIDS.flatMap((uid) => [db.doc(`activity/${uid}`).delete(), db.doc(`access/${uid}`).delete()]));
  await db.recursiveDelete(db.collection('usage'));
};
const at = (iso: string) => ({ counts: true, now: new Date(iso) });

describe('app usage', () => {
  beforeEach(clear);
  after(clear);

  it('keeps the last use of each account and counts different accounts in each period', async () => {
    await Promise.all([access('uso-a', 'approved'), access('uso-b', 'approved')]);
    await saveUse('uso-a', at('2026-12-15T10:00:00Z'));
    await saveUse('uso-a', at('2026-12-15T18:00:00Z'));
    await saveUse('uso-b', at('2026-12-15T11:00:00Z'));
    await saveUse('uso-a', at('2026-12-16T10:00:00Z'));
    assert.equal(await lastUse('uso-a'), '2026-12-16T10:00:00.000Z');
    assert.equal(await accounts('day-2026-12-15'), 2);
    assert.equal(await accounts('day-2026-12-16'), 1);
    assert.equal(await accounts('week-2026-12-14'), 2);
    assert.equal(await accounts('month-2026-12'), 2);
    assert.equal(await accounts('year-2026'), 2);
  });

  it('counts an account once when two devices open the app at the same time', async () => {
    await access('uso-a', 'approved');
    await Promise.all([saveUse('uso-a', at('2026-12-15T10:00:00Z')), saveUse('uso-a', at('2026-12-15T10:00:01Z'))]);
    assert.equal(await accounts('day-2026-12-15'), 1);
  });

  it('counts the new day, month and year right after midnight in Spain, even a few minutes after the last use', async () => {
    await access('uso-a', 'approved');
    await saveUse('uso-a', at('2026-12-31T22:58:00Z'));
    await saveUse('uso-a', at('2026-12-31T23:01:00Z'));
    await saveUse('uso-a', at('2026-12-31T23:02:00Z'));
    assert.equal(await accounts('day-2026-12-31'), 1);
    assert.equal(await accounts('day-2027-01-01'), 1);
    assert.equal(await accounts('year-2027'), 1);
    assert.equal(await accounts('week-2026-12-28'), 1);
    assert.equal(await lastUse('uso-a'), '2026-12-31T23:01:00.000Z');
  });

  it('knows the admin by their token, and needs a session', async () => {
    await Promise.all([access('uso-a', 'approved'), access('uso-b', 'approved')]);
    const call = (uid: string, email: string) =>
      recordUse.run({ auth: { uid, token: { email, email_verified: true } }, data: {} } as unknown as CallableRequest);
    const year = `year-${usageKeys(new Date()).year}`;
    await call('uso-a', 'admin@example.com');
    assert.ok(await lastUse('uso-a'));
    assert.equal(await accounts(year), undefined);
    await call('uso-b', 'uso-b@example.com');
    assert.equal(await accounts(year), 1);
    await assert.rejects(Promise.resolve(recordUse.run({ data: {} } as unknown as CallableRequest)));
  });

  it('leaves the admin out of the totals, and records nothing without access', async () => {
    await Promise.all([access('uso-a', 'approved'), access('uso-b', 'revoked')]);
    await saveUse('uso-a', { counts: false, now: new Date('2026-12-15T10:00:00Z') });
    await saveUse('uso-b', at('2026-12-15T10:00:00Z'));
    await saveUse('uso-c', at('2026-12-15T10:00:00Z'));
    assert.equal(await lastUse('uso-a'), '2026-12-15T10:00:00.000Z');
    assert.equal(await lastUse('uso-b'), undefined);
    assert.equal(await lastUse('uso-c'), undefined);
    assert.equal(await accounts('day-2026-12-15'), undefined);
  });

  it('forgets the last use of a deleted account and keeps the totals', async () => {
    await access('uso-a', 'approved');
    await saveUse('uso-a', at('2026-12-15T10:00:00Z'));
    await forgetActivity('uso-a');
    assert.equal(await lastUse('uso-a'), undefined);
    assert.equal(await accounts('day-2026-12-15'), 1);
  });
});
