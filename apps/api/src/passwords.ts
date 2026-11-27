import type { PoolClient } from 'pg';
import { z } from 'zod';
import { changed } from '../../../packages/jmap/client.mjs';
import { ApiError, audit, equal, hmac, managementCall, pool, secret } from './system.js';

export const accountPassword = z.string().min(16).max(128)
  .refine((value) => !/[\u0000-\u001f\u007f]/u.test(value));

export type PasswordPhase = 'pending' | 'required';
type Requirement = { phase: PasswordPhase; verifier: string | null };

export async function passwordRequirement(db: Pick<PoolClient, 'query'>, accountId: string) {
  return (await db.query<Requirement>(
    'SELECT phase,verifier FROM password_change_requirements WHERE account_id=$1', [accountId],
  )).rows[0];
}

const verify = (accountId: string, value: string) =>
  hmac(secret('app/session'), `temporary-password:${accountId}:${value}`);

export async function lockAccount<T>(accountId: string, operation: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('SELECT pg_advisory_lock(37561,hashtext($1))', [accountId]);
  } catch (error) {
    db.release(true);
    throw error;
  }
  try {
    return await operation(db);
  } finally {
    await db.query('SELECT pg_advisory_unlock(37561,hashtext($1))', [accountId]).then(
      () => db.release(),
      () => db.release(true),
    );
  }
}

async function updatePassword(accountId: string, password: string, temporary: boolean) {
  type CredentialList = { credentials?: Record<string, { '@type'?: string }> };
  const { list } = await managementCall<{ list: CredentialList[] }>('Account/get', {
    ids: [accountId], properties: ['id', 'credentials'],
  });
  if (!list[0]) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', 'This mailbox is unavailable.');
  const entries = Object.entries(list[0].credentials ?? {});
  const passwordKey = entries.find(([, credential]) => credential['@type'] === 'Password')?.[0];
  const expiresAt = temporary ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null;
  const update = passwordKey === undefined
    ? { ['credentials/' + (Math.max(-1, ...entries.map(([key]) => Number(key))) + 1)]: {
      '@type': 'Password', secret: password, expiresAt,
    } }
    : { ['credentials/' + passwordKey + '/secret']: password, ['credentials/' + passwordKey + '/expiresAt']: expiresAt };
  const result = await managementCall('Account/set', { update: { [accountId]: update } });
  changed(result, 'updated', accountId);
}

export async function resetMailboxPassword(accountId: string, password: string, temporary: boolean,
  actor: string, requestId: string) {
  await lockAccount(accountId, async (db) => {
    await db.query(`INSERT INTO password_change_requirements(account_id, phase) VALUES ($1,'pending')
      ON CONFLICT (account_id) DO UPDATE SET phase='pending',verifier=NULL,updated_at=now()`, [accountId]);
    await db.query('DELETE FROM oauth_sessions WHERE account_id=$1', [accountId]);
    try {
      await updatePassword(accountId, password, temporary);
    } catch (error) {
      await audit(db, actor, 'account.password.reset', accountId, requestId, 'unconfirmed', { temporary });
      throw error;
    }
    await db.query('DELETE FROM oauth_sessions WHERE account_id=$1', [accountId]);
    if (temporary) {
      await db.query("UPDATE password_change_requirements SET phase='required',verifier=$2,updated_at=now() WHERE account_id=$1",
        [accountId, verify(accountId, password)]);
    } else {
      await db.query('DELETE FROM password_change_requirements WHERE account_id=$1', [accountId]);
    }
    await audit(db, actor, 'account.password.reset', accountId, requestId, 'success', { temporary });
  });
}

export async function finishTemporaryPassword(accountId: string, temporary: string, password: string, requestId: string) {
  if (equal(temporary, password)) throw new ApiError(422, 'PASSWORD_REUSED', 'Choose a different password.');
  await lockAccount(accountId, async (db) => {
    const requirement = await passwordRequirement(db, accountId);
    if (requirement?.phase !== 'required' || !requirement.verifier) {
      throw new ApiError(409, 'PASSWORD_CHANGE_UNAVAILABLE', 'There is no active temporary password for this mailbox.');
    }
    if (!equal(requirement.verifier, verify(accountId, temporary))) {
      throw new ApiError(403, 'TEMPORARY_PASSWORD_INVALID', 'The temporary password does not match.');
    }
    await updatePassword(accountId, password, false);
    await db.query('DELETE FROM oauth_sessions WHERE account_id=$1', [accountId]);
    await db.query('DELETE FROM password_change_requirements WHERE account_id=$1', [accountId]);
    await audit(db, accountId, 'account.password.complete', accountId, requestId);
  });
}
