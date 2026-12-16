import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { changed, MailError } from '../../../packages/jmap/client.mjs';
import { defaultFont, fontName } from '../../../packages/mail-format/fonts.mjs';
import { mailFont } from './mail-font.js';
import { session } from './auth.js';
import { ApiError, pool, seal, unseal } from './system.js';
import { installationScope } from './policy.js';
import { listTemplates } from './templates.js';
import { sieve, withSieveLock } from './rules.js';

const input = z.object({ signature: z.string().max(2000).refine((value) => !value.includes('\0')), font: mailFont.optional() }).strict();
type Preferences = z.infer<typeof input>;
const path = '/api/v1/mail/preferences';
const context = (account: string) => `mail-preferences:${account}`;
const vacation = 'urn:ietf:params:jmap:vacationresponse';
const vacationInputs = z.object({
  isEnabled: z.boolean(),
  subject: z.string().regex(/^[^\u0000-\u001f\u007f]*$/u).refine((value) => Buffer.byteLength(value) < 512).nullable(),
  textBody: z.string().refine((value) => !value.includes('\0') && Buffer.byteLength(value) < 2048).nullable(),
  fromDate: z.iso.datetime().nullable(), toDate: z.iso.datetime().nullable(),
}).strict().refine(({ fromDate, toDate, isEnabled, textBody }) =>
  (!fromDate || !toDate || Date.parse(toDate) > Date.parse(fromDate)) && (!isEnabled || Boolean(textBody?.trim())));
type Vacation = z.infer<typeof vacationInputs> & { id: string };

export function registerPreferences(app: FastifyInstance) {
  app.get('/api/v1/mail/templates', async (request) => {
    const { username } = await session(request);
    return { data: await listTemplates([installationScope, username.split('@').at(-1)?.toLowerCase() ?? '']) };
  });
  app.get(path, async (request) => {
    const { accountId } = await session(request);
    const { rows } = await pool.query<{ sealed_preferences: string }>('SELECT sealed_preferences FROM mail_preferences WHERE account_id=$1', [accountId]);
    if (!rows[0]) return { data: { signature: '', font: defaultFont } };
    const preferences = unseal<Preferences>(rows[0].sealed_preferences, context(accountId));
    return { data: { signature: preferences.signature, font: fontName(preferences.font) } };
  });
  app.put(path, async (request) => {
    const { accountId } = await session(request, true);
    const values = input.parse(request.body);
    const preferences = { ...values, font: fontName(values.font) };
    await pool.query(`INSERT INTO mail_preferences(account_id,sealed_preferences) VALUES($1,$2)
      ON CONFLICT (account_id) DO UPDATE SET sealed_preferences=excluded.sealed_preferences`, [accountId, seal(preferences, context(accountId))]);
    return { data: preferences };
  });
  app.get('/api/v1/mail/auto-reply', async (request) => {
    const { accountId, mail } = await session(request);
    const { list } = await mail.call<{ list: Vacation[] }>('VacationResponse/get', {
      accountId, properties: ['id', 'isEnabled', 'subject', 'textBody', 'fromDate', 'toDate'],
    }, [vacation]);
    if (!list[0]) throw new ApiError(503, 'REPLY_SETTINGS_UNAVAILABLE', 'Automatic reply settings are unavailable.');
    return { data: list[0] };
  });
  app.put('/api/v1/mail/auto-reply', async (request) => {
    const { accountId, mail } = await session(request, true);
    const next = vacationInputs.parse(request.body);
    return withSieveLock(accountId, async () => {
      const { state, list } = await mail.call<{ state: string; list: Vacation[] }>('VacationResponse/get', {
        accountId, properties: ['id', 'isEnabled'],
      }, [vacation]);
      const current = list[0];
      if (!current) throw new ApiError(503, 'REPLY_SETTINGS_UNAVAILABLE', 'Automatic reply settings are unavailable.');
      if (next.isEnabled && !current.isEnabled) {
        const scripts = await mail.call<{ list: { isActive: boolean }[] }>('SieveScript/get', { accountId, properties: ['isActive'] }, [sieve]);
        if (scripts.list.some(({ isActive }) => isActive)) throw new ApiError(409, 'ACTIVE_MAIL_RULES', 'Disable the active mail rule script before turning on automatic replies.');
      }
      try {
        const result = await mail.call('VacationResponse/set', {
          accountId, ifInState: state, update: { [current.id]: { ...next, htmlBody: null } },
        }, [vacation]);
        changed(result, 'updated', current.id);
      } catch (error) {
        if (error instanceof MailError && error.type === 'stateMismatch') throw new ApiError(409, 'REPLY_SETTINGS_CHANGED', 'Reload the automatic reply settings before saving.');
        throw error;
      }
      return { data: next };
    });
  });
}
