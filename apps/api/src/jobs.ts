import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireVerifiedSender } from './dns.js';
import { address, messageText, recipient, recipientsAllowed } from './mailbox.js';
import { mailHtml } from './mail-html.js';
import { domainName, enforceOutgoing } from './policy.js';
import { ApiError, equal, hmac, pool, randomToken, seal, secret, serviceAddress, sha, transaction } from './system.js';

export const submissionInput = z.object({
  from: address, to: z.array(recipient).min(1).max(50), cc: z.array(recipient).max(50).default([]),
  bcc: z.array(recipient).max(50).default([]),
  subject: z.string().max(998).regex(/^[^\r\n]*$/), text: messageText, html: z.string().max(120000).optional(),
  tags: z.record(z.string().max(32), z.string().max(128)).optional(),
}).strict();
export type Payload = z.infer<typeof submissionInput>;

type Key = { id: string; verifier: string; label: string; sender: string; minute_quota: number; day_quota: number; expires_at: Date; revoked_at: Date | null };
type RestrictedKey = Key & { network_allowed: boolean; recipient_domains: string[] };
const invalid = () => new ApiError(401, 'INVALID_API_KEY', 'A valid API key is required.');
const jobFields = 'id,status,created_at,updated_at,upstream_submission_id,failure_code';
const network = z.string().trim().max(48).refine((value) => {
  if (!/^[0-9a-f.:]+(?:\/\d{1,3})?$/i.test(value)) return false;
  const [address, prefix] = value.split('/');
  const version = isIP(address);
  return version !== 0 && (prefix === undefined || Number(prefix) <= (version === 4 ? 32 : 128));
});
export const keyPolicy = {
  allowedNetworks: z.array(network).max(16).default([]),
  recipientDomains: z.array(domainName).max(32).default([]),
};

export function issue(id: string) {
  const random = randomToken();
  return { plaintext: `pc_live_${id}.${random}`, verifier: hmac(secret('app/pepper'), random) };
}

async function authenticate(request: FastifyRequest) {
  const parsed = /^Bearer pc_live_([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization ?? '');
  if (!parsed || !z.uuid().safeParse(parsed[1]).success) throw invalid();
  const verifier = hmac(secret('app/pepper'), parsed[2]);
  const address = request.ip?.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
  if (!address || !isIP(address)) throw invalid();
  const key = (await pool.query<RestrictedKey>(`SELECT *, cardinality(allowed_networks)=0 OR $2::inet <<= ANY(allowed_networks) AS network_allowed
    FROM api_keys WHERE id=$1`, [parsed[1], address])).rows[0];
  if (!equal(key?.verifier ?? 'invalid', verifier) || !key || key.revoked_at || key.expires_at.getTime() <= Date.now()) throw invalid();
  if (!key.network_allowed) throw new ApiError(403, 'SOURCE_NOT_ALLOWED', 'This API key is restricted to approved networks.');
  // Record access without writing on every status poll.
  await pool.query(`UPDATE api_keys SET last_used_at=now() WHERE id=$1 AND verifier=$2 AND revoked_at IS NULL
    AND (last_used_at IS NULL OR last_used_at<now()-interval '5 minutes')`, [key.id, key.verifier]);
  return key;
}

export function registerPublicApi(app: FastifyInstance) {
  const prefix = '/api/v1';
  const idParams = z.object({ id: z.uuid() });
  const throttle = { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  app.post(prefix + '/messages', { ...throttle, bodyLimit: 256 * 1024 }, async (request, reply) => {
    const key = await authenticate(request);
    const payload = submissionInput.parse(request.body);
    if (payload.from.toLowerCase() !== key.sender || key.sender !== serviceAddress()) {
      throw new ApiError(403, 'SENDER_NOT_ALLOWED', 'This key is bound to a different sender.');
    }
    const recipients = [...payload.to, ...payload.cc, ...payload.bcc];
    if (key.recipient_domains.length && recipients.some(({ email }) => !key.recipient_domains.includes(email.split('@').at(-1)!.toLowerCase()))) {
      throw new ApiError(403, 'RECIPIENT_DOMAIN_NOT_ALLOWED', 'This API key is restricted to approved recipient domains.');
    }
    await recipientsAllowed(recipients);
    await requireVerifiedSender(payload.from);
    const deduplication = z.string().min(8).max(128).regex(/^[\w.:-]+$/).parse(request.headers['idempotency-key']);
    const canonical = JSON.stringify({ ...payload, tags: Object.fromEntries(Object.entries(payload.tags ?? {}).sort()) });
    const digest = sha(canonical);
    const job = await transaction(async (client) => {
      const active = (await client.query<Key>('SELECT * FROM api_keys WHERE id=$1 FOR UPDATE', [key.id])).rows[0];
      if (!active || !equal(active.verifier, key.verifier) || active.revoked_at || active.expires_at.getTime() <= Date.now()) throw invalid();
      const prior = (await client.query(`SELECT ${jobFields},digest FROM send_jobs WHERE key_id=$1 AND idempotency_key=$2`, [key.id, deduplication])).rows[0];
      if (prior) {
        if (!equal(digest, prior.digest)) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'This idempotency key already identifies different content.');
        const { digest: _digest, ...metadata } = prior;
        return metadata;
      }
      await enforceOutgoing(payload.from, recipients, client);
      const outstanding = await client.query("SELECT count(*)::int AS count FROM send_jobs WHERE key_id=$1 AND status IN ('accepted','processing')", [key.id]);
      if (outstanding.rows[0].count >= 100) throw new ApiError(429, 'BACKLOG_LIMIT', 'This key has too many pending submissions.');
      for (const [period, quota] of [['minute', active.minute_quota], ['day', active.day_quota]] as const) {
        const result = await client.query(
          `INSERT INTO api_key_usage_buckets (key_id,bucket,starts_at,usage) VALUES($1,$2,date_trunc($2,now()),1)
           ON CONFLICT(key_id,bucket,starts_at) DO UPDATE SET usage=api_key_usage_buckets.usage+1
           WHERE api_key_usage_buckets.usage<$3 RETURNING usage`, [key.id, period, quota]);
        if (!result.rowCount) throw new ApiError(429, 'RATE_LIMITED', 'This key has reached its sending quota.');
      }
      const id = randomUUID();
      const stored = payload.html === undefined ? payload : { ...payload, html: mailHtml(payload.html) };
      const inserted = await client.query(`INSERT INTO send_jobs (id,key_id,idempotency_key,digest,sealed_payload,recipient_count,status)
        VALUES($1,$2,$3,$4,$5,$6,'accepted') RETURNING ${jobFields}`,
      [id, key.id, deduplication, digest, seal(stored, id), recipients.length]);
      return inserted.rows[0];
    });
    return reply.code(202).send({ data: job, request_id: request.id });
  });
  app.get(prefix + '/messages/:id', throttle, async (request) => {
    const key = await authenticate(request);
    const { id } = idParams.parse(request.params);
    const job = (await pool.query(`SELECT ${jobFields} FROM send_jobs WHERE id=$1 AND key_id=$2`, [id, key.id])).rows[0];
    if (!job) throw new ApiError(404, 'JOB_NOT_FOUND', 'This submission is unavailable.');
    return { data: job, request_id: request.id };
  });
  app.post(prefix + '/messages/:id/cancel', throttle, async (request) => {
    const key = await authenticate(request);
    const { id } = idParams.parse(request.params);
    const cancelled = await pool.query("UPDATE send_jobs SET status='cancelled',sealed_payload=NULL,updated_at=now() WHERE id=$1 AND key_id=$2 AND status='accepted' RETURNING id", [id, key.id]);
    if (!cancelled.rowCount) throw new ApiError(409, 'JOB_NOT_CANCELLABLE', 'There is no pending submission with this identifier.');
    return { data: { id, status: 'cancelled' } };
  });
  app.get(prefix + '/me/key', throttle, async (request) => {
    const { id, label, sender, expires_at } = await authenticate(request);
    return { data: { id, label, sender, expires_at, scopes: ['mail.send', 'mail.status.read'] } };
  });
  app.get(prefix + '/limits', throttle, async (request) => {
    const key = await authenticate(request);
    const { rows } = await pool.query(
      'SELECT bucket,usage FROM api_key_usage_buckets WHERE key_id=$1 AND starts_at=date_trunc(bucket,now())', [key.id]);
    return { data: { minute: key.minute_quota, day: key.day_quota, usage: Object.fromEntries(rows.map((row) => [row.bucket, row.usage])) } };
  });
}
