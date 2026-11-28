import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, LogOut, Mail, Menu, Pencil, Plus, Search, Settings, Shield, UsersRound, X } from './icons';
import { AuthLayout, BrandMark, Wordmark } from './Brand';
import { Compose } from './Compose';
import { Reader, MailList, folders, type MessageAction } from './Mailbox';
import { newDraft, type Alignment, type Contact, type Direction, type Draft, type Folder, type Message, type UploadedAttachment } from './mail';
import { IconButton, Modal } from './ui';
import { useAppearance } from './appearance';
import { fontName, type MailFont } from '../../../packages/mail-format/fonts.mjs';
import { attachmentCount, attachmentLimit, attachmentTypes } from '../../../packages/mail-format/attachments.mjs';
import { read, request, RequestError, type Identity } from './live-api';
import { SsoButtons, type BrandedProvider } from './SsoButtons';
const AccountSettings = lazy(() => import('./AccountSettings').then(({ AccountSettings }) => ({ default: AccountSettings })));
const Contacts = lazy(() => import('./Contacts').then(({ Contacts }) => ({ default: Contacts })));
const Admin = lazy(() => import('./Admin').then((module) => ({ default: module.Admin })));

const cache = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
const signInProblems: Record<string, string> = {
  retry: 'This sign-in expired. Start a new sign-in to continue.',
  cookies: 'This browser did not return the sign-in cookie. Allow cookies for PostCairn, then start a new sign-in in this tab.',
  unavailable: 'The mail service could not complete sign-in. Try a new sign-in in a moment.',
};

interface FolderRecord { id: string; name: string; role: string | null; unreadEmails: number; totalEmails: number }
const folderOrder = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash'];
function folderRank(role: string | null) {
  const index = role ? folderOrder.indexOf(role) : -1;
  return index >= 0 ? index : folderOrder.length;
}
interface Person { email: string; name?: string }
interface WireMessage {
  id: string; subject: string; preview: string; receivedAt: string; threadId: string;
  from?: Person[]; to?: Person[]; cc?: Person[]; bcc?: Person[];
  replyTo?: Person[] | null; messageId?: string[] | null; inReplyTo?: string[] | null; references?: string[] | null;
  keywords: Record<string, boolean>; mailboxIds: Record<string, boolean>;
  plain?: string; markup?: string;
  attachments?: WirePart[]; embedded?: WirePart[];

  'header:X-PostCairn-Direction:asText'?: Direction;
  'header:X-PostCairn-Alignment:asText'?: Alignment;
  'header:X-PostCairn-Font:asText'?: MailFont;
}
interface WirePart { blobId: string; name: string | null; size: number; type: string; cid?: string }
type MessagePage = { messages: WireMessage[]; total: number; position: number };

const ownRole = (role: string | null): Folder => role && Object.hasOwn(folders, role) ? role as Folder : 'inbox';
function writing(wire: WireMessage): NonNullable<Message['writing']> {
  const direction = wire['header:X-PostCairn-Direction:asText'];
  const alignment = wire['header:X-PostCairn-Alignment:asText'];
  return { direction: direction === 'rtl' || direction === 'ltr' ? direction : 'auto',
    alignment: alignment === 'left' || alignment === 'right' ? alignment : 'start',
    font: fontName(wire['header:X-PostCairn-Font:asText']) };
}
const withoutNull = (contacts?: Person[]) => (contacts ?? []).map(({ email }) => email).join(', ');
function person(item?: Person): Contact {
  const name = item?.name || item?.email || 'Unknown sender';
  return { name, email: item?.email ?? '', initials: name.split(/\s+/).slice(0, 2).map((word) => word.slice(0, 1).toUpperCase()).join(''), tone: 'blue' };
}

function model(wire: WireMessage, box?: FolderRecord): Message {
  const date = new Date(wire.receivedAt);
  const today = date.toDateString() === new Date().toDateString();
  const attachments = [...(wire.attachments ?? []), ...(wire.embedded ?? [])].filter(({ blobId }) => blobId);
  return {
    id: wire.id, sender: person(wire.from?.[0]), to: wire.to?.map(person), cc: wire.cc?.map(person),
    messageId: wire.messageId ?? undefined, references: wire.references ?? undefined, replyTo: wire.replyTo?.map(person),
    subject: wire.subject || '(No subject)', body: wire.plain ?? wire.preview, markup: wire.markup,
    writing: writing(wire),
    folder: ownRole(box?.role ?? null) as Message['folder'], folderName: box?.name,
    unread: !wire.keywords.$seen, starred: Boolean(wire.keywords.$flagged),
    time: new Intl.DateTimeFormat(undefined, today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' }).format(date),
    displayDate: new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date),
    embedded: wire.embedded?.filter(({ blobId, cid }) => blobId && cid).map(({ blobId, cid, size }) => ({
      cid: cid!, size, href: `/api/v1/mail/messages/${encodeURIComponent(wire.id)}/images/${encodeURIComponent(blobId)}`,
    })),
    attachments: attachments.map((file) => ({
      name: file.name || 'Attachment', size: file.size,
      href: `/api/v1/mail/messages/${encodeURIComponent(wire.id)}/attachments/${encodeURIComponent(file.blobId)}`,
    })),
    forwardable: attachments.filter(({ type, size }) => attachmentTypes.includes(type) && size > 0 && size <= attachmentLimit)
      .slice(0, attachmentCount).map(({ blobId, type, name, size }) => ({
        blobId, type, size, name: name?.replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(0, 255) || 'Attachment',
      })),
  };
}

function draftModel(wire: WireMessage): Draft {
  return {
    ...newDraft(), remoteId: wire.id, to: withoutNull(wire.to), cc: withoutNull(wire.cc), bcc: withoutNull(wire.bcc),
    subject: wire.subject, body: wire.plain ?? wire.preview,
    ...writing(wire),
    inReplyTo: wire.inReplyTo ?? undefined, references: wire.references ?? undefined,
    attachments: [
      ...(wire.attachments ?? []).map((file) => ({ ...file, name: file.name || 'Attachment' })),
      ...(wire.embedded ?? []).map((file) => ({ ...file, name: file.name || 'Image', inline: true })),
    ],
  };
}

function serialize(draft: Draft) {
  const addresses = (text: string) => text.split(/[,;\n]+/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email }));
  return {
    id: draft.remoteId, to: addresses(draft.to), cc: addresses(draft.cc), bcc: addresses(draft.bcc), subject: draft.subject,
    body: draft.body, direction: draft.direction, alignment: draft.alignment, font: draft.font, attachments: draft.attachments ?? [],
    inReplyTo: draft.inReplyTo, references: draft.references,
  };
}

export function LiveApp() {
  return <QueryClientProvider client={cache}><LiveSession /></QueryClientProvider>;
}

function LiveSession() {
  const transferredTheme = new URLSearchParams(window.location.hash.slice(1)).get('appearance');
  const appearance = useAppearance(transferredTheme ?? undefined);
  const user = useQuery({ queryKey: ['session'], queryFn: () => read<Identity>('/session') });
  useEffect(() => {
    if (new URLSearchParams(window.location.hash.slice(1)).has('appearance')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    function returnToSignIn() {
      cache.clear();
      window.location.replace('/');
    }
    window.addEventListener('postcairn-session-ended', returnToSignIn);
    return () => window.removeEventListener('postcairn-session-ended', returnToSignIn);
  }, []);
  if (user.isPending) return <main className="workspace-status"><Wordmark /><p role="status">Checking your session…</p></main>;
  const signInStatus = new URLSearchParams(window.location.search);
  const mcpFlow = signInStatus.get('mcp');
  const signInCode = signInStatus.get('sign-in') ?? '';
  const signInProblem = Object.hasOwn(signInProblems, signInCode) ? signInProblems[signInCode] : undefined;
  if (signInStatus.get('sso') === 'link') return <SsoLinkPrompt appearance={appearance} />;
  if (!user.data) {
    const signedOut = user.error instanceof RequestError && user.error.status === 401;
    if (signedOut && !signInStatus.has('password') && !signInStatus.has('sign-in') && !signInStatus.has('sso')) {
      return <NativeSignIn theme={appearance.theme} mcp={mcpFlow ?? undefined} />;
    }
    return <AuthLayout appearance={appearance} title="Your mailbox" subtitle={signedOut ? 'Sign in to read and send mail.' : undefined}>
      {signedOut && signInStatus.get('password') === 'updated'
        && <p role="status">Password changed. Sign in with your new password to continue.</p>}
      {signedOut && signInProblem && <p className="auth-error" role="alert">{signInProblem}</p>}
      {signedOut && signInStatus.get('sso') === 'problem' && <p className="auth-error" role="alert">Single sign-on could not be completed. Start again or sign in to your mailbox.</p>}
      {signedOut
        ? <LoginChoices theme={appearance.theme} restart={Boolean(signInProblem)} />
        : <><p role="alert">The mail service is unavailable.</p><button className="button secondary" onClick={() => void user.refetch()}>Try again</button></>}
    </AuthLayout>;
  }
  if (user.data.passwordChange) return <ChangePassword user={user.data} appearance={appearance} />;
  const admin = window.location.pathname.startsWith('/admin');
  if (admin) return <Suspense fallback={<main className="workspace-status"><Wordmark /><p role="status">Opening administration…</p></main>}>
    <Admin user={user.data} appearance={appearance} />
  </Suspense>;
  if (window.location.pathname === '/settings') return <Suspense fallback={<p role="status">Opening settings…</p>}>
    <AccountSettings user={user.data} appearance={appearance} />
  </Suspense>;
  return <LiveMailbox user={user.data} />;
}

function NativeSignIn({ theme, mcp }: { theme: ReturnType<typeof useAppearance>['theme']; mcp?: string }) {
  const parameters = new URLSearchParams({ theme });
  if (mcp && /^[A-Za-z0-9_-]{43}$/.test(mcp)) parameters.set('mcp', mcp);
  const url = '/api/v1/auth/login?' + parameters;
  const navigationStarted = useRef(false);
  useEffect(() => {
    if (navigationStarted.current) return;
    navigationStarted.current = true;
    window.location.replace(url);
  }, [url]);
  return <main className="workspace-status"><Wordmark /><p role="status">Opening sign-in…</p></main>;
}

function LoginChoices({ theme, restart }: { theme: ReturnType<typeof useAppearance>['theme']; restart: boolean }) {
  const providers = useQuery({ queryKey: ['sso-choices'], queryFn: () => read<{ sso: BrandedProvider[] }>('/auth/ui') });
  return <>
    <a className="button primary" href={'/api/v1/auth/login?theme=' + encodeURIComponent(theme)}>{restart ? 'Start a new sign-in' : 'Sign in'}<ArrowRight /></a>
    <SsoButtons providers={providers.data?.sso ?? []} origin={window.location.origin} theme={theme} />
  </>;
}

function SsoLinkPrompt({ appearance }: { appearance: ReturnType<typeof useAppearance> }) {
  const link = useQuery({ queryKey: ['sso-pending'], queryFn: () => read<{ label: string } | null>('/auth/sso/pending') });
  return <AuthLayout appearance={appearance} title="Link your mailbox">
    {link.isPending ? <p role="status">Checking your sign-in…</p> : link.data ? <>
      <p>Connect your <bdi>{link.data.label}</bdi> identity to an existing PostCairn mailbox. Sign in to that mailbox once to confirm the link.</p>
      <a className="button primary" href={'/api/v1/auth/login?sso=link&theme=' + encodeURIComponent(appearance.theme)}>Link to my mailbox<ArrowRight /></a>
    </> : <p className="auth-error" role="alert">This linking request expired. Start a new sign-in.</p>}
    <a className="button secondary" href="/">Return to PostCairn</a>
  </AuthLayout>;
}

function ChangePassword({ user, appearance }: { user: Identity; appearance: ReturnType<typeof useAppearance> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <AuthLayout title="Change your password" subtitle={<bdi>{user.username}</bdi>} appearance={appearance}>
    {user.passwordChange === 'pending'
      ? <p>Password reset is pending. Contact your administrator if you cannot continue.</p>
      : <form className="auth-form" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setError('');
        const form = new FormData(event.currentTarget);
        const temporaryPassword = form.get('temporaryPassword');
        const password = form.get('password');
        if (password !== form.get('confirm')) {
          setError('The new passwords do not match.');
          return;
        }
        setBusy(true);
        try {
          await request('/auth/password', { method: 'POST', csrf: user.csrf, body: JSON.stringify({ temporaryPassword, password }) });
          cache.clear();
          window.location.replace('/?password=updated');
        } catch (problem) {
          setError((problem as Error).message);
          setBusy(false);
        }
      }}>
        <label>Temporary password<input type="password" name="temporaryPassword" autoComplete="current-password" required maxLength={128} /></label>
        <label>New password<input type="password" name="password" autoComplete="new-password" required minLength={16} maxLength={128} aria-describedby="new-password-note" /></label>
        <small id="new-password-note">Use at least 16 characters.</small>
        <label>Confirm new password<input type="password" name="confirm" autoComplete="new-password" required minLength={16} maxLength={128} /></label>
        {error && <p role="alert" className="compose-error">{error}</p>}
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Set new password'}</button>
      </form>}
    <button type="button" className="button secondary" disabled={busy} onClick={async () => {
      try {
        await request('/auth/logout', { method: 'POST', csrf: user.csrf }); cache.clear(); window.location.replace('/');
      } catch (problem) { setError((problem as Error).message); }
    }}>Sign out</button>
    {error && user.passwordChange === 'pending' && <p role="alert" className="compose-error">{error}</p>}
  </AuthLayout>;
}

function LiveMailbox({ user }: { user: Identity }) {
  const client = useQueryClient();
  const [selectedFolder, setFolder] = useState('');
  const [selectedId, setMessage] = useState('');
  const [conversationId, setConversation] = useState('');
  const [position, setPosition] = useState(0);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [searchScope, setSearchScope] = useState<'folder' | 'all'>('folder');
  const [oldest, setOldest] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [mobileReader, setMobileReader] = useState(false);
  const [modal, setModal] = useState<'folder' | 'manage-folder' | 'delete-folder' | 'delete-message' | 'setup' | 'contacts' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [modalError, setModalError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [toast, setToast] = useState<{ message: string; error?: boolean; undo?: { id: string; token: string } }>();
  const setStatus = (message: string) => setToast({ message });
  const [modalInput, setInput] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query), 220);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    if (!toast || toast.error) return;
    const timer = window.setTimeout(() => setToast(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== '/' || event.altKey || event.ctrlKey || event.metaKey
        || !(event.target instanceof HTMLElement) || event.target.closest('input, textarea, select, [contenteditable], dialog')) return;
      event.preventDefault();
      document.getElementById('mailbox-search')?.focus();
    }
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  const mailbox = useQuery({ queryKey: ['folders', user.accountId], queryFn: () => read<FolderRecord[]>('/mail/folders') });
  type Preferences = { signature: string; font: MailFont };
  const preferences = useQuery({ queryKey: ['mail-preferences', user.accountId], queryFn: () => read<Preferences>('/mail/preferences'), staleTime: 300000 });
  function composeDraft(message?: Message, reply?: 'reply' | 'reply-all' | 'forward') {
    const draft = newDraft(message, reply, user.username);
    const signature = preferences.data?.signature.trim();
    setDraft({ ...draft, font: preferences.data?.font, body: signature ? `\n\n-- \n${signature}${draft.body}` : draft.body });
  }
  const allBoxes = [...(mailbox.data ?? [])].sort((left, right) => folderRank(left.role) - folderRank(right.role) || left.name.localeCompare(right.name));
  const active = allBoxes.find(({ id }) => id === selectedFolder) ?? allBoxes.find(({ role }) => role === 'inbox') ?? allBoxes[0];
  const starred = selectedFolder === 'starred';
  const role = starred ? 'starred' : ownRole(active?.role ?? null);
  const acrossFolders = searchScope === 'all' && Boolean(search.trim());
  const params = new URLSearchParams({ position: String(position) });
  if (!acrossFolders && !starred && active) params.set('folder', active.id);
  if (!acrossFolders && starred) params.set('starred', '1');
  if (oldest) params.set('oldest', '1');
  if (filter === 'unread') params.set('unread', '1');
  if (search.trim()) params.set('search', search.trim());
  const list = useQuery({
    queryKey: ['mail-list', user.accountId, params.toString()],
    queryFn: () => read<MessagePage>('/mail/messages?' + params.toString()),
    enabled: Boolean(active || starred), refetchInterval: 30000,
  });
  const detail = useQuery({
    queryKey: ['mail-message', user.accountId, selectedId],
    queryFn: () => read<WireMessage>('/mail/messages/' + encodeURIComponent(selectedId)), enabled: Boolean(selectedId),
  });
  const conversation = useQuery({
    queryKey: ['mail-conversation', user.accountId, selectedId],
    queryFn: () => read<{ messages: WireMessage[]; truncated: boolean }>('/mail/messages/' + encodeURIComponent(selectedId) + '/conversation'),
    enabled: Boolean(selectedId) && conversationId === selectedId,
  });
  const rows = list.data?.messages ?? [];
  const boxFor = (item: WireMessage) => active && item.mailboxIds[active.id] ? active : allBoxes.find(({ id }) => item.mailboxIds[id]);
  const items = rows.map((item) => model(item, boxFor(item)));
  const selected = detail.data ? model(detail.data, boxFor(detail.data)) : undefined;
  const index = rows.findIndex(({ id }) => id === selectedId);

  async function mutate<T = unknown>(path: string, method: string, body?: unknown, headers?: HeadersInit) {
    return request<T>(path, { method, csrf: user.csrf, body: body === undefined ? undefined : JSON.stringify(body), headers });
  }

  function refresh() {
    void client.invalidateQueries({ queryKey: ['mail-list', user.accountId] });
    void client.invalidateQueries({ queryKey: ['mail-message', user.accountId] });
    void client.invalidateQueries({ queryKey: ['mail-conversation', user.accountId] });
    void client.invalidateQueries({ queryKey: ['folders', user.accountId] });
  }

  function run(action: () => Promise<void>) {
    void action().catch((error: Error) => setToast({ message: error.message, error: true }));
  }

  function folder(id: string) {
    setFolder(id);
    setQuery('');
    setSearch('');
    setPosition(0);
    setFilter('all');
    setMessage('');
    setMobileNav(false);
    setMobileReader(false);
  }
  function open(item: Message) {
    if (rows.find(({ id }) => id === item.id)?.keywords.$draft) {
      openDraft(item.id);
      return;
    }
    setMessage(item.id);
    setMobileReader(true);
    if (item.unread) run(async () => {
      await mutate('/mail/messages/' + encodeURIComponent(item.id), 'PATCH', { seen: true });
      refresh();
    });
  }
  function openDraft(id: string) {
    run(async () => setDraft(draftModel(await read<WireMessage>('/mail/messages/' + encodeURIComponent(id)))));
  }
  function patch(id: string, data: Record<string, unknown>) {
    run(async () => {
      const moving = Boolean(data.moveTo || data.moveRole);
      const result = await mutate<{ undo?: string }>('/mail/messages/' + encodeURIComponent(id), 'PATCH',
        moving ? { ...data, captureUndo: true } : data);
      if (moving) {
        setMessage(''); setMobileReader(false);
        const message = data.moveRole === 'archive' ? 'Message archived' : data.moveRole === 'junk' ? 'Message moved to Junk' : 'Message moved';
        setToast({ message, undo: result.data?.undo ? { id, token: result.data.undo } : undefined });
      }
      refresh();
    });
  }
  function action(operation: MessageAction) {
    if (!selected) return;
    if (operation === 'read') return patch(selected.id, { seen: selected.unread });
    if (operation === 'star') return patch(selected.id, { flagged: !selected.starred });
    if (operation === 'archive' && selected.folder !== 'archive') return patch(selected.id, { moveRole: 'archive' });
    if (operation === 'junk') return patch(selected.id, { moveRole: selected.folder === 'junk' ? 'not-junk' : 'junk' });
    const target = operation === 'restore' || operation === 'archive' ? 'inbox' : operation;
    const box = allBoxes.find(({ role }) => role === target);
    if (!box) { setToast({ message: 'This mailbox does not have the selected folder.', error: true }); return; }
    patch(selected.id, { moveTo: box.id });
  }

  async function manage(path: string, method: 'PATCH' | 'DELETE', input?: { name: string }) {
    if (confirming) return;
    setConfirming(true);
    setModalError('');
    try {
      await mutate(path, method, input);
      if (modal === 'delete-folder') folder('');
      if (modal === 'delete-message') { setMessage(''); setMobileReader(false); }
      setModal(null);
      refresh();
      setStatus(modal === 'manage-folder' ? 'Folder renamed' : modal === 'delete-folder' ? 'Folder deleted' : 'Message permanently deleted');
    } catch (error) {
      setModalError((error as Error).message);
    } finally {
      setConfirming(false);
    }
  }

  const nav = <nav className="folder-nav" aria-label="Mail folders">
    {allBoxes.map((box) => {
      const Icon = folders[ownRole(box.role)].icon;
      return <button key={box.id} className="folder-link" aria-current={!starred && active?.id === box.id ? 'page' : undefined}
        onClick={() => folder(box.id)}><Icon /><span dir="auto">{box.name}</span>{box.unreadEmails > 0 &&
          <span className="folder-count">{box.unreadEmails}<span className="sr-only"> unread</span></span>}</button>;
    })}
    <button className="folder-link" aria-current={starred ? 'page' : undefined} onClick={() => folder('starred')}><folders.starred.icon /><span>Starred</span></button>
    <button className="folder-link" onClick={() => { setMobileNav(false); setModal('folder'); setInput(''); }}><Plus /><span>New folder</span></button>
  </nav>;
  return <div className="workspace" data-mobile-view={mobileReader ? 'reader' : 'list'}>
    <aside className="utility-rail" aria-label="Workspace tools">
      <a className="brand-mark" href="/" aria-label="PostCairn"><BrandMark /></a>
      <IconButton className="rail-active" label="Mail" onClick={() => folder('')}><Mail /></IconButton>
      <IconButton label="Contacts" onClick={() => setModal('contacts')}><UsersRound /></IconButton>
      {user.roles.length > 0 && <a className="icon-button" href="/admin" aria-label="Administration"><Shield /></a>}
      <div className="rail-bottom">
        <a className="icon-button" href="/settings" aria-label="Settings"><Settings /></a>
        <IconButton label="Sign out" onClick={() => run(async () => {
          await mutate('/auth/logout', 'POST');
          client.clear();
          window.location.assign('/');
        })}><LogOut /></IconButton>
      </div>
    </aside>
    <aside className="folder-pane">
      <Wordmark />
      <button className="button primary compose-trigger" onClick={() => composeDraft()}><Pencil /> Compose</button>
      {nav}
      <div className="preview-status"><span /><div><strong>{user.username}</strong>
        {user.setupAvailable && <button onClick={() => { setModal('setup'); setInput(''); }}>Activate owner access</button>}</div></div>
    </aside>
    <main className="main-pane">
      <header className="topbar">
        <IconButton label="Open folders" className="mobile-menu" onClick={() => setMobileNav(true)}><Menu /></IconButton>
        <a className="mobile-brand" href="/" aria-label="PostCairn home"><BrandMark /></a>
        <div role="search" className="mail-search"><Search /><input id="mailbox-search" type="search" dir="auto" aria-label="Search mail"
          placeholder="Search mail" value={query} onChange={(event) => { setQuery(event.target.value); setPosition(0); setMessage(''); setMobileReader(false); }} />
          {query.trim() && <select aria-label="Search scope" className="search-scope" value={searchScope} onChange={(event) => {
            setSearchScope(event.target.value === 'all' ? 'all' : 'folder'); setPosition(0); setMessage(''); setMobileReader(false);
          }}><option value="folder">This folder</option><option value="all">All folders</option></select>}
        </div>
        <div className="topbar-actions">
          {user.setupAvailable && <button className="button secondary mobile-activate-owner" onClick={() => { setModal('setup'); setInput(''); }}>Activate owner access</button>}
          <IconButton className="mobile-compose" label="Compose" onClick={() => composeDraft()}><Pencil /></IconButton>
        </div>
      </header>
      <div className="mail-layout">
        <div className="live-list">
          {(mailbox.error || list.error) && <p role="alert" className="compose-error">{(mailbox.error ?? list.error)?.message}</p>}
          <MailList folder={acrossFolders ? 'inbox' : role} title={acrossFolders ? 'Search results' : starred ? 'Starred' : active?.name} selectedId={selectedId}
            messages={items} drafts={role === 'drafts' ? rows.map(draftModel) : []} filter={filter} search={search} oldestFirst={oldest}
            unreadCount={!search.trim() && !starred && active?.role === 'inbox' ? active.unreadEmails : undefined}
            totalCount={list.data?.total} pending={mailbox.isPending || list.isLoading}
            onFilter={(value) => { setFilter(value); setPosition(0); }} onSort={() => { setOldest(!oldest); setPosition(0); }}
            onOpen={open} onStar={(item) => patch(item.id, { flagged: !item.starred })}
            onDraft={(item) => openDraft(item.remoteId ?? item.id)}
            onManage={!starred && !acrossFolders && active && !active.role ? () => { setInput(active.name); setModalError(''); setModal('manage-folder'); } : undefined} />
          {(position > 0 || position + rows.length < (list.data?.total ?? 0)) && <div className="list-pagination">
            <button className="button secondary" disabled={position === 0} onClick={() => setPosition(Math.max(0, position - 50))}>Previous page</button>
            <button className="button secondary" disabled={position + rows.length >= (list.data?.total ?? 0)} onClick={() => setPosition(position + 50)}>Next page</button>
          </div>}
        </div>
        <Reader key={selectedId} message={selected} index={index} total={items.length} onStep={(step) => {
          const target = items[index + step]; if (target) open(target);
        }} owner={user.username} onAction={action} onCompose={(reply) => composeDraft(selected, reply)}
        conversation={{
          open: conversationId === selectedId, toggle: (open) => setConversation(open ? selectedId : ''),
          messages: (conversation.data?.messages ?? []).map((wire) => model(wire, allBoxes.find((box) => wire.mailboxIds[box.id]))),
          error: conversation.error?.message, pending: conversation.isPending, truncated: conversation.data?.truncated,
          onOpen: (item) => { open(item); setConversation(item.id); },
        }}
        onBack={() => setMobileReader(false)} moveTo={allBoxes.map(({ id, name }) => ({ id, name }))}
        onDelete={selected?.folder === 'trash' ? () => { setModalError(''); setModal('delete-message'); } : undefined}
        onMove={(id) => { if (selected) patch(selected.id, { moveTo: id }); }} />
        {detail.error && <p className="compose-error" role="alert">{detail.error.message}</p>}
      </div>
    </main>
    {mobileNav && <Modal title="Mail folders" onDismiss={() => setMobileNav(false)} className="folder-drawer">
      {nav}
      <div className="drawer-actions">
        {user.roles.length > 0 && <a className="button secondary" href="/admin"><Shield /> Administration</a>}
        <button className="button secondary" onClick={() => { setMobileNav(false); setModal('contacts'); }}><UsersRound /> Contacts</button>
        <a className="button secondary" href="/settings"><Settings /> Settings</a>
        <button className="button secondary" onClick={() => run(async () => {
          await mutate('/auth/logout', 'POST'); client.clear(); window.location.assign('/');
        })}><LogOut /> Sign out</button>
      </div>
    </Modal>}
    {modal === 'contacts' && <Suspense fallback={<p className="toast" role="status">Opening contacts…</p>}>
      <Contacts csrf={user.csrf} onDismiss={() => setModal(null)} />
    </Suspense>}
    {modal && modal !== 'contacts' && <Modal title={{ setup: 'Activate owner access', folder: 'New folder',
      'manage-folder': 'Manage folder', 'delete-folder': 'Delete folder', 'delete-message': 'Delete message permanently' }[modal]} onDismiss={() => { if (!confirming) setModal(null); }}>
      {modal === 'manage-folder' && active ? <form className="inline-form" onSubmit={(event) => {
        event.preventDefault();
        void manage('/mail/folders/' + encodeURIComponent(active.id), 'PATCH', { name: modalInput });
      }}>
        <label>Folder name<input value={modalInput} maxLength={100} dir="auto" required onChange={(event) => setInput(event.target.value)} /></label>
        {modalError && <p role="alert">{modalError}</p>}
        <div className="admin-toolbar">
          <button className="button primary" disabled={confirming}>Rename folder</button>
          <button className="button danger" type="button" disabled={confirming || active.totalEmails > 0}
            onClick={() => { setModalError(''); setModal('delete-folder'); }}>Delete folder</button>
        </div>
        {active.totalEmails > 0 && <small>Move the messages out of the folder before deleting it.</small>}
      </form> : (modal === 'delete-folder' || modal === 'delete-message') ? <form className="inline-form" onSubmit={(event) => {
        event.preventDefault();
        const path = modal === 'delete-folder' ? active && '/mail/folders/' + encodeURIComponent(active.id)
          : selected && '/mail/messages/' + encodeURIComponent(selected.id);
        if (path) void manage(path, 'DELETE');
      }}>
        <p dir="auto">{modal === 'delete-folder' ? `Delete the empty folder “${active?.name}”?` : `Delete “${selected?.subject}”? This cannot be undone.`}</p>
        {modalError && <p role="alert">{modalError}</p>}
        <div className="admin-toolbar">
          <button className="button danger" disabled={confirming}>{modal === 'delete-folder' ? 'Delete folder' : 'Delete permanently'}</button>
          <button className="button secondary" type="button" disabled={confirming} onClick={() => setModal(null)}>Cancel</button>
        </div>
      </form> : <form className="inline-form" onSubmit={(event) => {
        event.preventDefault();
        run(async () => {
          if (modal === 'setup') await mutate('/setup', 'POST', { token: modalInput });
          else await mutate('/mail/folders', 'POST', { name: modalInput });
          setModal(null); refresh();
          if (modal === 'setup') void client.invalidateQueries({ queryKey: ['session'] });
        });
      }}><label>{modal === 'setup' ? 'One-time enrollment code' : 'Folder name'}
        <input type={modal === 'setup' ? 'password' : 'text'} value={modalInput} required onChange={(event) => setInput(event.target.value)} /></label>
        <button className="button primary">{modal === 'setup' ? 'Activate' : 'Create folder'}</button>
      </form>}
    </Modal>}
    {draft && <Compose key={draft.id} draft={draft} isSaved={Boolean(draft.remoteId)} onClose={() => setDraft(null)}
      onSave={async (value) => {
        await mutate('/mail/drafts', 'POST', serialize(value)); setDraft(null); refresh(); setStatus('Draft saved');
      }} onSend={async (value, key) => {
        const outcome = await request<{ status: string }>('/mail/submit', {
          method: 'POST', csrf: user.csrf, headers: { 'Idempotency-Key': key }, body: JSON.stringify(serialize(value)),
        });
        if (outcome.data.status === 'failed') throw new RequestError(422, 'The message was not sent. Review it and try again.');
        if (outcome.data.status !== 'submitted') {
          throw new Error('Submission could not be confirmed. Check Sent before trying again.');
        }
        setDraft(null); refresh(); setStatus('Accepted for delivery');
      }} onDiscard={async () => {
        if (draft.remoteId) await mutate('/mail/drafts/' + encodeURIComponent(draft.remoteId), 'DELETE');
        setDraft(null); refresh();
      }} onUpload={async (file, inline) => {
        const parameters = new URLSearchParams({ name: file.name, type: file.type || 'application/octet-stream' });
        if (inline) parameters.set('inline', '1');
        return (await request<UploadedAttachment>('/mail/upload?' + parameters.toString(), {
          csrf: user.csrf, method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' },
        })).data;
      }} />}
    {toast && <div className="toast mailbox-toast" data-tone={toast.error ? 'danger' : 'success'}>
      <span role={toast.error ? 'alert' : 'status'}>{toast.message}</span>
      {toast.undo && <button className="button secondary" type="button" onClick={() => {
        const action = toast.undo!;
        setToast(undefined);
        run(async () => {
          await mutate('/mail/messages/' + encodeURIComponent(action.id) + '/undo-move', 'POST', { undo: action.token });
          refresh(); setStatus('Move undone');
        });
      }}>Undo</button>}
      <IconButton label="Dismiss notification" onClick={() => setToast(undefined)}><X /></IconButton>
    </div>}
  </div>;
}
