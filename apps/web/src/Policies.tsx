import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { read, request, type Identity } from './live-api';

type Revision = { version: number; maxRecipients: number; blockedDomains: string[]; createdAt: string | null };
type PolicyView = { current: Revision; history: Revision[] };
const split = (value: string) => value.trim().split(/[,\s]+/).filter(Boolean);

export function Policies({ user }: { user: Identity }) {
  const installation = user.roles.some(({ role, domain }) => !domain && ['owner', 'security_admin'].includes(role));
  const [scope, selectScope] = useState(installation ? 'installation' : user.roles.find(({ role }) => role === 'domain_admin')?.domain ?? '');
  const domains = useQuery({ queryKey: ['admin', 'policy-domains', user.accountId], queryFn: () => read<{ id: string; name: string }[]>('/admin/domains') });
  const path = '/admin/policies/' + encodeURIComponent(scope);
  const query = useQuery({ queryKey: ['admin', 'policy', scope], queryFn: () => request<PolicyView>(path), enabled: Boolean(scope) });
  return <div className="policy-panel">
    <label className="appearance-select">Sending policy scope
      <select value={scope} onChange={(event) => selectScope(event.target.value)}>
        {installation && <option value="installation">Installation</option>}
        {domains.data?.map(({ id, name }) => <option key={id} value={name}>{name}</option>)}
      </select>
    </label>
    {query.data ? <PolicyForm key={scope + ':' + query.data.data.current.version} view={query.data.data} csrf={user.csrf}
      etag={query.data.etag ?? ''} path={path} reload={() => void query.refetch()} />
      : <p role={query.error ? 'alert' : 'status'}>{query.error?.message ?? 'Loading sending policy…'}</p>}
  </div>;
}

function PolicyForm({ view, csrf, etag, path, reload }: {
  view: PolicyView; csrf: string; etag: string; path: string; reload: () => void;
}) {
  const [max, setMax] = useState(String(view.current.maxRecipients));
  const [blocked, setBlocked] = useState(view.current.blockedDomains.join(', '));
  const [recipients, setRecipients] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(preview: boolean, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage(''); setError('');
    const input = { maxRecipients: Number(max), blockedDomains: split(blocked) };
    try {
      if (preview) {
        const { data } = await request<{ allowed: boolean; problem: { message: string } | null }>(path + '/preview', {
          method: 'POST', csrf, body: JSON.stringify({ ...input, recipients: split(recipients) }),
        });
        setMessage(data.problem?.message ?? 'These recipients pass the sending policy.');
      } else {
        await request(path, { method: 'PUT', csrf, headers: { 'If-Match': etag }, body: JSON.stringify({ ...input, reason }) });
        reload();
      }
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="policy-editor">
    <h2>Outbound delivery rules</h2>
    <p>Applies to messages sent through webmail and the Mail API. Domain rules can tighten installation rules.</p>
    <form className="inline-form" onSubmit={(event) => void run(false, event)}>
      <label>Maximum recipients<input value={max} onChange={(event) => setMax(event.target.value)} type="number" min="1" max="50" required /></label>
      <label>Blocked recipient domains<input value={blocked} onChange={(event) => setBlocked(event.target.value)} dir="ltr" maxLength={8200} placeholder="example.com, example.org" /></label>
      <label>Reason for change<input value={reason} onChange={(event) => setReason(event.target.value)} minLength={3} maxLength={500} required /></label>
      <button className="button primary" disabled={busy}>Save revision</button>
    </form>
    <form className="inline-form" onSubmit={(event) => void run(true, event)}>
      <label>Test recipient addresses<input value={recipients} onChange={(event) => setRecipients(event.target.value)} dir="ltr" maxLength={25500} required /></label>
      <button className="button secondary" disabled={busy}>Preview policy</button>
    </form>
    {message && <p role="status">{message}</p>}
    {error && <p className="compose-error" role="alert">{error} <button className="text-link" onClick={reload}>Reload policy</button></p>}
    <details><summary>Revision {view.current.version} and history</summary>
      <ul className="grant-list">
        {view.history.map((revision) => <li key={revision.version}>
          <bdi>{revision.version ? `Revision ${revision.version}` : 'Installation defaults'}</bdi>
          <button className="button secondary" onClick={() => { setMax(String(revision.maxRecipients)); setBlocked(revision.blockedDomains.join(', ')); setReason(''); setMessage('Review the previous values before saving a new revision.'); }}>Load values</button>
        </li>)}
      </ul>
    </details>
  </div>;
}
