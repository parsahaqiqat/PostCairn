import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { changed, MailError, management } from '../../../packages/jmap/client.mjs';
import { session, type Session } from './auth.js';
import { lockAccount, passwordRequirement } from './passwords.js';
import { ApiError, audit, seal, unseal } from './system.js';

const path = '/api/v1/auth/authenticator';
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const code = z.string().regex(/^\d{6}$/);
const password = z.string().min(1).max(1024);
const enrollment = z.object({ key: z.string().regex(/^[A-Z2-7]{32}$/), expires: z.number() });
const limited = { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } };

function newSetupKey() {
  const bytes = randomBytes(20);
  let key = '';
  for (let offset = 0; offset < bytes.length; offset += 5) {
    const chunk = bytes.readUIntBE(offset, 5);
    for (let shift = 35; shift >= 0; shift -= 5) key += alphabet[Math.floor(chunk / 2 ** shift) % 32];
  }
  return key;
}

function validCode(key: string, value: string) {
  const bytes = Buffer.alloc(20);
  for (let offset = 0; offset < key.length; offset += 8) {
    let chunk = 0;
    for (const character of key.slice(offset, offset + 8)) chunk = chunk * 32 + alphabet.indexOf(character);
    bytes.writeUIntBE(chunk, offset / 8 * 5, 5);
  }
  const counter = Buffer.alloc(8);
  const now = Math.floor(Date.now() / 30000);
  return [-1, 0, 1].some((offset) => {
    counter.writeBigUInt64BE(BigInt(now + offset));
    const digest = createHmac('sha1', bytes).update(counter).digest();
    const number = (digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000;
    return timingSafeEqual(Buffer.from(String(number).padStart(6, '0')), Buffer.from(value));
  });
}

const setupContext = (user: Session) => 'authenticator-setup:' + user.id;
const setupUri = (username: string, key: string) =>
  'otpauth://totp/PostCairn:' + encodeURIComponent(username) + '?' + new URLSearchParams({ issuer: 'PostCairn', secret: key });

async function passwordStatus(user: Session) {
  try {
    const { list } = await user.mail.call<{ list: { id: string; otpAuth?: { otpUrl?: string } }[] }>(
      'x:AccountPassword/get', { accountId: user.accountId, properties: ['id', 'otpAuth'] }, [management],
    );
    return list[0];
  } catch (error) {
    if (error instanceof MailError && error.type === 'forbidden') {
      throw new ApiError(403, 'AUTHENTICATOR_UNAVAILABLE',
        'Authenticator settings are unavailable for this sign-in. Sign out and sign in with your mailbox password to try again.');
    }
    throw error;
  }
}

async function changeAuthenticator(user: Session, input: { password: string; code: string; key?: string }, requestId: string) {
  return lockAccount(user.accountId, async (db) => {
    if (await passwordRequirement(db, user.accountId)) {
      throw new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', 'Change the temporary password before opening your mailbox.');
    }
    const current = await passwordStatus(user);
    if (!current) throw new ApiError(409, 'AUTHENTICATOR_UNAVAILABLE', 'This account has no mailbox password to protect.');
    const enabling = input.key !== undefined;
    if (Boolean(current.otpAuth?.otpUrl) === enabling) {
      throw new ApiError(409, 'AUTHENTICATOR_CHANGED', 'Your authenticator setting has changed. Reload this page and try again.');
    }
    const result = await user.mail.call<{ notUpdated?: Record<string, { type?: string }> }>('x:AccountPassword/set', {
      accountId: user.accountId,
      update: { [current.id]: { currentSecret: input.password,
        'otpAuth/otpUrl': input.key ? setupUri(user.username, input.key) : null,
        ...(enabling ? {} : { 'otpAuth/otpCode': input.code }),
      } },
    }, [management]);
    if (result.notUpdated?.[current.id]?.type === 'forbidden') {
      throw new ApiError(403, 'AUTHENTICATOR_VERIFICATION_FAILED', enabling
        ? 'Check your current mailbox password and try again.'
        : 'Check your current mailbox password and authenticator code, then try again.');
    }
    changed(result, 'updated', current.id);
    await audit(db, user.accountId, enabling ? 'account.authenticator.enable' : 'account.authenticator.disable', user.accountId, requestId);
    return { data: { enabled: enabling, available: true } };
  });
}

export function registerAuthenticator(app: FastifyInstance) {
  app.get(path, async (request) => {
    const current = await passwordStatus(await session(request));
    return { data: { enabled: Boolean(current?.otpAuth?.otpUrl), available: Boolean(current) } };
  });

  app.post(path + '/setup', limited, async (request) => {
    const user = await session(request, true);
    const current = await passwordStatus(user);
    if (!current || current.otpAuth?.otpUrl) {
      throw new ApiError(409, 'AUTHENTICATOR_SETUP_UNAVAILABLE', 'Authenticator setup is unavailable for this account.');
    }
    const key = newSetupKey();
    return { data: { key, uri: setupUri(user.username, key),
      ticket: seal({ key, expires: Date.now() + 10 * 60000 }, setupContext(user)) } };
  });

  app.put(path, limited, async (request) => {
    const user = await session(request, true);
    const input = z.object({ password, code, ticket: z.string().max(512) }).parse(request.body);
    let setup: z.infer<typeof enrollment> | undefined;
    try {
      setup = enrollment.parse(unseal(input.ticket, setupContext(user)));
    } catch {
      // Invalid tickets follow the same recovery flow as expired tickets.
    }
    if (!setup || setup.expires <= Date.now()) {
      throw new ApiError(422, 'AUTHENTICATOR_SETUP_EXPIRED', 'Start setup again to get a new setup key.');
    }
    if (!validCode(setup.key, input.code)) {
      throw new ApiError(422, 'AUTHENTICATOR_CODE_INVALID', 'Enter a current six-digit code from your authenticator.');
    }
    return changeAuthenticator(user, { ...input, key: setup.key }, request.id);
  });

  app.post(path + '/disable', limited, async (request) => {
    const user = await session(request, true);
    const input = z.object({ password, code }).parse(request.body);
    return changeAuthenticator(user, input, request.id);
  });
}
