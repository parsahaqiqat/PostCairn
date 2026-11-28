import { writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { basic, MailError, mailClient } from '../../../packages/jmap/client.mjs';
import type { Payload } from './jobs.js';
import { submitDraft } from './mailbox.js';
import { ApiError, mailBase, pool, secret, serviceAddress, transaction, unseal } from './system.js';
import { log } from './log.js';
import { processStorageTask } from './storage-rules.js';

type Job = { id: string; key_id: string; sealed_payload: string };
let stopping = false;
let unavailable = false;
let nextMcpCleanup = 0;
process.once('SIGINT', () => { stopping = true; });
process.once('SIGTERM', () => { stopping = true; });

async function processNext() {
  await pool.query("UPDATE send_jobs SET status='submission_unknown',sealed_payload=NULL,updated_at=now() WHERE status='processing' AND updated_at<now()-interval '2 minutes'");
  await pool.query("UPDATE human_submissions SET status='submission_unknown' WHERE status='processing' AND created_at<now()-interval '2 minutes'");
  const client = mailClient(mailBase(), basic(serviceAddress(), secret('app/service')));
  const account = await client.account();
  const claim = await pool.query<Job>(`WITH next AS (
    SELECT id FROM send_jobs WHERE status='accepted' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    UPDATE send_jobs SET status='processing',updated_at=now() FROM next WHERE send_jobs.id=next.id
    RETURNING send_jobs.id,key_id,sealed_payload`);
  const job = claim.rows[0];
  if (!job) return false;

  const outcome = await transaction(async (db) => {
    const { rows } = await db.query<{ sender: string; active: boolean }>(
      'SELECT sender,(revoked_at IS NULL AND expires_at>now()) AS active FROM api_keys WHERE id=$1 FOR SHARE', [job.key_id]);
    const active = rows[0];
    if (!active?.active || active.sender !== serviceAddress()) {
      await db.query("UPDATE send_jobs SET status='cancelled',sealed_payload=NULL,updated_at=now() WHERE id=$1", [job.id]);
      return 'cancelled';
    }
    let delivery;
    try {
      const payload = unseal<Payload>(job.sealed_payload, job.id);
      delivery = await submitDraft(client, account.id, {
        to: payload.to, cc: payload.cc, bcc: payload.bcc, subject: payload.subject, body: payload.text,
        direction: 'auto', alignment: 'start', attachments: [],
      }, active.sender, payload.html);
    } catch (error) {
      const rejected = error instanceof ApiError || (error instanceof MailError && error.status < 500);
      await db.query('UPDATE send_jobs SET status=$2,failure_code=$3,sealed_payload=NULL,updated_at=now() WHERE id=$1',
        [job.id, rejected ? 'failed' : 'submission_unknown', rejected ? 'SUBMISSION_REJECTED' : 'SUBMISSION_UNCONFIRMED']);
      return rejected ? 'failed' : 'submission_unknown';
    }
    await db.query("UPDATE send_jobs SET status='submitted',upstream_message_id=$2,upstream_submission_id=$3,sealed_payload=NULL,updated_at=now() WHERE id=$1",
      [job.id, delivery.emailId, delivery.submissionId]);
    return 'submitted';
  });
  log(outcome === 'submission_unknown' || outcome === 'failed' ? 'warn' : 'info', 'submission.result', { jobId: job.id, outcome });
  return true;
}

async function runStorageTasks() {
  let failed = false;
  while (!stopping) {
    try {
      await processStorageTask();
      failed = false;
    } catch {
      if (!failed) log('warn', 'storage.worker_unavailable');
      failed = true;
    }
    if (!stopping) await sleep(4000);
  }
}

const storageTasks = runStorageTasks();
while (!stopping) {
  try {
    const busy = await processNext();
    if (Date.now() >= nextMcpCleanup) {
      await pool.query('DELETE FROM mcp_flows WHERE expires_at<=now()');
      await pool.query('DELETE FROM mcp_grants WHERE expires_at<=now()');
      await pool.query('UPDATE mcp_approvals SET sealed_arguments=NULL WHERE expires_at<=now() AND sealed_arguments IS NOT NULL');
      await pool.query(`DELETE FROM mcp_clients c WHERE created_at<now()-interval '90 days'
        AND NOT EXISTS (SELECT 1 FROM mcp_flows f WHERE f.client_id=c.id)
        AND NOT EXISTS (SELECT 1 FROM mcp_grants g WHERE g.client_id=c.id)`);
      nextMcpCleanup = Date.now() + 60000;
    }
    await writeFile('/tmp/worker-heartbeat', String(Date.now()));
    if (unavailable) { unavailable = false; log('info', 'worker.recovered'); }
    if (!busy) await sleep(2500);
  } catch {
    if (!unavailable) { unavailable = true; log('warn', 'worker.dependencies_unavailable'); }
    await sleep(5000);
  }
}
await storageTasks;
await pool.end();
