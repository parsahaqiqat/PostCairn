import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { changed, MailError } from '../../../packages/jmap/client.mjs';
import { forbidden, lockMailbox, mailboxAccessPolicy, mailboxForAdmin, mailboxQuota, mailboxSuspended, owns,
  permits, security, setMailboxAccess, setMailboxQuota } from './admin-accounts.js';
import type { Session } from './auth.js';
import { ApiError, audit, managementCall, pool, transaction } from './system.js';
import { log } from './log.js';

const path = '/api/v1/admin/storage-rules';
const day = 86_400_000;
const reasonField = z.string().trim().min(3).max(500);
const accountIdField = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const quotaField = z.number().int().min(1).max(10 * 1024 ** 4).nullable();
const taskChange = z.discriminatedUnion('action', [
  z.object({ accountId: accountIdField, action: z.literal('quota'), quotaBytes: quotaField }).strict(),
  z.object({ accountId: accountIdField, action: z.literal('suspend') }).strict(),
]);
const taskSchedule = z.object({
  change: taskChange, runAt: z.iso.datetime({ offset: true }), reason: reasonField,
  expectedQuotaBytes: quotaField.optional(),
}).strict();

type Task = {
  id: string; account_id: string; domain: string; address: string; created_by: string;
  action: 'quota' | 'suspend'; quota_bytes: string | null; previous_quota_bytes: string | null; reason: string;
  run_at: Date; finished_at: Date | null; status: 'scheduled' | 'completed' | 'cancelled' | 'failed';
  attempts: number; failure_code: string | null;
};
const fromPgQuota = (value: string | null) => value === null ? null : Number(value);
const retentionTag = (duration: number | null) => `"${duration}"`;
function publicTask(task: Task) {
  return { id: task.id, address: task.address, action: task.action, quotaBytes: fromPgQuota(task.quota_bytes),
    reason: task.reason, runAt: task.run_at, finishedAt: task.finished_at, status: task.status,
    attempts: task.attempts, failure: task.failure_code };
}
function requireStorageAdmin(user: Session) {
  if (!security(user) && !user.roles.some(({ role, domain }) => role === 'domain_admin' && domain)) forbidden();
  return user;
}

async function previewTask(actor: Session, change: z.infer<typeof taskChange>, db?: PoolClient) {
  const account = await mailboxForAdmin(actor, change.accountId, change.action === 'quota' ? 'quota' : 'access', db);
  if (change.action === 'suspend') {
    mailboxAccessPolicy(account);
    if (mailboxSuspended(account)) throw new ApiError(409, 'MAILBOX_SUSPENDED', 'This mailbox is already suspended.');
  } else if (change.quotaBytes === mailboxQuota(account)) {
    throw new ApiError(409, 'QUOTA_UNCHANGED', 'Choose a different storage limit.');
  }
  return { domain: account.domain, address: account.name + '@' + account.domain,
    usedBytes: account.usedDiskQuota ?? null, quotaBytes: mailboxQuota(account) };
}

async function trashRetention() {
  const result = await managementCall<{ state?: string; list: { expungeTrashAfter: number | null }[] }>('DataRetention/get', {
    ids: ['singleton'], properties: ['id', 'expungeTrashAfter'],
  });
  const duration = result.list[0]?.expungeTrashAfter;
  if (duration !== null && (typeof duration !== 'number' || !Number.isSafeInteger(duration) || duration < 0)) {
    throw new ApiError(502, 'RETENTION_UNAVAILABLE', 'The mail server did not report its Trash and Junk retention setting.');
  }
  return { state: result.state, duration };
}

export function registerStorageRules(app: FastifyInstance, requireAdmin: (request: FastifyRequest, mutate?: boolean) => Promise<Session>) {
  app.get(path + '/tasks', async (request) => {
    const actor = requireStorageAdmin(await requireAdmin(request));
    const domains = actor.roles.filter(({ role }) => role === 'domain_admin').map(({ domain }) => domain);
    const { rows } = await pool.query<Task>(`SELECT * FROM storage_tasks WHERE $1::boolean OR domain=ANY($2::text[])
      ORDER BY (status='scheduled') DESC, created_at DESC LIMIT 100`, [security(actor), domains]);
    return { data: rows.map(publicTask) };
  });

  app.post(path + '/tasks/preview', async (request) => {
    const actor = requireStorageAdmin(await requireAdmin(request, true));
    return { data: await previewTask(actor, taskChange.parse(request.body)) };
  });

  app.post(path + '/tasks', async (request, reply) => {
    const actor = requireStorageAdmin(await requireAdmin(request, true));
    const { change, runAt, reason, expectedQuotaBytes } = taskSchedule.parse(request.body);
    const time = Date.parse(runAt);
    if (time <= Date.now() || time > Date.now() + 365 * day) {
      throw new ApiError(422, 'INVALID_TASK_DATE', 'Choose a future time no more than 365 days away.');
    }
    const task = await transaction(async (db) => {
      await lockMailbox(db, change.accountId);
      const previous = await previewTask(actor, change, db);
      if (change.action === 'quota' && expectedQuotaBytes !== previous.quotaBytes) {
        throw new ApiError(409, 'QUOTA_CHANGED', 'The storage limit changed. Preview your task again.');
      }
      const { rows } = await db.query<Task>(`INSERT INTO storage_tasks
        (id, account_id, domain, address, created_by, action, quota_bytes, previous_quota_bytes, reason, run_at, available_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) ON CONFLICT DO NOTHING RETURNING *`,
      [randomUUID(), change.accountId, previous.domain, previous.address, actor.accountId, change.action,
        change.action === 'quota' ? change.quotaBytes : null, previous.quotaBytes, reason, runAt]);
      if (!rows[0]) throw new ApiError(409, 'TASK_ALREADY_SCHEDULED', 'Cancel the existing task for this mailbox and action first.');
      await audit(db, actor.accountId, 'storage.task.schedule', rows[0].id, request.id, 'success',
        { target: change.accountId, action: change.action, runAt, reason });
      return rows[0];
    });
    return reply.code(201).send({ data: publicTask(task) });
  });

  app.delete(path + '/tasks/:id', async (request, reply) => {
    const actor = requireStorageAdmin(await requireAdmin(request, true));
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    await transaction(async (db) => {
      const { rows: [task] } = await db.query<Task>('SELECT * FROM storage_tasks WHERE id=$1 FOR UPDATE', [id]);
      if (!task || !permits(actor, task.domain, 'domain_admin')) {
        throw new ApiError(404, 'TASK_NOT_FOUND', 'This task is unavailable.');
      }
      if (task.status !== 'scheduled') throw new ApiError(409, 'TASK_FINISHED', 'This task has already finished.');
      if (task.attempts > 0) throw new ApiError(409, 'TASK_STARTED', 'This task has already started. Check its outcome before changing the mailbox.');
      await db.query("UPDATE storage_tasks SET status='cancelled',finished_at=now() WHERE id=$1", [id]);
      await audit(db, actor.accountId, 'storage.task.cancel', id, request.id, 'success', { target: task.account_id });
    });
    return reply.code(204).send();
  });

  app.get(path + '/retention', async (request, reply) => {
    if (!owns(await requireAdmin(request))) forbidden();
    const current = await trashRetention();
    return reply.header('etag', retentionTag(current.duration)).send({ data: { days: current.duration === null ? null : current.duration / day } });
  });

  app.put(path + '/retention', async (request, reply) => {
    const actor = await requireAdmin(request, true);
    if (!owns(actor)) forbidden();
    const { days, reason } = z.object({ days: z.number().int().min(1).max(3650).nullable(), reason: reasonField }).strict().parse(request.body);
    const duration = days === null ? null : days * day;
    const applied = await transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(37567,1)');
      const current = await trashRetention();
      if (request.headers['if-match'] !== retentionTag(current.duration)) {
        throw new ApiError(409, 'RETENTION_CHANGED', 'Reload the retention setting before saving.');
      }
      if (duration !== current.duration) {
        try {
          changed(await managementCall('DataRetention/set', { ifInState: current.state,
            update: { singleton: { expungeTrashAfter: duration } } }), 'updated', 'singleton');
        } catch (error) {
          if (error instanceof MailError && error.type === 'stateMismatch') {
            throw new ApiError(409, 'RETENTION_CHANGED', 'Reload the retention setting before saving.');
          }
          throw error;
        }
      }
      let reloaded = true;
      try {
        changed(await managementCall('Action/set', { create: { reload: { '@type': 'ReloadSettings' } } }), 'created', 'reload');
      } catch (error) {
        if (!(error instanceof MailError)) throw error;
        reloaded = false;
      }
      await audit(db, actor.accountId, 'storage.retention.update', 'trash-and-junk', request.id, reloaded ? 'success' : 'unconfirmed',
        { previousDays: current.duration === null ? null : current.duration / day, days, reason });
      return reloaded;
    });
    if (!applied) throw new ApiError(503, 'RETENTION_RELOAD_UNCONFIRMED', 'The setting was saved. Reload the form and apply it again to retry the mail server reload.');
    return reply.header('etag', retentionTag(duration)).send({ data: { days } });
  });
}

async function applyTask(db: PoolClient, task: Task) {
  await lockMailbox(db, task.account_id);
  const { rows: roles } = await db.query<Session['roles'][number]>('SELECT role,domain FROM app_roles WHERE account_id=$1', [task.created_by]);
  const account = await mailboxForAdmin({ roles }, task.account_id, task.action === 'quota' ? 'quota' : 'access', db);
  if (account.domain !== task.domain || account.name + '@' + account.domain !== task.address) {
    throw new ApiError(409, 'MAILBOX_CHANGED', 'The mailbox address changed after scheduling.');
  }
  if (task.action === 'quota') {
    const desired = fromPgQuota(task.quota_bytes);
    const current = mailboxQuota(account);
    if (current === desired) return;
    if (current !== fromPgQuota(task.previous_quota_bytes)) {
      throw new ApiError(409, 'QUOTA_CHANGED', 'The storage limit changed after scheduling.');
    }
    await setMailboxQuota(account.id, desired);
  } else {
    await setMailboxAccess(db, account, true);
  }
}

export async function processStorageTask() {
  const result = await transaction(async (db) => {
    const { rows: [task] } = await db.query<Task>(`SELECT * FROM storage_tasks WHERE status='scheduled' AND available_at<=now()
      ORDER BY available_at LIMIT 1 FOR UPDATE SKIP LOCKED`);
    if (!task) return;
    const attempts = task.attempts + 1;
    let failure: string | null = null;
    try {
      await applyTask(db, task);
    } catch (error) {
      if (error instanceof ApiError) failure = error.code;
      else if (error instanceof MailError && error.status < 500) failure = 'MAIL_CHANGE_REJECTED';
      else if (error instanceof MailError && attempts < 3) {
        await db.query("UPDATE storage_tasks SET attempts=$2,available_at=now()+interval '1 minute' WHERE id=$1", [task.id, attempts]);
        return { id: task.id, status: 'retry' };
      } else if (error instanceof MailError) failure = 'MAIL_CHANGE_UNCONFIRMED';
      else throw error;
    }
    const status = failure ? 'failed' : 'completed';
    await db.query('UPDATE storage_tasks SET status=$2,attempts=$3,failure_code=$4,finished_at=now() WHERE id=$1',
      [task.id, status, attempts, failure]);
    await audit(db, task.created_by, 'storage.task.run', task.id, task.id, failure ? 'failed' : 'success',
      { target: task.account_id, action: task.action, reason: task.reason, failure });
    return { id: task.id, status };
  });
  if (result) log(result.status === 'completed' ? 'info' : 'warn', 'storage.task.result', { taskId: result.id, outcome: result.status });
}
