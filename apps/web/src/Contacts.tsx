import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Pencil, Plus, Search, Trash2, UsersRound } from './icons';
import { read, request } from './live-api';
import { IconButton, Modal } from './ui';

type Contact = { id: string; name: string; email: string };
type List = 'personal' | 'directory';
type ContactPage = { entries: Contact[]; more: boolean; writable: boolean };
type Editor = { id?: string; email: string; name: string };

export function Contacts({ csrf, onDismiss, onPick }: {
  csrf?: string; onDismiss: () => void; onPick?: (email: string) => void;
}) {
  const [list, setList] = useState<List>('personal');
  const [offset, setOffset] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [remove, setRemove] = useState<Contact | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ['contacts', list, offset],
    queryFn: () => read<ContactPage>(`/contacts?list=${list}&offset=${offset}`),
  });
  useEffect(() => {
    if (offset > 0 && query.isSuccess && !query.isFetching && query.data.entries.length === 0) {
      setOffset(Math.max(0, offset - 100));
    }
  }, [offset, query.data, query.isSuccess, query.isFetching]);
  const matches = search.trim().toLocaleLowerCase();
  const entries = (query.data?.entries ?? [])
    .filter(({ name, email }) => !matches || (name + ' ' + email).toLocaleLowerCase().includes(matches))
    .sort((left, right) => left.name.localeCompare(right.name));

  function choose(next: List) {
    setList(next); setOffset(0); setSearch(''); setEditor(null); setRemove(null); setError(''); setNotice('');
  }

  async function mutate(method: string, input?: Editor, id?: string) {
    if (busy || !csrf) return;
    setBusy(true);
    setError('');
    try {
      await request(`/contacts/${list}${id ? '/' + encodeURIComponent(id) : ''}`, {
        csrf, method, body: input ? JSON.stringify({ name: input.name, email: input.email }) : undefined,
      });
      setEditor(null);
      setRemove(null);
      await cache.invalidateQueries({ queryKey: ['contacts', list] });
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editor) void mutate(editor.id ? 'PATCH' : 'POST', editor, editor.id);
  }

  async function importFile(file: File) {
    if (busy || !csrf) return;
    setBusy(true); setError(''); setNotice('');
    try {
      if (file.size > 50000) throw new Error('Choose a CSV file smaller than 50 KB.');
      const { data } = await request<{ added: number; skipped: number }>(`/contacts/${list}/import`, {
        csrf, method: 'POST', body: JSON.stringify({ csv: await file.text() }),
      });
      setNotice(`Imported ${data.added} contacts. ${data.skipped} duplicates skipped.`);
      await cache.invalidateQueries({ queryKey: ['contacts', list] });
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }

  const body = <>
    <div role="group" aria-label="Contact list" className="contact-toolbar">
      <button type="button" className="button secondary" aria-pressed={list === 'personal'} disabled={busy} onClick={() => choose('personal')}>Personal</button>
      <button type="button" className="button secondary" aria-pressed={list === 'directory'} disabled={busy} onClick={() => choose('directory')}>Shared directory</button>
      {!onPick && query.data?.writable && <button type="button" className="button secondary add-contact"
        onClick={() => { setRemove(null); setEditor({ name: '', email: '' }); }} disabled={busy}><Plus /> Add contact</button>}
    </div>
    {!onPick && query.data?.writable && <div className="contact-import">
      <label className="button secondary upload-button">Import CSV<input type="file" className="sr-only" aria-label="Import contacts CSV"
        accept=".csv,text/csv" disabled={busy} onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          if (file) void importFile(file);
          input.value = '';
        }} /></label>
      <small>Use Name and Email columns.</small>
    </div>}
    {notice && <p role="status" className="admin-note">{notice}</p>}
    {(error || query.error) && <p role="alert" className="compose-error">{error || query.error?.message}</p>}
    {editor && <form className="inline-form contact-editor" onSubmit={save}>
      <label>Name<input required value={editor.name} maxLength={120} dir="auto" onChange={(event) => setEditor({ ...editor, name: event.target.value })} /></label>
      <label>Email<input required type="email" dir="ltr" value={editor.email} maxLength={254}
        onChange={(event) => setEditor({ ...editor, email: event.target.value })} /></label>
      <div className="contact-toolbar">
        <button className="button primary" disabled={busy}>Save contact</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => setEditor(null)}>Cancel</button>
      </div>
    </form>}
    {remove && <div className="inline-form">
      <p>Remove <bdi>{remove.name}</bdi> from this list?</p>
      <div className="contact-toolbar">
        <button type="button" className="button danger" disabled={busy} onClick={() => void mutate('DELETE', undefined, remove.id)}>Remove contact</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => setRemove(null)}>Cancel</button>
      </div>
    </div>}
    <div className="mail-search contact-search"><Search />
      <input type="search" aria-label="Filter this page" placeholder="Filter contacts" value={search} onChange={(event) => setSearch(event.target.value)} dir="auto" />
    </div>
    {query.isPending ? <p role="status">Loading contacts…</p> : !entries.length ? <div className="empty-state">
      <span className="empty-icon"><UsersRound /></span><p>{matches ? 'No matching contacts' : 'No contacts to display'}</p>
    </div> : (
      <ul className="contact-entries" aria-label={list === 'personal' ? 'Personal contacts' : 'Shared contacts'}>
        {entries.map((contact) => <li key={contact.id}>
          <div className="contact-card"><span className="contact-avatar" aria-hidden="true">{Array.from(contact.name)[0]?.toLocaleUpperCase()}</span>
            <div className="contact-name"><strong dir="auto">{contact.name}</strong><span dir="ltr">{contact.email}</span></div>
          </div>
          {onPick ? <button type="button" className="button secondary" aria-label={`Add ${contact.email}`} onClick={() => onPick(contact.email)}>Add</button>
            : query.data?.writable && <div className="contact-toolbar">
              <IconButton label={`Edit ${contact.name}`} disabled={busy} onClick={() => { setRemove(null); setEditor(contact); }}><Pencil /></IconButton>
              <IconButton label={`Remove ${contact.name}`} disabled={busy} onClick={() => { setEditor(null); setRemove(contact); }}><Trash2 /></IconButton>
            </div>}
        </li>)}
      </ul>
    )}
    {(offset > 0 || query.data?.more) && <div className="contact-toolbar">
      <IconButton label="Previous contacts page" disabled={!offset || busy} onClick={() => setOffset(Math.max(0, offset - 100))}><ChevronLeft /></IconButton>
      <IconButton label="Next contacts page" disabled={!query.data?.more || busy} onClick={() => setOffset(offset + 100)}><ChevronRight /></IconButton>
    </div>}
  </>;

  return onPick ? <section className="contacts-content" aria-label="Pick a contact">
    {body}
    <button type="button" className="button secondary" onClick={onDismiss}>Close contacts</button>
  </section> : <Modal title="Contacts" className="contacts-dialog" onDismiss={onDismiss}>
    <div className="contacts-content">{body}</div>
  </Modal>;
}
