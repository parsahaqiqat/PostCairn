import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { changed, mail, MailError, submission, type mailClient } from '../../../packages/jmap/client.mjs';
import { defaultFont, fontNames, fontStack } from '../../../packages/mail-format/fonts.mjs';
import { attachmentCount, attachmentLimit, attachmentTypes, imageLimit, imageTypes } from '../../../packages/mail-format/attachments.mjs';
import { session } from './auth.js';
import { requireVerifiedSender } from './dns.js';
import { enforceOutgoing } from './policy.js';
import { ApiError, deployment, managementCall, pool, seal, sha, unseal } from './system.js';

const route = '/api/v1/mail';
const id = z.string().regex(/^[\w-]{1,255}$/);
export const address = z.email().max(254).transform((value) => value.trim());
export const recipient = z.object({ email: address, name: z.string().max(128).optional() });
export const messageText = z.string().max(200000);
const subject = z.string().max(998).regex(/^[^\r\n]*$/);
const folderInput = z.object({ name: z.string().trim().min(1).max(100).regex(/^[^\u0000-\u001f\u007f]+$/u) }).strict();
const direction = z.enum(['auto', 'ltr', 'rtl']);
const alignment = z.enum(['start', 'left', 'right']);
const images = new Set(imageTypes);
const types = new Set(attachmentTypes);
const upload = z.object({ blobId: id, name: z.string().min(1).max(255), type: z.string().max(128), size: z.number().int().min(1).max(attachmentLimit), inline: z.boolean().optional() });
const messageIds = z.array(z.string().regex(/^[^\s<>\u0000-\u001f\u007f]{1,255}$/)).max(25);

const draftSchema = z.object({
  id: id.optional(), to: z.array(recipient).max(50), cc: z.array(recipient).max(50), bcc: z.array(recipient).max(50),
  subject, body: messageText, direction, alignment, font: z.enum(fontNames).optional(), attachments: z.array(upload).max(attachmentCount).default([]),
  inReplyTo: messageIds.optional(), references: messageIds.optional(),
}).refine(({ attachments }) => attachments.every((part) => types.has(part.type)
  && (!part.inline || images.has(part.type) && part.size <= imageLimit))
  && attachments.filter((part) => part.inline).reduce((total, part) => total + part.size, 0) <= 12 * 1024 * 1024,
'Invalid attachment size or format');
export type DraftInput = z.infer<typeof draftSchema>;

export type Jmap = ReturnType<typeof mailClient>;
type Box = { id: string; name: string; role: string | null; unreadEmails: number; totalEmails: number };
type Address = z.infer<typeof recipient>;
type Part = { partId: string; blobId: string | null; name: string | null; type: string; size: number;
  cid?: string | null; disposition?: string | null; subParts?: Part[] };
const partProperties = ['partId', 'blobId', 'name', 'type', 'size', 'cid', 'disposition', 'subParts'];
const inlineImage = (part: Part) => Boolean(part.cid && part.blobId && images.has(part.type) && part.disposition !== 'attachment');
type Email = {
  id: string; threadId: string; from: Address[] | null; to: Address[] | null; cc: Address[] | null; bcc: Address[] | null;
  subject: string; preview: string; receivedAt: string; mailboxIds: Record<string, boolean>; keywords: Record<string, boolean>;
  messageId?: string[] | null; inReplyTo?: string[] | null; references?: string[] | null; replyTo?: Address[] | null;
  hasAttachment: boolean; bodyStructure?: Part; attachments?: Part[]; textBody?: Part[]; htmlBody?: Part[];
  bodyValues?: Record<string, { value: string; isTruncated: boolean }>;
  'header:X-PostCairn-Direction:asText'?: DraftInput['direction'];
  'header:X-PostCairn-Alignment:asText'?: DraftInput['alignment'];
  'header:X-PostCairn-Font:asText'?: DraftInput['font'];
};

const listing = ['id', 'threadId', 'from', 'to', 'subject', 'preview', 'receivedAt', 'mailboxIds', 'keywords', 'hasAttachment'];
const detail = [...listing, 'cc', 'bcc', 'messageId', 'inReplyTo', 'references', 'replyTo', 'textBody', 'htmlBody', 'attachments', 'bodyStructure', 'bodyValues', 'header:X-PostCairn-Direction:asText', 'header:X-PostCairn-Alignment:asText', 'header:X-PostCairn-Font:asText'];
type MoveUndo = { expires: number; target: string; mailboxIds: Record<string, boolean>;
  training?: { junk: boolean; notJunk: boolean; expected: boolean } };
const moveContext = (accountId: string, messageId: string) => 'mail-undo:' + accountId + ':' + messageId;

async function changeMessage(client: Jmap, accountId: string, messageId: string, update: Record<string, unknown>, state?: string) {
  try {
    changed(await client.call('Email/set', { accountId, ifInState: state, update: { [messageId]: update } }), 'updated', messageId);
  } catch (error) {
    if (error instanceof MailError && error.type === 'stateMismatch') {
      throw new ApiError(409, 'MESSAGE_CHANGED', 'The mailbox changed. Try the action again.');
    }
    throw error;
  }
}

export async function boxes(client: Jmap, accountId: string) {
  return (await client.call<{ list: Box[] }>('Mailbox/get', { accountId, properties: ['id', 'name', 'role', 'unreadEmails', 'totalEmails'] })).list;
}

function findEmbeddedImages(part: Part | undefined): Part[] {
  if (!part) return [];
  if (inlineImage(part)) return [part];
  return (part.subParts ?? []).flatMap(findEmbeddedImages);
}

async function emailData(client: Jmap, accountId: string, messageId: string, contents: boolean) {
  const { list } = await client.call<{ list: Email[] }>('Email/get', {
    accountId, ids: [messageId], properties: contents ? detail : ['id', 'attachments', 'bodyStructure'],
    bodyProperties: partProperties, fetchTextBodyValues: contents, fetchHTMLBodyValues: contents, maxBodyValueBytes: 200000,
  });
  if (!list[0]) throw new ApiError(404, 'MESSAGE_NOT_FOUND', 'This message is unavailable.');
  return list[0];
}

export async function email(client: Jmap, accountId: string, messageId: string) {
  const { bodyValues, textBody, htmlBody, bodyStructure, attachments, ...fields } = await emailData(client, accountId, messageId, true);
  const plain = textBody?.map((part) => bodyValues?.[part.partId]?.value ?? '').join('\n') ?? '';
  const markup = htmlBody?.map((part) => bodyValues?.[part.partId]?.value ?? '').join('\n') ?? '';
  const embedded = findEmbeddedImages(bodyStructure).map(({ subParts: _subParts, ...part }) => part);
  return { ...fields, plain, markup,
    attachments: (attachments ?? []).filter((part) => !inlineImage(part)), embedded };
}

export async function messageAttachments(client: Jmap, accountId: string, messageId: string) {
  const message = await emailData(client, accountId, messageId, false);
  return [...(message.attachments ?? []), ...findEmbeddedImages(message.bodyStructure)];
}

const escape = (value: string) => value.replace(/[&<>"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]!);
function formatted(draft: DraftInput, embedded: { cid: string; name: string }[]) {
  const font = escape(fontStack(draft.font));
  return draft.body.replace(/\r\n?/g, '\n').split('\n').map((line) =>
    `<div dir="${draft.direction}" ${draft.alignment === 'start' ? '' : `align="${draft.alignment}" `}style="font-family:${font};text-align:${draft.alignment};white-space:pre-wrap">${escape(line) || '<br>'}</div>`,
  ).join('') + embedded.map(({ cid, name }) => `<div><img src="cid:${cid}" alt="${escape(name)}"></div>`).join('');
}

export async function recipientsAllowed(recipients: Address[]) {
  if (!recipients.length || recipients.length > 50) throw new ApiError(422, 'RECIPIENT_LIMIT', 'Enter between 1 and 50 recipients.');
  if (deployment().mode === 'local') {
    const { domain, domainId } = deployment();
    const targets = new Set(recipients.map(({ email }) => email.split('@').at(-1)?.toLowerCase()).filter((target) => target !== domain));
    if (!targets.size) return;
    const { ids } = await managementCall<{ ids: string[] }>('Domain/query', { limit: 200 });
    const { list } = await managementCall<{ list: { name: string; enable?: boolean }[] }>('Domain/get',
      { ids: ids.filter((id) => id !== domainId), properties: ['name', 'enable'] });
    const local = new Set(list.filter(({ enable }) => enable !== false).map(({ name }) => name));
    if ([...targets].some((target) => !target || !local.has(target))) {
      throw new ApiError(422, 'LOCAL_DELIVERY_ONLY', 'Local evaluation only delivers to domains configured in PostCairn.');
    }
  }
}

async function primaryIdentity(client: Jmap, accountId: string, sender?: string) {
  const { list } = await client.call<{ list: { id: string; email: string; name: string }[] }>('Identity/get', { accountId }, [submission]);
  const identity = sender ? list.find((item) => item.email.toLowerCase() === sender.toLowerCase()) : list[0];
  if (!identity) throw new ApiError(403, 'SENDER_NOT_ALLOWED', 'This sender identity is unavailable.');
  return identity;
}

async function draftBox(client: Jmap, accountId: string) {
  const folders = await boxes(client, accountId);
  const drafts = folders.find((box) => box.role === 'drafts');
  if (!drafts) throw new ApiError(503, 'DRAFTS_UNAVAILABLE', 'The mail engine has no drafts mailbox.');
  return { drafts, sent: folders.find((box) => box.role === 'sent') };
}

async function createDraft(client: Jmap, accountId: string, draft: DraftInput, sender?: string, markup?: string) {
  const identity = await primaryIdentity(client, accountId, sender);
  const { drafts, sent } = await draftBox(client, accountId);
  const html = { partId: 'h', type: 'text/html' };
  const embedded = draft.attachments.filter(({ inline }) => inline)
    .map(({ blobId, name, type }) => ({ blobId, name, type, disposition: 'inline', cid: randomUUID() + '@postcairn.invalid' }));
  const alternative = {
    type: 'multipart/alternative',
    subParts: [{ partId: 'p', type: 'text/plain' },
      embedded.length ? { type: 'multipart/related', subParts: [html, ...embedded] } : html],
  };
  const files = draft.attachments.filter(({ inline }) => !inline)
    .map(({ blobId, name, type }) => ({ blobId, name, type, disposition: 'attachment' }));
  const properties = {
    from: [{ email: identity.email, name: identity.name }], to: draft.to, cc: draft.cc, bcc: draft.bcc,
    subject: draft.subject, keywords: { '$draft': true, '$seen': true }, mailboxIds: { [drafts.id]: true },
    'header:X-PostCairn-Direction:asText': draft.direction, 'header:X-PostCairn-Alignment:asText': draft.alignment,
    'header:X-PostCairn-Font:asText': draft.font ?? defaultFont,
    ...(draft.inReplyTo?.length ? { 'header:In-Reply-To:asMessageIds': draft.inReplyTo } : {}),
    ...(draft.references?.length ? { 'header:References:asMessageIds': draft.references } : {}),
    bodyStructure: files.length ? { type: 'multipart/mixed', subParts: [alternative, ...files] } : alternative,
    bodyValues: { p: { value: draft.body }, h: { value: markup || formatted(draft, embedded) } },
  };
  const response = await client.call('Email/set', { accountId, create: { draft: properties } });
  const created = changed<{ id: string }>(response, 'created', 'draft');
  return { id: created.id, identityId: identity.id, sentMailboxId: sent?.id };
}

export async function submitDraft(client: Jmap, accountId: string, draft: DraftInput, sender?: string, markup?: string) {
  const recipients = [...draft.to, ...draft.cc, ...draft.bcc];
  await recipientsAllowed(recipients);
  const identity = await primaryIdentity(client, accountId, sender);
  await requireVerifiedSender(identity.email);
  await enforceOutgoing(identity.email, recipients);
  const created = await createDraft(client, accountId, draft, identity.email, markup);
  const response = await client.call('EmailSubmission/set', {
    accountId,
    create: { send: { emailId: created.id, identityId: created.identityId } },
    ...(created.sentMailboxId ? { onSuccessUpdateEmail: { '#send': { mailboxIds: { [created.sentMailboxId]: true }, 'keywords/$draft': null } } } : {}),
  }, [mail, submission]);
  const result = changed<{ id: string }>(response, 'created', 'send');
  return { emailId: created.id, submissionId: result.id };
}

function isExplicitRejection(error: unknown) {
  return error instanceof ApiError || (error instanceof MailError && error.status < 500);
}

function matchesFile(type: string, bytes: Buffer) {
  if (type === 'application/pdf') return bytes.subarray(0, 5).toString() === '%PDF-';
  if (type === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  if (type === 'image/jpeg') return bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  if (type === 'image/gif') return /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString());
  if (type === 'image/webp') return bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
  return !bytes.includes(0);
}
export function registerMailbox(app: FastifyInstance) {
  app.addContentTypeParser('application/octet-stream', (_request, payload, done) => done(null, payload));
  app.post(route + '/upload', { bodyLimit: attachmentLimit }, async (request, reply) => {
    const user = await session(request, true);
    const { type, name, inline } = z.object({ type: z.string().max(128), name: z.string().min(1).max(255), inline: z.literal('1').optional() }).parse(request.query);
    if (!types.has(type) || (inline && !images.has(type))) {
      throw new ApiError(415, 'ATTACHMENT_TYPE', inline ? 'Insert a PNG, JPEG, GIF or WebP image.' : 'Attach an image, PDF or text file.');
    }
    const length = Number(request.headers['content-length']);
    if (!Number.isSafeInteger(length) || length < 1 || length > (inline ? imageLimit : attachmentLimit)) {
      throw new ApiError(413, 'ATTACHMENT_SIZE', inline ? 'Insert an image up to 4 MB.' : 'Attach a file up to 15 MB.');
    }
    if (!(request.body instanceof Readable)) throw new ApiError(415, 'ATTACHMENT_CONTENT', 'An attachment body is required.');
    const source = request.body[Symbol.asyncIterator]();
    const peek: Buffer[] = [];
    let count = 0;
    while (count < Math.min(length, 16)) {
      const item = await source.next();
      if (item.done) break;
      const chunk = Buffer.from(item.value);
      peek.push(chunk);
      count += chunk.length;
    }
    if (!matchesFile(type, Buffer.concat(peek, Math.min(count, 16)))) throw new ApiError(415, 'ATTACHMENT_FORMAT', 'The file contents do not match the selected format.');
    async function* chunks() {
      try {
        yield* peek;
        for (;;) {
          const item = await source.next();
          if (item.done) break;
          const chunk = Buffer.from(item.value);
          count += chunk.length;
          if (count > length) throw new Error('Attachment exceeds the declared size.');
          yield chunk;
        }
        if (count !== length) throw new Error('Attachment is incomplete.');
      } finally {
        await source.return?.();
      }
    }
    const stream = Readable.toWeb(Readable.from(chunks())) as unknown as ReadableStream<Uint8Array>;
    const options: RequestInit & { duplex: 'half' } = {
      method: 'POST', body: stream, duplex: 'half', headers: { 'content-type': type, 'content-length': String(length) },
    };
    const response = await user.mail.fetch(`/jmap/upload/${encodeURIComponent(user.accountId)}/`, options);
    const uploaded = z.object({ blobId: id, size: z.number().int().positive(), type: z.string() }).parse(await response.json());
    return reply.code(201).send({ data: { ...uploaded, inline: Boolean(inline), name: name.replace(/[\u0000-\u001f\u007f/\\]/g, '_') } });
  });
  app.get(route + '/folders', async (request) => {
    const user = await session(request);
    return { data: await boxes(user.mail, user.accountId) };
  });
  app.post(route + '/folders', async (request, reply) => {
    const user = await session(request, true);
    const { name } = folderInput.parse(request.body);
    const result = await user.mail.call('Mailbox/set', { accountId: user.accountId, create: { folder: { name } } });
    return reply.code(201).send({ data: changed(result, 'created', 'folder') });
  });
  app.route({ method: ['PATCH', 'DELETE'], url: route + '/folders/:id', handler: async (request, reply) => {
    const user = await session(request, true);
    const { id: folderId } = z.object({ id }).parse(request.params);
    const { list, state } = await user.mail.call<{ list: Box[]; state: string }>('Mailbox/get', {
      accountId: user.accountId, ids: [folderId], properties: ['id', 'role'],
    });
    if (!list.length) throw new ApiError(404, 'FOLDER_NOT_FOUND', 'This folder is unavailable.');
    if (list[0].role) throw new ApiError(409, 'SYSTEM_FOLDER', 'Built-in folders cannot be renamed or removed.');
    const account = { accountId: user.accountId, ifInState: state };
    try {
      if (request.method === 'PATCH') {
        const update = folderInput.parse(request.body);
        changed(await user.mail.call('Mailbox/set', { ...account, update: { [folderId]: update } }), 'updated', folderId);
      } else {
        changed(await user.mail.call('Mailbox/set', { ...account, destroy: [folderId], onDestroyRemoveEmails: false }), 'destroyed', folderId);
      }
    } catch (error) {
      if (error instanceof MailError) {
        if (error.type === 'mailboxHasEmail') throw new ApiError(409, 'FOLDER_NOT_EMPTY', 'Move the messages out of this folder before deleting it.');
        if (error.type === 'mailboxHasChild') throw new ApiError(409, 'FOLDER_HAS_CHILDREN', 'Remove the subfolders before deleting this folder.');
        if (error.type === 'stateMismatch') throw new ApiError(409, 'FOLDER_CHANGED', 'The folders changed. Try again with the updated list.');
      }
      throw error;
    }
    return reply.code(204).send();
  } });
  app.get(route + '/messages', async (request) => {
    const user = await session(request);
    const query = z.object({
      folder: id.optional(), search: z.string().trim().max(300).optional(),
      unread: z.literal('1').optional(), starred: z.literal('1').optional(), oldest: z.literal('1').optional(),
      position: z.coerce.number().int().min(0).max(1000000).default(0),
    }).parse(request.query);
    const { ids, total, position } = await user.mail.call<{ ids: string[]; total: number; position: number }>('Email/query', {
      accountId: user.accountId,
      filter: { ...(query.folder ? { inMailbox: query.folder } : {}), ...(query.search ? { text: query.search } : {}),
        ...(query.starred ? { hasKeyword: '$flagged' } : {}), ...(query.unread ? { notKeyword: '$seen' } : {}) },
      sort: [{ property: 'receivedAt', isAscending: Boolean(query.oldest) }],
      position: query.position, limit: 50, calculateTotal: true,
    });
    const { list } = ids.length
      ? await user.mail.call<{ list: Email[] }>('Email/get', { accountId: user.accountId, ids, properties: listing })
      : { list: [] };
    const byId = new Map(list.map((item) => [item.id, item]));
    return { data: { messages: ids.flatMap((item) => byId.get(item) ?? []), total, position } };
  });
  app.get(route + '/messages/:id', async (request) => {
    const user = await session(request);
    const { id: messageId } = z.object({ id }).parse(request.params);
    return { data: await email(user.mail, user.accountId, messageId) };
  });
  app.get(route + '/messages/:id/conversation', async (request) => {
    const user = await session(request);
    const { id: messageId } = z.object({ id }).parse(request.params);
    const { list: source } = await user.mail.call<{ list: { threadId: string }[] }>('Email/get', {
      accountId: user.accountId, ids: [messageId], properties: ['threadId'],
    });
    if (!source[0]) throw new ApiError(404, 'MESSAGE_NOT_FOUND', 'This message is unavailable.');
    const { list: threads } = await user.mail.call<{ list: { emailIds: string[] }[] }>('Thread/get', {
      accountId: user.accountId, ids: [source[0].threadId],
    });
    const ids = threads[0]?.emailIds ?? [];
    const selected = ids.slice(-50);
    const { list } = selected.length > 1 ? await user.mail.call<{ list: Email[] }>('Email/get', {
      accountId: user.accountId, ids: selected, properties: listing,
    }) : { list: [] };
    const byId = new Map(list.filter(({ keywords }) => !keywords.$draft).map((item) => [item.id, item]));
    return { data: { messages: selected.flatMap((id) => byId.get(id) ?? []), truncated: ids.length > selected.length } };
  });
  app.patch(route + '/messages/:id', async (request, reply) => {
    const user = await session(request, true);
    const { id: messageId } = z.object({ id }).parse(request.params);
    const input = z.object({ seen: z.boolean().optional(), flagged: z.boolean().optional(), moveTo: id.optional(),
      moveRole: z.enum(['archive', 'junk', 'not-junk']).optional(), captureUndo: z.boolean().optional(),
    }).strict().refine(({ moveRole, moveTo }) => !(moveRole && moveTo)).parse(request.body);
    const update: Record<string, unknown> = {};
    let state: string | undefined;
    let undo: MoveUndo | undefined;
    if (input.seen !== undefined) update['keywords/$seen'] = input.seen || null;
    if (input.flagged !== undefined) update['keywords/$flagged'] = input.flagged || null;
    if (input.moveTo || input.moveRole) {
      const all = await boxes(user.mail, user.accountId);
      const targetRole = input.moveRole === 'not-junk' ? 'inbox' : input.moveRole;
      let target = input.moveTo ? all.find(({ id }) => id === input.moveTo) : all.find(({ role }) => role === targetRole);
      if (!target && input.moveRole === 'archive') {
        const result = await user.mail.call('Mailbox/set', { accountId: user.accountId, create: { archive: { name: 'Archive', role: 'archive' } } });
        const created = changed<{ id: string }>(result, 'created', 'archive');
        target = { id: created.id, name: 'Archive', role: 'archive', totalEmails: 0, unreadEmails: 0 };
      }
      if (!target) throw new ApiError(404, 'FOLDER_NOT_FOUND', 'This folder is unavailable.');
      update.mailboxIds = { [target.id]: true };
      const training = input.moveRole === 'junk' || input.moveRole === 'not-junk';
      if (input.captureUndo) {
        const current = await user.mail.call<{ list: Pick<Email, 'mailboxIds' | 'keywords'>[]; state: string }>('Email/get', {
          accountId: user.accountId, ids: [messageId], properties: ['mailboxIds', 'keywords'],
        });
        if (!current.list[0]) throw new ApiError(404, 'MESSAGE_NOT_FOUND', 'This message is unavailable.');
        state = current.state;
        undo = { expires: Date.now() + 60_000, target: target.id, mailboxIds: current.list[0].mailboxIds,
          ...(training ? { training: { junk: Boolean(current.list[0].keywords.$junk),
            notJunk: Boolean(current.list[0].keywords.$notjunk), expected: input.moveRole === 'junk' } } : {}) };
      }
      if (training) {
        update['keywords/$junk'] = input.moveRole === 'junk' || null;
        update['keywords/$notjunk'] = input.moveRole === 'not-junk' || null;
      }
    }
    await changeMessage(user.mail, user.accountId, messageId, update, state);
    if (undo) return { data: { undo: seal(undo, moveContext(user.accountId, messageId)) } };
    return reply.code(204).send();
  });
  app.post(route + '/messages/:id/undo-move', async (request, reply) => {
    const user = await session(request, true);
    const { id: messageId } = z.object({ id }).parse(request.params);
    const { undo: token } = z.object({ undo: z.string().max(32_768) }).strict().parse(request.body);
    let undo: MoveUndo;
    try { undo = unseal<MoveUndo>(token, moveContext(user.accountId, messageId)); }
    catch { throw new ApiError(400, 'INVALID_UNDO', 'This undo action is unavailable.'); }
    if (undo.expires <= Date.now()) throw new ApiError(409, 'UNDO_EXPIRED', 'This undo action expired. Move the message from its current folder.');
    const { list: [current], state } = await user.mail.call<{ list: Pick<Email, 'mailboxIds' | 'keywords'>[]; state: string }>('Email/get', {
      accountId: user.accountId, ids: [messageId], properties: ['mailboxIds', 'keywords'],
    });
    if (!current || !current.mailboxIds[undo.target] || Object.keys(current.mailboxIds).length !== 1
      || (undo.training && (Boolean(current.keywords.$junk) !== undo.training.expected
        || Boolean(current.keywords.$notjunk) === undo.training.expected))) {
      throw new ApiError(409, 'MESSAGE_CHANGED', 'This message changed after it moved.');
    }
    await changeMessage(user.mail, user.accountId, messageId, { mailboxIds: undo.mailboxIds,
      ...(undo.training ? { 'keywords/$junk': undo.training.junk || null, 'keywords/$notjunk': undo.training.notJunk || null } : {}) }, state);
    return reply.code(204).send();
  });
  app.delete(route + '/messages/:id', async (request, reply) => {
    const user = await session(request, true);
    const { id: messageId } = z.object({ id }).parse(request.params);
    const trash = (await boxes(user.mail, user.accountId)).find(({ role }) => role === 'trash');
    const { list, state } = await user.mail.call<{ list: Pick<Email, 'mailboxIds'>[]; state: string }>('Email/get', {
      accountId: user.accountId, ids: [messageId], properties: ['mailboxIds'],
    });
    if (!list[0]) throw new ApiError(404, 'MESSAGE_NOT_FOUND', 'This message is unavailable.');
    if (!trash || !list[0].mailboxIds[trash.id] || Object.keys(list[0].mailboxIds).length !== 1) {
      throw new ApiError(409, 'TRASH_REQUIRED', 'Move the message to Trash before deleting it permanently.');
    }
    try {
      changed(await user.mail.call('Email/set', { accountId: user.accountId, ifInState: state, destroy: [messageId] }), 'destroyed', messageId);
    } catch (error) {
      if (error instanceof MailError && error.type === 'stateMismatch') throw new ApiError(409, 'MESSAGE_CHANGED', 'The mailbox changed. Check the message and try again.');
      throw error;
    }
    return reply.code(204).send();
  });
  const partPath = z.object({ id, blob: id });
  app.get(route + '/messages/:id/images/:blob', async (request, reply) => {
    const user = await session(request);
    const { id: messageId, blob } = partPath.parse(request.params);
    const message = await emailData(user.mail, user.accountId, messageId, false);
    const part = findEmbeddedImages(message.bodyStructure).find((item) => item.blobId === blob && item.size <= imageLimit);
    if (!part) throw new ApiError(404, 'IMAGE_NOT_FOUND', 'This image is unavailable.');
    const response = await user.mail.fetch(`/jmap/download/${encodeURIComponent(user.accountId)}/${blob}/image`);
    if (!response.body) throw new MailError('image_unavailable');
    return reply.type(part.type).header('content-security-policy', "default-src 'none'; sandbox")
      .header('cross-origin-resource-policy', 'same-origin').send(Readable.from(response.body));
  });
  app.get(route + '/messages/:id/attachments/:blob', async (request, reply) => {
    const user = await session(request);
    const { id: messageId, blob } = partPath.parse(request.params);
    const attachment = (await messageAttachments(user.mail, user.accountId, messageId)).find((item) => item.blobId === blob);
    if (!attachment) throw new ApiError(404, 'ATTACHMENT_NOT_FOUND', 'This attachment is unavailable.');
    const response = await user.mail.fetch(`/jmap/download/${encodeURIComponent(user.accountId)}/${blob}/attachment?accept=application/octet-stream`);
    if (!response.body) throw new MailError('attachment_unavailable');
    const filename = encodeURIComponent((attachment.name || 'attachment').replace(/[\u0000-\u001f\u007f/\\]/g, '_')).replace(/'/g, '%27');
    return reply.type('application/octet-stream').header('content-disposition', `attachment; filename*=UTF-8''${filename}`)
      .send(Readable.from(response.body));
  });
  app.post(route + '/drafts', async (request, reply) => {
    const user = await session(request, true);
    const draft = draftSchema.parse(request.body);
    if (draft.id) {
      const existing = await email(user.mail, user.accountId, draft.id);
      if (!existing.keywords.$draft) throw new ApiError(409, 'DRAFT_REQUIRED', 'This message is not a draft.');
    }
    const record = await createDraft(user.mail, user.accountId, draft);
    if (draft.id) {
      const result = await user.mail.call('Email/set', { accountId: user.accountId, destroy: [draft.id] });
      changed(result, 'destroyed', draft.id);
    }
    return reply.code(201).send({ data: { id: record.id } });
  });
  app.delete(route + '/drafts/:id', async (request, reply) => {
    const user = await session(request, true);
    const { id: messageId } = z.object({ id }).parse(request.params);
    const draft = await email(user.mail, user.accountId, messageId);
    if (!draft.keywords.$draft) throw new ApiError(409, 'DRAFT_REQUIRED', 'This message is not a draft.');
    changed(await user.mail.call('Email/set', { accountId: user.accountId, destroy: [messageId] }), 'destroyed', messageId);
    return reply.code(204).send();
  });
  app.post(route + '/submit', async (request, reply) => {
    const user = await session(request, true);
    const draft = draftSchema.parse(request.body);
    const key = z.uuid().parse(request.headers['idempotency-key']);
    const digest = sha(JSON.stringify(draft));
    const insert = await pool.query(
      "INSERT INTO human_submissions(account_id,idempotency_key,digest,status) VALUES ($1,$2,$3,'processing') ON CONFLICT DO NOTHING",
      [user.accountId, key, digest],
    );
    if (!insert.rowCount) {
      const prior = (await pool.query('SELECT digest,status FROM human_submissions WHERE account_id=$1 AND idempotency_key=$2',
        [user.accountId, key])).rows[0];
      if (prior.digest !== digest) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Use a new idempotency key for changed content.');
      return reply.code(202).send({ data: { status: prior.status } });
    }
    let delivery;
    try {
      if (draft.id && !(await email(user.mail, user.accountId, draft.id)).keywords.$draft) {
        throw new ApiError(409, 'DRAFT_REQUIRED', 'This message is not a draft.');
      }
      delivery = await submitDraft(user.mail, user.accountId, draft);
    } catch (error) {
      const status = isExplicitRejection(error) ? 'failed' : 'submission_unknown';
      await pool.query('UPDATE human_submissions SET status=$3 WHERE account_id=$1 AND idempotency_key=$2', [user.accountId, key, status]);
      if (status === 'failed') throw error;
      return reply.code(202).send({ data: { status } });
    }
    await pool.query("UPDATE human_submissions SET status='submitted',upstream_message_id=$3,upstream_submission_id=$4 WHERE account_id=$1 AND idempotency_key=$2",
      [user.accountId, key, delivery.emailId, delivery.submissionId]);
    if (draft.id) await user.mail.call('Email/set', { accountId: user.accountId, destroy: [draft.id] }).catch(() => {});
    return reply.code(202).send({ data: { status: 'submitted' } });
  });
}
