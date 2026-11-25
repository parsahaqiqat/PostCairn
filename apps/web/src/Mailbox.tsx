import { lazy, Suspense, useState, type ComponentType, type ReactNode, type SVGProps } from 'react';
import { ArrowDownToLine, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, FileText, Mail, Paperclip, Search, Settings, ShieldAlert, Star, Trash2 } from './icons';
import { Archive, ArchiveRestore, Forward, Inbox, MailOpen, Reply, ReplyAll, Send, Sort } from './icons';
import { type Draft, type Folder, type Message, download, mailboxOwner } from './mail';
import { defaultFont, fontStack } from '../../../packages/mail-format/fonts.mjs';
import { Avatar, IconButton } from './ui';

export const folders = {
  inbox: { label: 'Inbox', icon: Inbox },
  starred: { label: 'Starred', icon: Star },
  sent: { label: 'Sent', icon: Send },
  drafts: { label: 'Drafts', icon: FileText },
  archive: { label: 'Archive', icon: Archive },
  junk: { label: 'Junk', icon: ShieldAlert },
  trash: { label: 'Trash', icon: Trash2 },
} satisfies Record<Folder, { label: string; icon: ComponentType<SVGProps<SVGSVGElement>> }>;

const emptyFolders = {
  inbox: ['Your inbox is empty', 'New messages will appear here.'],
  starred: ['No starred messages', 'Star a message to find it here.'],
  sent: ['No sent messages', 'Messages you send will appear here.'],
  drafts: ['No drafts yet', 'Saved drafts will appear here.'],
  archive: ['No archived messages', 'Messages you archive will appear here.'],
  junk: ['Junk is empty', 'Messages identified as spam will appear here.'],
  trash: ['Trash is empty', 'Deleted messages will appear here until they are removed.'],
} satisfies Record<Folder, [string, string]>;

export function MailList({
  folder, title, messages, drafts, selectedId, filter, search, oldestFirst, unreadCount, totalCount, pending,
  onFilter, onSort, onOpen, onStar, onDraft, onManage,
}: {
  folder: Folder;
  title?: string;
  messages: Message[];
  drafts: Draft[];
  selectedId: string | null;
  filter: 'all' | 'unread';
  search: string;
  oldestFirst: boolean;
  unreadCount?: number;
  totalCount?: number;
  pending?: boolean;
  onFilter: (filter: 'all' | 'unread') => void;
  onSort: () => void;
  onOpen: (message: Message) => void;
  onStar: (message: Message) => void;
  onDraft: (draft: Draft) => void;
  onManage?: () => void;
}) {
  const isDrafts = folder === 'drafts';
  const count = isDrafts ? drafts.length : messages.length;
  const [emptyTitle, emptyText] = search ? ['No matching messages', 'Try a different search.']
    : filter === 'unread' ? ['All caught up', 'There are no unread messages in this folder.']
    : onManage ? ['This folder is empty', 'Messages moved to this folder will appear here.'] : emptyFolders[folder];
  const EmptyIcon = search ? Search : folders[folder].icon;

  return (
    <section className="mail-list" aria-labelledby="folder-title">
      <header className="list-heading">
        <div className="list-title">
          <h1 id="folder-title">{title ?? folders[folder].label}</h1>
          {!pending && <span className="count-chip">{unreadCount === undefined ? totalCount ?? count : unreadCount + ' unread'}</span>}
        </div>
        <div className="list-title">
        {onManage && <IconButton label="Manage folder" className="sort-button" onClick={onManage}><Settings /></IconButton>}
        {!isDrafts && (
          <IconButton label="Sort oldest first" aria-pressed={oldestFirst}
            className="sort-button" onClick={onSort}><Sort /></IconButton>
        )}
        </div>
      </header>
      {!isDrafts && (
        <div className="list-filters" role="group" aria-label="Filter messages">
          <button type="button" aria-pressed={filter === 'all'} onClick={() => onFilter('all')}>All mail</button>
          <button type="button" aria-pressed={filter === 'unread'} onClick={() => onFilter('unread')}>Unread</button>
        </div>
      )}
      <div className="mail-list-scroll">
        {pending && <p className="list-loading" role="status">Loading messages…</p>}
        {!pending && count === 0 && <EmptyState icon={<EmptyIcon />} title={emptyTitle} text={emptyText} />}
        {count > 0 && (
          <ul className="message-list" aria-label={isDrafts ? 'Drafts' : 'Messages'}>
            {isDrafts ? drafts.map((draft) => (
              <li className="message-row" key={draft.id}>
                <button type="button" className="message-open" onClick={() => onDraft(draft)}>
                  <span className="avatar tone-blue"><FileText size={17} /></span>
                  <span className="message-copy">
                    <span className="message-meta">
                      <span dir="auto">{draft.to || 'No recipients'}</span>
                      <span className="message-time">Draft</span>
                    </span>
                    <span dir="auto" className="message-subject">{draft.subject || '(No subject)'}</span>
                    <span dir="auto" className="message-excerpt">{draft.body.trim() || 'Empty message'}</span>
                  </span>
                </button>
              </li>
            )) : messages.map((message) => (
              <li key={message.id} className="message-row" data-selected={selectedId === message.id}
                data-unread={message.unread}>
                <button type="button" className="message-open" aria-current={selectedId === message.id || undefined}
                  onClick={() => onOpen(message)}>
                  <Avatar contact={message.sender} />
                  <span className="message-copy">
                    <span className="message-meta">
                      <span dir="auto">{message.sender.name}</span>
                      <span className="message-time">{message.time}</span>
                    </span>
                    {message.unread && <span className="sr-only">Unread. </span>}
                    <span dir="auto" className="message-subject">{message.subject}</span>
                    <span dir="auto" className="message-excerpt">{message.body.replace(/\s+/g, ' ')}</span>
                  </span>
                </button>
                <div className="row-actions">
                  {message.unread && <span className="unread-dot" aria-hidden="true" />}
                  <IconButton label={message.starred ? 'Remove star' : 'Star message'} className="star-button"
                    aria-pressed={Boolean(message.starred)} onClick={() => onStar(message)}><Star /></IconButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function EmptyState({ icon, title, text }: { icon: ReactNode; title: string; text?: string }) {
  return (
    <div className="empty-state">
      <span className="empty-icon" aria-hidden="true">{icon}</span>
      <p>{title}</p>
      {text && <span>{text}</span>}
    </div>
  );
}

export type MessageAction = 'junk' | 'read' | 'archive' | 'trash' | 'restore' | 'star';

export function Reader({ message, index, total, onStep, onAction, onCompose, onBack, owner = mailboxOwner.email, moveTo, onMove, conversation, onDelete }: {
  message: Message | undefined;
  index: number;
  total: number;
  onStep: (step: number) => void;
  onAction: (action: MessageAction) => void;
  onCompose: (action: 'reply' | 'reply-all' | 'forward') => void;
  onBack: () => void;
  owner?: string;
  moveTo?: { id: string; name: string }[];
  onMove?: (id: string) => void;
  onDelete?: () => void;
  conversation?: { open: boolean; toggle: (open: boolean) => void; messages: Message[]; pending: boolean; error?: string;
    truncated?: boolean; onOpen: (message: Message) => void };
}) {
  if (!message) {
    return (
      <section className="reader empty-reader" aria-label="Reading pane">
        <EmptyState icon={<Mail />} title="Select a message" />
      </section>
    );
  }

  const attachments = message.attachments ?? (message.attachment ? [message.attachment] : []);
  const canReplyAll = Boolean(message.cc?.length || message.to?.some((contact) => contact.email !== owner));

  return (
    <section className="reader" aria-label="Reading pane">
      <div className="reader-toolbar">
        <div className="toolbar-actions" role="group" aria-label="Message actions">
          <IconButton className="mobile-back" label="Back to messages" onClick={onBack}><ArrowLeft /></IconButton>
          {message.folder === 'trash' ? (
            <><IconButton label="Restore message" onClick={() => onAction('restore')}><ArchiveRestore /></IconButton>
              {onDelete && <IconButton label="Delete permanently" onClick={onDelete}><Trash2 /></IconButton>}</>
          ) : (
            <>
              <IconButton label={message.folder === 'archive' ? 'Move to Inbox' : 'Archive message'}
                onClick={() => onAction('archive')}>{message.folder === 'archive' ? <ArchiveRestore /> : <Archive />}</IconButton>
              <IconButton label="Move to Trash" onClick={() => onAction('trash')}><Trash2 /></IconButton>
            </>
          )}
          <IconButton label={message.unread ? 'Mark as read' : 'Mark as unread'} onClick={() => onAction('read')}>
            {message.unread ? <MailOpen /> : <Mail />}
          </IconButton>
          {onMove && message.folder !== 'trash' && <IconButton label={message.folder === 'junk' ? 'Mark as not junk' : 'Mark as junk'}
            onClick={() => onAction('junk')}><ShieldAlert /></IconButton>}
          <span className="toolbar-divider" />
          <IconButton className="star-button" label={message.starred ? 'Remove star' : 'Star message'}
            aria-pressed={Boolean(message.starred)} onClick={() => onAction('star')}><Star /></IconButton>
        </div>
        {moveTo && onMove && <select aria-label="Move message to folder" className="move-select" value=""
          onChange={(event) => onMove(event.target.value)}>
          <option value="" disabled>Move to…</option>
          {moveTo.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>}
        {index >= 0 && (
          <div className="toolbar-actions pager" role="group" aria-label="Browse messages">
            <span>{index + 1} of {total}</span>
            <IconButton label="Previous message" disabled={index === 0} onClick={() => onStep(-1)}><ChevronLeft /></IconButton>
            <IconButton label="Next message" disabled={index === total - 1} onClick={() => onStep(1)}><ChevronRight /></IconButton>
          </div>
        )}
      </div>
      <div className="reader-scroll" key={message.id}>
        <article className="message-detail">
          <div className="detail-title">
            <h2 dir="auto">{message.subject}</h2>
            <span className="folder-tag">{message.folderName ?? folders[message.folder].label}</span>
          </div>
          <header className="sender-row">
            <Avatar className="sender-avatar" contact={message.sender} />
            <div className="sender-meta">
              <div className="sender-line">
                <strong dir="auto">{message.sender.name}</strong>
                <span dir="ltr">{message.sender.email}</span>
              </div>
              <details className="recipient-details">
                <summary>to {message.to?.[0]?.email !== undefined && message.to[0].email !== owner
                  ? <bdi>{message.to[0].name}</bdi> : 'me'} <ChevronDown /></summary>
                <dl className="recipient-panel">
                  <dt>From</dt><dd dir="ltr">{message.sender.email}</dd>
                  <dt>To</dt><dd dir="ltr">{message.to?.map(({ email }) => email).join(', ') || owner}</dd>
                  {message.cc?.length ? <><dt>Cc</dt><dd dir="ltr">{message.cc.map(({ email }) => email).join(', ')}</dd></> : null}
                </dl>
              </details>
            </div>
            <span className="detail-date">{message.displayDate}</span>
          </header>
          {conversation && <details className="conversation" open={conversation.open}
            onToggle={(event) => { if (event.currentTarget.open !== conversation.open) conversation.toggle(event.currentTarget.open); }}>
            <summary>Conversation</summary>
            {conversation.pending && <p role="status">Loading conversation…</p>}
            {conversation.error && <p role="alert">{conversation.error}</p>}
            {!conversation.pending && !conversation.error && conversation.messages.length < 2 && <p>No other messages in this conversation.</p>}
            {conversation.messages.length >= 2 && <ul>
              {conversation.messages.map((item) => <li key={item.id}>
                <button type="button" aria-current={item.id === message.id ? 'true' : undefined} onClick={() => conversation.onOpen(item)}>
                  <bdi>{item.subject}</bdi><span><bdi>{item.sender.name}</bdi> · {item.displayDate}</span>
                </button>
              </li>)}
            </ul>}
            {conversation.truncated && <p>Showing the latest 50 messages.</p>}
          </details>}
          <MessageBody key={message.id} message={message} />
          {attachments.length > 0 && (
            <section className="attachments" aria-label="Attachments">
              <p><Paperclip /> {attachments.length} {attachments.length === 1 ? 'attachment' : 'attachments'}</p>
              <div className="attachment-list">
                {attachments.map((attachment) => {
                  const contents = <>
                    <span className="attachment-icon"><FileText /></span>
                    <span className="attachment-meta"><strong>{attachment.name}</strong><span>{attachment.size === undefined ? 'Text document' : `${Math.ceil(attachment.size / 1024)} KB`}</span></span>
                    <ArrowDownToLine className="download-icon" />
                  </>;
                  const label = `Download ${attachment.name}`;
                  return attachment.href
                    ? <a key={attachment.href} className="attachment" aria-label={label} href={attachment.href} download>{contents}</a>
                    : <button key={attachment.name} className="attachment" type="button" aria-label={label}
                      onClick={() => download(attachment.name, attachment.contents ?? '', 'text/plain;charset=utf-8')}>{contents}</button>;
                })}
              </div>
            </section>
          )}
          <footer className="reader-footer">
            <button className="button secondary" type="button" onClick={() => onCompose('reply')}><Reply /> Reply</button>
            {canReplyAll && (
              <button className="button secondary" type="button" onClick={() => onCompose('reply-all')}><ReplyAll /> Reply all</button>
            )}
            <button className="button secondary" type="button" onClick={() => onCompose('forward')}><Forward /> Forward</button>
          </footer>
        </article>
      </div>
    </section>
  );
}

const FormattedMessage = lazy(() => import('./FormattedMessage'));

function MessageBody({ message }: { message: Message }) {
  const [showMarkup, setShowMarkup] = useState(!message.body && Boolean(message.markup));
  const { font = defaultFont, direction = 'auto', alignment = 'start' } = message.writing ?? {};
  return <div className="message-body">
    {message.body && message.markup && <button type="button" className="button secondary format-toggle"
      onClick={() => setShowMarkup((value) => !value)}>{showMarkup ? 'Show plain text' : 'Show formatted text'}</button>}
    {showMarkup && message.markup ? <Suspense fallback={<p role="status">Opening formatted message…</p>}>
      <FormattedMessage markup={message.markup} images={message.embedded} font={font} />
    </Suspense> : message.body.split(/\r?\n\r?\n/).map((paragraph, index) => <p key={index} dir={direction}
      style={{ textAlign: alignment, fontFamily: font === defaultFont ? undefined : fontStack(font) }}>{paragraph}</p>)}
  </div>;
}
