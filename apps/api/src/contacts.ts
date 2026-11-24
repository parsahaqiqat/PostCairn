import { randomUUID } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { session, type Session } from './auth.js';
import { address } from './mailbox.js';
import { ApiError, audit, hmac, pool, seal, secret, transaction, unseal } from './system.js';

const prefix = '/api/v1/contacts';
const sharedOwner = '';
const scope = z.enum(['personal', 'directory']);
const contactInput = z.object({ name: z.string().trim().min(1).max(120), email: address }).strict();
type ContactInput = z.infer<typeof contactInput>;
type ContactRow = { id: string; sealed_contact: string };
const context = (owner: string, id: string) => `contact:${owner}:${id}`;
const mayEditDirectory = (user: Session) =>
  user.roles.some((grant) => grant.domain === '' && ['owner', 'security_admin'].includes(grant.role));
const duplicate = () => new ApiError(409, 'CONTACT_EXISTS', 'This address is already in that contact list.');

function listOwner(mode: 'personal' | 'directory', user: Session) {
  if (mode === 'personal') return user.accountId;
  if (!mayEditDirectory(user)) throw new ApiError(403, 'DIRECTORY_READ_ONLY', 'Your account can use the shared directory.');
  return sharedOwner;
}

function columns(owner: string, id: string, contact: ContactInput) {
  return [
    hmac(secret('app/pepper'), JSON.stringify([owner, contact.email.toLowerCase()])),
    seal(contact, context(owner, id)),
  ];
}

async function write<T>(operation: () => Promise<T>) {
  try { return await operation(); } catch (problem) {
    if ((problem as { code?: string }).code === '23505') throw duplicate();
    throw problem;
  }
}

async function changeTarget(request: FastifyRequest) {
  const { list, id } = z.object({ list: scope, id: z.uuid() }).parse(request.params);
  const user = await session(request, true);
  return { list, id, user, owner: listOwner(list, user) };
}

export function registerContacts(app: FastifyInstance) {
  app.get(prefix, async (request) => {
    const user = await session(request);
    const { list, offset } = z.object({
      list: scope, offset: z.coerce.number().int().min(0).max(1000000).default(0),
    }).parse(request.query);
    const owner = list === 'directory' ? sharedOwner : user.accountId;
    const { rows } = await pool.query<ContactRow>(
      'SELECT id,sealed_contact FROM contacts WHERE owner_id=$1 ORDER BY id LIMIT 101 OFFSET $2', [owner, offset],
    );
    const entries = rows.slice(0, 100).map(({ id, sealed_contact }) => ({
      id, ...unseal<ContactInput>(sealed_contact, context(owner, id)),
    }));
    return { data: { entries, more: rows.length > 100, writable: list === 'personal' || mayEditDirectory(user) } };
  });

  app.post(prefix + '/:list', async (request, reply) => {
    const user = await session(request, true);
    const { list } = z.object({ list: scope }).parse(request.params);
    const owner = listOwner(list, user);
    const contact = contactInput.parse(request.body);
    const id = randomUUID();
    await write(() => transaction(async (db) => {
      await db.query('INSERT INTO contacts (id,owner_id,email_verifier,sealed_contact) VALUES($1,$2,$3,$4)',
        [id, owner, ...columns(owner, id, contact)]);
      if (list === 'directory') await audit(db, user.accountId, 'directory.create', id, request.id);
    }));
    return reply.code(201).send({ data: { id, ...contact } });
  });

  app.post(prefix + '/:list/import', { bodyLimit: 110000, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const user = await session(request, true);
    const { list } = z.object({ list: scope }).parse(request.params);
    const owner = listOwner(list, user);
    const { csv } = z.object({ csv: z.string().min(1).max(50000) }).strict().parse(request.body);
    let rows: string[][];
    try { rows = parse(csv, { bom: true, skip_empty_lines: true, trim: true, max_record_size: 512 }); }
    catch { throw new ApiError(422, 'INVALID_CONTACT_FILE', 'Use a CSV file with Name and Email columns.'); }
    const header = rows.shift()?.map((value) => value.toLowerCase());
    const name = header?.indexOf('name') ?? -1;
    const email = header?.indexOf('email') ?? -1;
    if (name < 0 || email < 0 || header?.length !== 2 || !rows.length || rows.length > 200) {
      throw new ApiError(422, 'INVALID_CONTACT_FILE', 'Include Name and Email columns and up to 200 contact rows.');
    }
    const values = rows.map((row, index) => {
      const parsed = contactInput.safeParse({ name: row[name], email: row[email] });
      if (!parsed.success) throw new ApiError(422, 'INVALID_CONTACT_ROW', `Check the name and email on contact row ${index + 1}.`);
      const id = randomUUID();
      return [id, ...columns(owner, id, parsed.data)];
    });
    const added = await transaction(async (db) => {
      const result = await db.query(`INSERT INTO contacts(id,owner_id,email_verifier,sealed_contact)
        SELECT contact.id,$1,contact.verifier,contact.sealed FROM jsonb_to_recordset($2) AS contact(id uuid,verifier text,sealed text)
        ON CONFLICT(owner_id,email_verifier) DO NOTHING`, [owner, JSON.stringify(values.map(([id, verifier, sealed]) => ({ id, verifier, sealed })))]);
      if (list === 'directory' && result.rowCount) await audit(db, user.accountId, 'directory.import', 'directory', request.id, 'success', { added: result.rowCount });
      return result.rowCount ?? 0;
    });
    return { data: { added, skipped: rows.length - added } };
  });

  app.patch(prefix + '/:list/:id', async (request) => {
    const { list, id, user, owner } = await changeTarget(request);
    const contact = contactInput.parse(request.body);
    await write(() => transaction(async (db) => {
      const result = await db.query('UPDATE contacts SET email_verifier=$3,sealed_contact=$4 WHERE id=$1 AND owner_id=$2',
        [id, owner, ...columns(owner, id, contact)]);
      if (!result.rowCount) throw new ApiError(404, 'CONTACT_NOT_FOUND', 'This contact is unavailable.');
      if (list === 'directory') await audit(db, user.accountId, 'directory.update', id, request.id);
    }));
    return { data: { id, ...contact } };
  });

  app.delete(prefix + '/:list/:id', async (request, reply) => {
    const { list, id, user, owner } = await changeTarget(request);
    await transaction(async (db) => {
      const result = await db.query('DELETE FROM contacts WHERE id=$1 AND owner_id=$2', [id, owner]);
      if (!result.rowCount) throw new ApiError(404, 'CONTACT_NOT_FOUND', 'This contact is unavailable.');
      if (list === 'directory') await audit(db, user.accountId, 'directory.remove', id, request.id);
    });
    return reply.code(204).send();
  });
}
