import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { changed, MailError } from '../../../packages/jmap/client.mjs';
import { session } from './auth.js';
import { boxes, type Jmap } from './mailbox.js';
import { ApiError, transaction } from './system.js';

export const sieve = 'urn:ietf:params:jmap:sieve';
const scriptName = 'postcairn-filters';
const prefix = '# PostCairn filters v1 ';
const settings = z.object({ enabled: z.boolean(), rules: z.array(z.object({
  field: z.enum(['from', 'subject']),
  contains: z.string().trim().min(1).max(200).regex(/^[^\u0000-\u001f\u007f]+$/u),
  folder: z.string().regex(/^[\w-]{1,255}$/),
}).strict()).max(20) }).strict().refine(({ enabled, rules }) => !enabled || rules.length > 0);
type Rules = z.infer<typeof settings>['rules'];
type Script = { id: string; name: string; blobId: string; isActive: boolean };

export function withSieveLock<T>(accountId: string, operation: () => Promise<T>) {
  return transaction(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(67226,hashtext($1))', [accountId]);
    return operation();
  });
}

function compile(rules: Rules) {
  const quote = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`;
  return [prefix + Buffer.from(JSON.stringify(rules)).toString('base64url'), 'require ["fileinto", "mailboxid"];',
    ...rules.map(({ field, contains, folder }) => {
      const check = field === 'from' ? 'address :all :contains "From"' : 'header :contains "Subject"';
      return `if allof (${check} ${quote(contains)}, mailboxidexists ${quote(folder)}) {\n  fileinto :mailboxid ${quote(folder)} "INBOX";\n  stop;\n}`;
    }), 'keep;', ''].join('\n');
}

async function readRules(mail: Jmap, accountId: string) {
  const { list, state } = await mail.call<{ list: Script[]; state: string }>('SieveScript/get', {
    accountId, properties: ['id', 'name', 'blobId', 'isActive'],
  }, [sieve]);
  const script = list.find(({ name }) => name === scriptName);
  let rules: Rules | undefined;
  if (script) {
    const blob = await mail.fetch(`/jmap/download/${encodeURIComponent(accountId)}/${encodeURIComponent(script.blobId)}/filters.sieve`);
    const content = (await blob.text()).replace(/\r\n/g, '\n');
    const firstLine = content.split('\n', 1)[0];
    if (firstLine.startsWith(prefix) && firstLine.length <= 24000) {
      try {
        const stored = settings.shape.rules.parse(JSON.parse(Buffer.from(firstLine.slice(prefix.length), 'base64url').toString('utf8')));
        if (content === compile(stored)) rules = stored;
      } catch { /* A script written by another client is kept intact. */ }
    }
  }
  const blocked = Boolean(script && !rules || list.some(({ isActive, id }) => isActive && id !== script?.id));
  return { script, state, data: { blocked, enabled: Boolean(script?.isActive && rules), rules: rules ?? [] } };
}

export function registerRules(app: FastifyInstance) {
  const path = '/api/v1/mail/rules';
  app.get(path, async (request, reply) => {
    const { accountId, mail } = await session(request);
    const current = await readRules(mail, accountId);
    return reply.header('etag', JSON.stringify(current.state)).send({ data: current.data });
  });
  app.put(path, async (request, reply) => {
    const { accountId, mail } = await session(request, true);
    const next = settings.parse(request.body);
    const updated = await withSieveLock(accountId, async () => {
      const { script, state, data } = await readRules(mail, accountId);
      if (request.headers['if-match'] !== JSON.stringify(state)) throw new ApiError(409, 'RULES_CHANGED', 'Reload the filters before saving changes.');
      if (data.blocked) throw new ApiError(409, 'OTHER_SCRIPT_ACTIVE', 'Turn off the automatic reply or the active filter from your other mail app first.');
      const targets = new Set((await boxes(mail, accountId)).filter((box) => !box.role || box.role === 'archive').map(({ id }) => id));
      if (next.rules.some(({ folder }) => !targets.has(folder))) throw new ApiError(422, 'INVALID_RULE_FOLDER', 'Choose an existing custom folder or Archive for each rule.');
      if (!script && !next.rules.length) return { state, data };
      const blob = await mail.fetch(`/jmap/upload/${encodeURIComponent(accountId)}/`, {
        method: 'POST', headers: { 'content-type': 'application/sieve' }, body: compile(next.rules),
      });
      const { blobId } = z.object({ blobId: z.string().min(1) }).parse(await blob.json());
      const validation = await mail.call<{ error?: unknown }>('SieveScript/validate', { accountId, blobId }, [sieve]);
      if (validation.error) throw new ApiError(422, 'RULE_COMPILATION', 'The mail server could not validate these filters.');
      try {
        const result = await mail.call('SieveScript/set', {
          accountId, ifInState: state,
          ...(script ? { update: { [script.id]: { blobId } } } : { create: { filters: { name: scriptName, blobId } } }),
          ...(next.enabled ? { onSuccessActivateScript: script?.id ?? '#filters' } : script?.isActive ? { onSuccessDeactivateScript: true } : {}),
        }, [sieve]);
        changed(result, script ? 'updated' : 'created', script?.id ?? 'filters');
      } catch (error) {
        if (error instanceof MailError && error.type === 'stateMismatch') throw new ApiError(409, 'RULES_CHANGED', 'Reload the filters before saving changes.');
        throw error;
      }
      return readRules(mail, accountId);
    });
    return reply.header('etag', JSON.stringify(updated.state)).send({ data: updated.data });
  });
}
