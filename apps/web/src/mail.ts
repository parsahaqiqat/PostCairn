import { fontStack, type MailFont } from '../../../packages/mail-format/fonts.mjs';

export type Folder = 'inbox' | 'starred' | 'drafts' | 'sent' | 'archive' | 'junk' | 'trash';
export type MessageFolder = Exclude<Folder, 'starred' | 'drafts'>;
export type Direction = 'auto' | 'ltr' | 'rtl';
export type Alignment = 'start' | 'left' | 'right';
export type Tone = 'blue' | 'green' | 'sand' | 'rose';

export interface Contact {
  name: string;
  email: string;
  initials: string;
  tone: Tone;
}

export interface Attachment {
  name: string;
  contents?: string;
  href?: string;
  size?: number;
}

export interface EmbeddedImage {
  cid: string;
  href: string;
  size: number;
}

export interface Message {
  id: string;
  sender: Contact;
  to?: Contact[];
  cc?: Contact[];
  replyTo?: Contact[];
  messageId?: string[];
  references?: string[];
  subject: string;
  body: string;
  time: string;
  displayDate: string;
  folder: MessageFolder;
  previousFolder?: Exclude<MessageFolder, 'trash'>;
  unread: boolean;
  starred?: boolean;
  attachment?: Attachment;
  attachments?: Attachment[];
  forwardable?: UploadedAttachment[];
  markup?: string;
  embedded?: EmbeddedImage[];
  folderName?: string;
  writing?: { direction: Direction; alignment: Alignment; font: MailFont };
}

export interface UploadedAttachment {
  blobId: string;
  name: string;
  size: number;
  type: string;
  inline?: boolean;
}

export interface Draft {
  id: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  direction: Direction;
  alignment: Alignment;
  font?: MailFont;
  remoteId?: string;
  attachments?: UploadedAttachment[];
  skippedForwardAttachments?: boolean;
  inReplyTo?: string[];
  references?: string[];
}

export const mailboxOwner: Contact = {
  name: 'Nima Farzan',
  email: 'nima@example.invalid',
  initials: 'NF',
  tone: 'blue',
};

const darya: Contact = { name: 'Darya Rahimi', email: 'darya@example.invalid', initials: 'DR', tone: 'blue' };
const leila: Contact = { name: 'Leila Navabi', email: 'leila@example.invalid', initials: 'LN', tone: 'rose' };
const sara: Contact = { name: 'Sara Hosseini', email: 'sara@example.invalid', initials: 'SH', tone: 'sand' };

export const initialMessages: Message[] = [
  {
    id: 'release',
    sender: darya,
    to: [mailboxOwner],
    cc: [leila],
    subject: 'November release notes',
    body: 'Hi Nima,\n\nI’ve pulled together the release notes for next week. Could you take a look at the revised rollout timeline and the wording around the new workspace settings?\n\nI’ve attached the checklist for your review. Feel free to add comments before Thursday so we can share the final version with the team.\n\nاگر فرصتی داشتی، لطفاً بخش فارسی را هم مرور کن. ممنونم!\n\nThanks,\nDarya',
    time: '10:42 AM',
    displayDate: 'Nov 23, 10:42 AM',
    folder: 'inbox',
    unread: false,
    attachment: {
      name: 'Release checklist.txt',
      contents: 'November release checklist\n\n[ ] Review rollout timeline\n[ ] Confirm workspace settings copy\n[ ] Proofread Persian notes\n[ ] Share final notes with the team\n',
    },
  },
  {
    id: 'handoff',
    sender: { name: 'Omid Azimi', email: 'omid@example.invalid', initials: 'OA', tone: 'green' },
    subject: 'Design handoff for onboarding',
    body: 'Hey Nima, the updated onboarding screens are ready for review. The latest version includes both mobile and desktop layouts.\n\nCould you review the empty states before our next check-in?',
    time: '9:18 AM',
    displayDate: 'Nov 23, 9:18 AM',
    folder: 'inbox',
    unread: true,
  },
  {
    id: 'planning',
    sender: leila,
    subject: 'برنامه جلسه هفته آینده',
    body: 'سلام نیما،\n\nزمان جلسه هفته آینده مشخص شد. لطفاً اگر پیشنهادی برای دستور جلسه داری، تا چهارشنبه برایم بفرست.\n\nممنون،\nلیلا',
    time: '8:56 AM',
    displayDate: 'Nov 23, 8:56 AM',
    folder: 'inbox',
    unread: true,
    starred: true,
  },
  {
    id: 'feedback',
    sender: { name: 'Product Research', email: 'research@example.invalid', initials: 'PR', tone: 'blue' },
    subject: 'Customer feedback digest',
    body: 'Here’s a roundup of what we heard from customers this week.\n\nSeveral people asked for more control over the way mixed-language messages are displayed. We’ll cover a few concrete examples in the next research review.',
    time: 'Yesterday',
    displayDate: 'Nov 22, 3:14 PM',
    folder: 'inbox',
    unread: true,
  },
  {
    id: 'invoice',
    sender: sara,
    subject: 'Invoice for November',
    body: 'Hi Nima, I’m sending over the November invoice summary. Please let me know if you need any changes to the reference information.',
    time: 'Yesterday',
    displayDate: 'Nov 22, 12:08 PM',
    folder: 'inbox',
    unread: false,
  },
  {
    id: 'review',
    sender: { name: 'Arman Jafari', email: 'arman@example.invalid', initials: 'AJ', tone: 'green' },
    subject: 'Re: Editorial calendar review',
    body: 'Thanks for taking a look at the draft. I’ve updated the January dates and added a note where we still need a decision.',
    time: 'Nov 20',
    displayDate: 'Nov 20, 4:38 PM',
    folder: 'inbox',
    unread: false,
    starred: true,
  },
  {
    id: 'brief',
    sender: { name: 'Hasti Moradi', email: 'hasti@example.invalid', initials: 'HM', tone: 'rose' },
    subject: 'Updated project brief',
    body: 'The revision now includes the launch dependencies and owners for the first milestone. Let’s review the handoffs together on Monday.',
    time: 'Nov 20',
    displayDate: 'Nov 20, 11:31 AM',
    folder: 'inbox',
    unread: false,
  },
  {
    id: 'ops',
    sender: { name: 'Workspace Operations', email: 'ops@example.invalid', initials: 'WO', tone: 'sand' },
    subject: 'Scheduled maintenance window',
    body: 'The staging workspace will be unavailable this Friday from 18:00 to 19:00 while we apply scheduled updates.',
    time: 'Nov 19',
    displayDate: 'Nov 19, 2:04 PM',
    folder: 'inbox',
    unread: false,
  },
  {
    id: 'sent-brief',
    sender: mailboxOwner,
    to: [sara],
    subject: 'Re: November planning',
    body: 'Hi Sara,\n\nThe November plan looks good. I’ll check in on the remaining open items on Thursday.\n\nNima',
    time: 'Nov 19',
    displayDate: 'Nov 19, 4:06 PM',
    folder: 'sent',
    unread: false,
  },
  {
    id: 'archived',
    sender: darya,
    subject: 'October workspace recap',
    body: 'Here’s the final October recap from the team. Thanks for everyone’s contributions.',
    time: 'Oct 31',
    displayDate: 'Oct 31, 10:20 AM',
    folder: 'archive',
    unread: false,
  },
];

export function newDraft(message?: Message, action: 'reply' | 'reply-all' | 'forward' = 'reply', ownAddress = mailboxOwner.email): Draft {
  const forwarding = action === 'forward';
  const prefix = forwarding ? 'Fwd' : 'Re';
  const subject = message?.subject ?? '';
  const replyAll = action === 'reply-all';
  const recipients = new Set(
    [...(message?.replyTo?.length ? message.replyTo : [message?.sender]), ...(replyAll ? message?.to ?? [] : [])]
      .filter((contact): contact is Contact => Boolean(contact && contact.email !== ownAddress))
      .map((contact) => contact.email),
  );
  const validMessageId = (id: string) => /^[^\s<>\u0000-\u001f\u007f]{1,255}$/.test(id);
  const inReplyTo = forwarding ? undefined : message?.messageId?.filter(validMessageId).slice(0, 1);
  const references = inReplyTo?.length ? [...new Set([...(message?.references ?? []).filter(validMessageId), ...inReplyTo])].slice(-25) : undefined;
  const cc = new Set(
    (replyAll ? message?.cc ?? [] : [])
      .map((contact) => contact.email)
      .filter((email) => email !== ownAddress && !recipients.has(email)),
  );

  return {
    id: crypto.randomUUID(),
    to: forwarding ? '' : [...recipients].join(', '),
    cc: [...cc].join(', '),
    bcc: '',
    subject: message && !subject.toLowerCase().startsWith(`${prefix.toLowerCase()}:`) ? `${prefix}: ${subject}` : subject,
    body: message && forwarding
      ? `\n\nForwarded message\nFrom: ${message.sender.name} <${message.sender.email}>\nSubject: ${subject}\n\n${message.body}`
      : '',
    attachments: forwarding ? message?.forwardable : undefined,
    skippedForwardAttachments: forwarding && (message?.attachments?.length ?? 0) > (message?.forwardable?.length ?? 0),
    direction: 'auto',
    alignment: 'start',
    inReplyTo, references,
  };
}

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function utf8Base64(text: string) {
  const bytes = new TextEncoder().encode(text);
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary);
}

function encodedSubject(text: string) {
  const chunks: string[] = [];
  let chunk = '';
  let length = 0;
  const encoder = new TextEncoder();

  for (const character of text.replace(/[\r\n]/g, ' ')) {
    const size = encoder.encode(character).length;
    if (length + size > 42) {
      chunks.push(chunk);
      chunk = '';
      length = 0;
    }
    chunk += character;
    length += size;
  }
  if (chunk) chunks.push(chunk);
  return chunks.map((word) => `=?UTF-8?B?${utf8Base64(word)}?=`).join('\r\n ');
}

function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function draftEmail(draft: Draft) {
  const boundary = `postcairn-${crypto.randomUUID()}`;
  const body = draft.body.replace(/\r\n?|\n/g, '\n');
  const align = draft.alignment === 'start' ? '' : ` align="${draft.alignment}"`;
  const font = escapeHtml(fontStack(draft.font)).replaceAll('"', '&quot;');
  const html = body.split('\n').map((line) =>
    `<div dir="${draft.direction}"${align} style="font-family:${font};text-align:${draft.alignment};white-space:pre-wrap">${escapeHtml(line) || '<br>'}</div>`).join('\r\n');
  const recipients = (value: string) => value.replace(/[\r\n]/g, ' ').trim();
  const part = (type: string, content: string) => [
    `--${boundary}`,
    `Content-Type: ${type}; charset=UTF-8`,
    'Content-Transfer-Encoding: base64',
    '',
    utf8Base64(content).match(/.{1,76}/g)?.join('\r\n') ?? '',
  ];

  return [
    'X-Unsent: 1',
    `To: ${recipients(draft.to)}`,
    ...(draft.cc ? [`Cc: ${recipients(draft.cc)}`] : []),
    ...(draft.bcc ? [`Bcc: ${recipients(draft.bcc)}`] : []),
    `Subject: ${encodedSubject(draft.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    ...part('text/plain', body.replaceAll('\n', '\r\n')),
    ...part('text/html', html),
    `--${boundary}--`,
    '',
  ].join('\r\n');
}
