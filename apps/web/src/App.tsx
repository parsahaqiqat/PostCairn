import { useEffect, useRef, useState } from 'react';
import { CircleHelp, Mail, Menu, Pencil, Search, Settings, X } from './icons';
import { Moon, Sun } from 'lucide-react';
import { BrandMark, Wordmark } from './Brand';
import { Compose } from './Compose';
import { MailList, Reader, folders, type MessageAction } from './Mailbox';
import { initialMessages, mailboxOwner, newDraft, type Draft, type Folder, type Message } from './mail';
import { Avatar, IconButton, Modal } from './ui';
import { themeOptions, useAppearance } from './appearance';

function isInFolder(message: Message, folder: Folder) {
  return folder === 'starred' ? message.starred && message.folder !== 'trash' : message.folder === folder;
}

export function App() {
  const [messages, setMessages] = useState(initialMessages);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [composer, setComposer] = useState<Draft | null>(null);
  const [folder, setFolder] = useState<Folder>('inbox');
  const [selectedId, setSelectedId] = useState<string | null>(initialMessages[0]?.id ?? null);
  const [mobileReader, setMobileReader] = useState(false);
  const [mobileFolders, setMobileFolders] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [oldestFirst, setOldestFirst] = useState(false);
  const [search, setSearch] = useState('');
  const [panel, setPanel] = useState<'preferences' | 'help' | null>(null);
  const { theme, setTheme } = useAppearance();
  const [notice, setNotice] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const composeOpen = composer !== null;
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

  useEffect(() => {
    if (panel || composeOpen || mobileFolders) return;
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setMobileReader(false);
        searchInput.current?.focus();
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [composeOpen, mobileFolders, panel]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const query = search.trim().normalize().toLocaleLowerCase();
  const matches = (value: string) => value.normalize().toLocaleLowerCase().includes(query);
  const visibleMessages = messages.filter((message) => isInFolder(message, folder)
    && (filter === 'all' || message.unread)
    && matches([message.sender.name, message.sender.email, message.subject, message.body].join(' ')));
  if (oldestFirst) visibleMessages.reverse();
  const visibleDrafts = drafts.filter((draft) => matches([draft.to, draft.cc, draft.subject, draft.body].join(' ')));
  const selected = messages.find((message) => message.id === selectedId && isInFolder(message, folder));
  const selectedIndex = visibleMessages.findIndex((message) => message.id === selectedId);
  const inboxUnread = messages.filter((message) => message.folder === 'inbox' && message.unread).length;

  function changeFolder(next: Folder) {
    setFolder(next);
    setSelectedId(null);
    setMobileReader(false);
    setMobileFolders(false);
    setFilter('all');
    setSearch('');
  }

  function changeSearch(value: string) {
    setSearch(value);
    setSelectedId(null);
    setMobileReader(false);
  }

  function updateMessage(id: string, change: (message: Message) => Message) {
    setMessages((current) => current.map((message) => message.id === id ? change(message) : message));
  }

  function openMessage(message: Message) {
    setSelectedId(message.id);
    setMobileReader(true);
    if (message.unread) updateMessage(message.id, (current) => ({ ...current, unread: false }));
  }

  function toggleStar(message: Message) {
    updateMessage(message.id, (current) => ({ ...current, starred: !current.starred }));
    if (folder === 'starred' && message.id === selectedId) setMobileReader(false);
  }

  function messageAction(action: MessageAction) {
    if (!selected) return;
    if (action === 'star') {
      toggleStar(selected);
      return;
    }
    if (action === 'junk') return;
    if (action === 'read') {
      updateMessage(selected.id, (message) => ({ ...message, unread: !message.unread }));
      setNotice(selected.unread ? 'Marked as read' : 'Marked as unread');
      return;
    }

    const target = action === 'restore' ? selected.previousFolder ?? 'inbox'
      : action === 'trash' ? 'trash' : selected.folder === 'archive' ? 'inbox' : 'archive';
    const previousFolder = target === 'trash' && selected.folder !== 'trash' ? selected.folder : undefined;
    updateMessage(selected.id, (message) => ({ ...message, folder: target, previousFolder }));
    setNotice(`Moved to ${folders[target].label}`);
    if (folder !== 'starred' || target === 'trash') {
      setSelectedId(null);
      setMobileReader(false);
    }
  }

  function keepDraft(draft: Draft) {
    setDrafts((current) => [draft, ...current.filter(({ id }) => id !== draft.id)]);
    setComposer(null);
    setNotice('Draft saved in this tab');
  }

  const folderLinks = Object.entries(folders).map(([id, { label, icon: Icon }]) => {
    const count = id === 'inbox' ? inboxUnread : id === 'drafts' ? drafts.length : 0;
    return (
      <button key={id} type="button" className="folder-link" aria-current={folder === id ? 'page' : undefined}
        onClick={() => changeFolder(id as Folder)}>
        <Icon /><span>{label}</span>{count > 0 && <span className="folder-count">{count}</span>}
      </button>
    );
  });

  return (
    <div className="workspace" data-mobile-view={mobileReader && selected ? 'reader' : 'list'}>
      <aside className="utility-rail" aria-label="Workspace tools">
        <button className="brand-mark" type="button" aria-label="PostCairn inbox" onClick={() => changeFolder('inbox')}>
          <BrandMark />
        </button>
        <IconButton className="rail-active" label="Mail" onClick={() => changeFolder('inbox')}><Mail /></IconButton>
        <div className="rail-bottom">
          <IconButton label="Preferences" onClick={() => setPanel('preferences')}><Settings /></IconButton>
          <button className="profile-button" type="button" aria-label={`${mailboxOwner.name} preferences`}
            onClick={() => setPanel('preferences')}><Avatar contact={mailboxOwner} /></button>
        </div>
      </aside>

      <aside className="folder-pane">
        <Wordmark />
        <button type="button" className="button primary compose-trigger" onClick={() => setComposer(newDraft())}>
          <Pencil /> Compose
        </button>
        <nav className="folder-nav" aria-label="Mail folders">
          <p>Mailbox</p>
          {folderLinks}
        </nav>
        <div className="preview-status">
          <span aria-hidden="true" />
          <div><strong>Local preview</strong><small>Sample mailbox</small></div>
        </div>
      </aside>

      <main className="main-pane">
        <header className="topbar">
          <IconButton className="mobile-menu" label="Open folders" onClick={() => setMobileFolders(true)}><Menu /></IconButton>
          <button className="mobile-brand" type="button" aria-label="PostCairn home" onClick={() => changeFolder('inbox')}><BrandMark /></button>
          <div className="mail-search" role="search">
            <Search aria-hidden="true" />
            <input ref={searchInput} type="search" aria-label="Search current folder" placeholder="Search mail"
              dir="auto" value={search} onChange={(event) => changeSearch(event.target.value)} />
            {search ? <IconButton label="Clear search" onClick={() => {
              changeSearch('');
              searchInput.current?.focus();
            }}><X /></IconButton> : <kbd>{isMac ? '⌘' : 'Ctrl'} K</kbd>}
          </div>
          <div className="topbar-actions">
            <IconButton className="help-button" label="Help" onClick={() => setPanel('help')}><CircleHelp /></IconButton>
            <IconButton label="Theme preferences" onClick={() => setPanel('preferences')}>
              {theme === 'dark' ? <Moon /> : <Sun />}
            </IconButton>
            <IconButton className="mobile-compose" label="Compose" onClick={() => setComposer(newDraft())}><Pencil /></IconButton>
          </div>
        </header>
        <div className="mail-layout">
          <MailList folder={folder} messages={visibleMessages} drafts={visibleDrafts} selectedId={selectedId}
            filter={filter} search={query} oldestFirst={oldestFirst} onSort={() => setOldestFirst((current) => !current)}
            onFilter={(next) => {
              if (next === filter) return;
              setFilter(next);
              setSelectedId(null);
            }} onOpen={openMessage} onStar={toggleStar} onDraft={setComposer} />
          <Reader message={selected} index={selectedIndex} total={visibleMessages.length}
            onStep={(step) => {
              const next = visibleMessages[selectedIndex + step];
              if (next) openMessage(next);
            }} onAction={messageAction} onCompose={(action) => setComposer(newDraft(selected, action))}
            onBack={() => setMobileReader(false)} />
        </div>
      </main>

      {mobileFolders && (
        <Modal title="Mail folders" className="folder-drawer" onDismiss={() => setMobileFolders(false)}>
          <nav className="folder-nav" aria-label="Mail folders">{folderLinks}</nav>
          <div className="preview-status"><span aria-hidden="true" /><div><strong>Local preview</strong><small>Sample mailbox</small></div></div>
        </Modal>
      )}

      {panel === 'preferences' && (
        <Modal title="Preferences" onDismiss={() => setPanel(null)}>
          <div className="preferences">
            <Avatar contact={mailboxOwner} />
            <div><strong>{mailboxOwner.name}</strong><small>{mailboxOwner.email}</small></div>
          </div>
          <fieldset className="theme-options">
            <legend>Appearance</legend>
            {themeOptions.map(({ value, label }) => (
              <label key={value}><input type="radio" name="theme" checked={theme === value}
                onChange={() => setTheme(value)} /> {label}</label>
            ))}
          </fieldset>
        </Modal>
      )}

      {panel === 'help' && (
        <Modal title="Webmail help" onDismiss={() => setPanel(null)}>
          <div className="help-content">
            <p><kbd>{isMac ? '⌘' : 'Ctrl'} K</kbd> Focus search in the current folder.</p>
            <p>Use Direction and Align in the composer to set how Persian and English text appears.</p>
            <p>Drafts stay in this tab until refresh. Download a draft as an email file to keep a copy.</p>
          </div>
        </Modal>
      )}

      {composer && (
        <Compose key={composer.id} draft={composer} isSaved={drafts.some(({ id }) => id === composer.id)}
          onSave={keepDraft}
          onClose={(draft) => {
            if (draft.to.trim() || draft.cc.trim() || draft.bcc.trim() || draft.subject.trim() || draft.body.trim()
              || drafts.some(({ id }) => id === draft.id)) keepDraft(draft);
            else setComposer(null);
          }}
          onDiscard={(id) => {
            setDrafts((current) => current.filter((draft) => draft.id !== id));
            setComposer(null);
            setNotice('Draft discarded');
          }} />
      )}
      <div className={notice ? 'toast' : 'sr-only'} role="status">{notice}</div>
    </div>
  );
}
