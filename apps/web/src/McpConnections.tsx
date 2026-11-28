import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { read, request, type Identity } from './live-api';
import { fontStack } from '../../../packages/mail-format/fonts.mjs';

const path = '/mcp';
type Permissions = Record<string, string>;
type Grant = { id: string; label: string; scopes: string[]; expiresAt: string };
type Consent = { name: string; redirect: string; username: string };
type Recipient = { email: string; name?: string };
type SendRequest = { to: Recipient[]; cc: Recipient[]; bcc: Recipient[]; subject: string; body: string;
  attachments: { name: string; size: number; inline?: boolean }[]; direction: 'auto' | 'ltr' | 'rtl';
  alignment: 'start' | 'left' | 'right'; font?: string };
type Approval = { id: string; label: string } & (
  { operation: 'send_message'; input: SendRequest }
  | { operation: 'delete_message'; input: { id: string }; preview: { subject: string } }
);
type Change = { status: string; report?: { status?: string; code?: string } };

function PermissionPicker({ labels, scopes, onChange }: { labels: Permissions; scopes: string[]; onChange: (next: string[]) => void }) {
  return <fieldset className="mcp-permission-list">
    <legend>Mailbox permissions</legend>
    {Object.entries(labels).map(([key, label]) => <label className="check-option" key={key}>
      <input type="checkbox" checked={scopes.includes(key)} onChange={(event) =>
        onChange(event.target.checked ? [...scopes, key] : scopes.filter((value) => value !== key))} />
      {label}
    </label>)}
  </fieldset>;
}

export function McpConnections({ user, flow }: { user: Identity; flow?: string }) {
  const settings = useQuery({ queryKey: ['mcp-settings', user.accountId],
    queryFn: () => read<{ enabled: boolean; permissions: Permissions }>(path + '/status') });
  if (settings.error) return <p role="alert">{settings.error.message}</p>;
  if (!settings.data) return <p role="status">Loading AI connections…</p>;
  if (!settings.data.enabled) return <p>AI connections are disabled for this installation.</p>;
  return flow && flow !== 'approvals' ? <Connect user={user} flow={flow} labels={settings.data.permissions} />
    : <Manage user={user} labels={settings.data.permissions} />;
}

function Connect({ user, flow, labels }: { user: Identity; flow: string; labels: Permissions }) {
  const consent = useQuery({ queryKey: ['mcp-consent', user.accountId, flow],
    queryFn: () => read<Consent>(path + '/consent/' + encodeURIComponent(flow)), retry: false });
  const [scopes, setScopes] = useState<string[]>([]);
  const [minutes, setMinutes] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function decide(allow: boolean) {
    setBusy(true); setError('');
    try {
      const { data } = await request<{ redirect: string }>(path + '/consent/' + encodeURIComponent(flow), {
        method: 'POST', csrf: user.csrf, body: JSON.stringify(allow ? { allow, scopes, minutes } : { allow }),
      });
      window.location.assign(data.redirect);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  if (consent.error) return <p role="alert">{consent.error.message}</p>;
  if (!consent.data) return <p role="status">Loading the connection request…</p>;
  return <form className="inline-form settings-card" onSubmit={(event) => { event.preventDefault(); void decide(true); }}>
    <h2>Connect <bdi>{consent.data.name}</bdi></h2>
    <p>Choose which mailbox operations this client can use as <bdi>{consent.data.username}</bdi>. The client may receive and retain data you share.</p>
    <p>Return address <bdi className="mcp-redirect">{consent.data.redirect}</bdi></p>
    <PermissionPicker labels={labels} scopes={scopes} onChange={setScopes} />
    <label>Access expires after<select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
      <option value={30}>30 minutes</option><option value={120}>2 hours</option><option value={720}>12 hours</option>
    </select></label>
    {error && <p role="alert">{error}</p>}
    <div className="mcp-actions">
      <button className="button primary" disabled={busy || !scopes.length}>Allow selected permissions</button>
      <button className="button secondary" type="button" disabled={busy} onClick={() => void decide(false)}>Deny</button>
    </div>
  </form>;
}

function Manage({ user, labels }: { user: Identity; labels: Permissions }) {
  const grants = useQuery({ queryKey: ['mcp-grants', user.accountId], queryFn: () => read<Grant[]>(path + '/grants') });
  const approvals = useQuery({ queryKey: ['mcp-approvals', user.accountId], queryFn: () => read<Approval[]>(path + '/approvals') });
  const [edit, setEdit] = useState<{ id: string; scopes: string[] }>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  async function change(url: string, method: string, message: string, input?: unknown) {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data } = await request<Change>(path + url, { method, csrf: user.csrf,
        body: input === undefined ? undefined : JSON.stringify(input) });
      if (data?.status === 'failed') setError('The mailbox action failed' + (data.report?.code ? ' (' + data.report.code + ')' : '') + '.');
      else if (data?.report?.status === 'submission_unknown') setNotice('Delivery could not be confirmed. Check Sent before trying again.');
      else if (data?.report?.status && data.report.status !== 'submitted') setNotice('Mail submission status: ' + data.report.status);
      else setNotice(message);
      setEdit(undefined);
      await Promise.all([grants.refetch(), approvals.refetch()]);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="mcp-stack">
    {notice && <p role="status">{notice}</p>}
    {(error || grants.error || approvals.error) && <p role="alert">{error || grants.error?.message || approvals.error?.message}</p>}
    <section className="inline-form settings-card">
      <h2>Connected clients</h2>
      <p>Add this URL to your MCP client and sign in to choose its permissions.</p>
      <label>MCP server URL<input readOnly dir="ltr" value={window.location.origin + '/mcp'} onFocus={(event) => event.currentTarget.select()} /></label>
      {grants.isPending && <p role="status">Loading clients…</p>}
      {grants.data?.length === 0 && <p>No active clients.</p>}
      {grants.data?.map((grant) => <article key={grant.id} className="mcp-item">
        <h3><bdi>{grant.label}</bdi></h3>
        <p>Expires {new Date(grant.expiresAt).toLocaleString()}</p>
        {edit?.id === grant.id ? <>
          <PermissionPicker labels={labels} scopes={edit.scopes} onChange={(scopes) => setEdit({ id: grant.id, scopes })} />
          <div className="mcp-actions">
            <button className="button primary" disabled={busy || !edit.scopes.length}
              onClick={() => void change('/grants/' + grant.id, 'PATCH', 'Permissions saved.', { scopes: edit.scopes })}>Save permissions</button>
            <button className="button secondary" disabled={busy} onClick={() => setEdit(undefined)}>Cancel</button>
          </div>
        </> : <>
          <ul>{grant.scopes.map((scope) => <li key={scope}>{labels[scope] ?? scope}</li>)}</ul>
          <div className="mcp-actions">
            <button className="button secondary" disabled={busy} onClick={() => setEdit({ id: grant.id, scopes: grant.scopes })}>Edit permissions</button>
            <button className="button danger" disabled={busy} onClick={() =>
              void change('/grants/' + grant.id, 'DELETE', 'Client disconnected.')}>Disconnect client</button>
          </div>
        </>}
      </article>)}
    </section>

    <section className="inline-form settings-card">
      <h2>Pending approvals</h2>
      <button className="button secondary" disabled={busy || approvals.isFetching} onClick={() => void approvals.refetch()}>Refresh approvals</button>
      {approvals.isPending && <p role="status">Loading approvals…</p>}
      {approvals.data?.length === 0 && <p>No actions awaiting approval.</p>}
      {approvals.data?.map((approval) => <article key={approval.id} className="mcp-item">
        <h3>{approval.operation === 'send_message' ? 'Send email' : 'Permanently delete message'}</h3>
        <p>Requested by <bdi>{approval.label}</bdi></p>
        {approval.operation === 'send_message' ? <SendPreview input={approval.input} />
          : <><p dir="auto">{approval.preview.subject}</p><p>Message ID <bdi>{approval.input.id}</bdi></p></>}
        <div className="mcp-actions">
          <button className={'button ' + (approval.operation === 'send_message' ? 'primary' : 'danger')} disabled={busy} onClick={() =>
            void change('/approvals/' + approval.id, 'POST', 'Action completed.', { approve: true })}>
            {approval.operation === 'send_message' ? 'Approve and send' : 'Approve permanent deletion'}
          </button>
          <button className="button secondary" disabled={busy} onClick={() =>
            void change('/approvals/' + approval.id, 'POST', 'Request rejected.', { approve: false })}>Reject request</button>
        </div>
      </article>)}
    </section>
  </div>;
}

function SendPreview({ input }: { input: SendRequest }) {
  const fields = [['To', input.to], ['Cc', input.cc], ['Bcc', input.bcc]] as const;
  return <>
    <dl className="mcp-message-details">
      {fields.map(([label, addresses]) => <div key={label}><dt>{label}</dt><dd>{addresses.length ? addresses.map((person, index) =>
        <div key={index}>{person.name && <bdi>{person.name} </bdi>}<bdi dir="ltr">{person.email}</bdi></div>) : '—'}</dd></div>)}
      <div><dt>Subject</dt><dd dir="auto">{input.subject || '(No subject)'}</dd></div>
    </dl>
    <pre className="mcp-message-body" dir={input.direction} style={{ textAlign: input.alignment, fontFamily: fontStack(input.font) }}>{input.body}</pre>
    {!!input.attachments.length && <ul>{input.attachments.map(({ name, size, inline }, index) =>
      <li key={index}><bdi>{name}</bdi> · {size} bytes{inline ? ' · Inline image' : ''}</li>)}</ul>}
  </>;
}
