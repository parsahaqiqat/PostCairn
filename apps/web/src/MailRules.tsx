import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { request } from './live-api';

type Rule = { field: 'from' | 'subject'; contains: string; folder: string };
type Filters = { enabled: boolean; rules: Rule[]; blocked: boolean };
const path = '/mail/rules';

export function MailRules({ accountId, csrf, folders, onSaved }: {
  accountId: string; csrf: string; folders: { id: string; name: string }[]; onSaved: () => void;
}) {
  const query = useQuery({ queryKey: ['mail-rules', accountId], queryFn: () => request<Filters>(path) });
  if (!query.data) return <p className="inline-form" role={query.error ? 'alert' : 'status'}>{query.error?.message ?? 'Loading mail filters…'}</p>;
  if (query.data.data.blocked) return <p className="inline-form">
    Turn off the automatic reply or the active filter in your other mail app before editing PostCairn filters.
  </p>;
  return <RuleEditor key={query.data.etag} initial={query.data.data} etag={query.data.etag ?? ''}
    csrf={csrf} folders={folders} reload={() => void query.refetch()} onSaved={onSaved} />;
}

function RuleEditor({ initial, etag, csrf, folders, reload, onSaved }: {
  initial: Filters; etag: string; csrf: string; folders: { id: string; name: string }[]; reload: () => void; onSaved: () => void;
}) {
  const [rules, setRules] = useState(initial.rules);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const firstFolder = folders.at(0);
  const update = (index: number, change: Partial<Rule>) => setRules((current) => current.map((rule, position) => position === index ? { ...rule, ...change } : rule));
  return <form className="inline-form" onSubmit={async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await request(path, { method: 'PUT', csrf, headers: { 'If-Match': etag }, body: JSON.stringify({ enabled: enabled && rules.length > 0, rules }) });
      reload();
      onSaved();
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }}>
    <p>Incoming messages go to the folder of the first matching rule.</p>
    <label className="check-option"><input type="checkbox" checked={enabled && rules.length > 0} disabled={!rules.length || busy}
      onChange={(event) => setEnabled(event.target.checked)} /> Apply filters to incoming mail</label>
    {!folders.length && <p>Create a custom folder in Mail before adding a filter.</p>}
    {rules.map((rule, index) => <fieldset className="mail-rule" key={index} disabled={busy}>
      <legend>Rule {index + 1}</legend>
      <label>Match<select value={rule.field} onChange={(event) => update(index, { field: event.target.value === 'from' ? 'from' : 'subject' })}>
        <option value="subject">Subject</option><option value="from">Sender address</option>
      </select></label>
      <label>Contains<input value={rule.contains} maxLength={200} required dir="auto" onChange={(event) => update(index, { contains: event.target.value })} /></label>
      <label>Move to<select value={rule.folder} required onChange={(event) => update(index, { folder: event.target.value })}>
        {!folders.some(({ id }) => id === rule.folder) && <option value={rule.folder}>Folder unavailable</option>}
        {folders.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <button className="button secondary" type="button" onClick={() => setRules((items) => items.filter((_item, position) => position !== index))}>Remove rule</button>
    </fieldset>)}
    {error && <p role="alert">{error} <button className="text-link" type="button" onClick={reload}>Reload filters</button></p>}
    <div className="admin-toolbar">
      <button className="button secondary" type="button" disabled={busy || !firstFolder || rules.length >= 20}
        onClick={() => { if (firstFolder) setRules((items) => [...items, { field: 'subject', contains: '', folder: firstFolder.id }]); }}>Add rule</button>
      <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save filters'}</button>
    </div>
  </form>;
}
