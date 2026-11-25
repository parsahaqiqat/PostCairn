import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { read, request, type Identity } from './live-api';
import { Modal } from './ui';

type Method = 'none' | 'client_secret_basic' | 'client_secret_post';
type Provider = { id: string; label: string; issuer: string; clientId: string; authMethod: Method;
  hasLogo: boolean; callback: string; enabled: boolean; revision: number };
const path = '/admin/sso';

export function SsoSettings({ user }: { user: Identity }) {
  const providers = useQuery({ queryKey: ['admin', 'sso', user.accountId], queryFn: () => read<Provider[]>(path) });
  const [editor, setEditor] = useState<Provider | 'new'>();
  const [remove, setRemove] = useState<Provider>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function removeProvider() {
    if (!remove) return;
    setBusy(true); setError('');
    try {
      await request(path + '/' + remove.id, { method: 'DELETE', csrf: user.csrf, body: JSON.stringify({ revision: remove.revision }) });
      setRemove(undefined);
      setNotice('Provider removed.');
      await providers.refetch();
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="policy-panel">
    <section className="policy-editor">
      <h2>OpenID Connect providers</h2>
      <p>Connect providers such as Google, Microsoft Entra ID, Okta, Keycloak or Authentik. Enabled providers appear on the PostCairn sign-in page.</p>
      <p>Users link their identity to an existing mailbox by signing in to that mailbox once.</p>
      {notice && <p role="status">{notice}</p>}
      <div className="admin-toolbar"><button className="button primary" onClick={() => { setNotice(''); setEditor('new'); }}>Add provider</button></div>
      {providers.error ? <p role="alert">{providers.error.message}</p> : providers.isPending ? <p role="status">Loading providers…</p>
        : !providers.data?.length ? <p>No providers configured.</p> : <ul className="grant-list">
          {providers.data.map((provider) => <li key={provider.id}>
            <div className="storage-task-summary">
              <strong><bdi>{provider.label}</bdi></strong>
              <span>{provider.enabled ? 'Enabled' : 'Disabled'}</span>
              <bdi>{provider.issuer}</bdi>
            </div>
            <div className="admin-toolbar">
              <button className="button secondary" onClick={() => { setNotice(''); setEditor(provider); }}>Edit provider</button>
              <button className="button danger" onClick={() => { setError(''); setRemove(provider); }}>Remove provider</button>
            </div>
          </li>)}
        </ul>}
    </section>
    {editor && <ProviderEditor provider={editor === 'new' ? undefined : editor} csrf={user.csrf} onDismiss={() => setEditor(undefined)}
      onSaved={() => { setEditor(undefined); setNotice('Provider saved.'); void providers.refetch(); }} />}
    {remove && <Modal title="Remove SSO provider" onDismiss={() => { if (!busy) setRemove(undefined); }}>
      <div className="inline-form">
        <p>Remove <bdi>{remove.label}</bdi> and all its mailbox links? Users signed in through it will be signed out.</p>
        {error && <p role="alert">{error}</p>}
        <button className="button danger" disabled={busy} onClick={() => void removeProvider()}>Confirm remove provider</button>
      </div>
    </Modal>}
  </div>;
}

function ProviderEditor({ provider, csrf, onDismiss, onSaved }: {
  provider?: Provider; csrf: string; onDismiss: () => void; onSaved: () => void;
}) {
  const [id, setId] = useState(provider?.id ?? '');
  const [enabled, setEnabled] = useState(provider?.enabled ?? false);
  const [method, setMethod] = useState<Method>(provider?.authMethod ?? 'client_secret_basic');
  const [removeLogo, setRemoveLogo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const callback = provider?.callback ?? (/^[a-z0-9][a-z0-9-]{1,47}$/.test(id) ? window.location.origin + '/api/v1/auth/sso/callback/' + id : '');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    const fields = new FormData(event.currentTarget);
    try {
      const file = fields.get('logo');
      let logo: string | null | undefined = removeLogo ? null : undefined;
      if (file instanceof File && file.size) {
        if (file.size > 64 * 1024) throw new Error('Choose a PNG up to 64 KiB.');
        logo = btoa(Array.from(new Uint8Array(await file.arrayBuffer()), (byte) => String.fromCharCode(byte)).join(''));
      }
      const clientSecret = fields.get('clientSecret');
      const branding = { label: fields.get('label'), enabled, logo, ...(clientSecret ? { clientSecret } : {}) };
      const data = provider ? { ...branding, revision: provider.revision }
        : { ...branding, id, issuer: String(fields.get('issuer')).trim(), clientId: fields.get('clientId'), authMethod: method };
      await request(provider ? path + '/' + provider.id : path, { method: provider ? 'PUT' : 'POST', csrf, body: JSON.stringify(data) });
      onSaved();
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }

  return <Modal title={provider ? 'Edit SSO provider' : 'Add SSO provider'} onDismiss={() => { if (!busy) onDismiss(); }}>
    <form className="inline-form" onSubmit={(event) => void save(event)}>
      <label>Button name<input name="label" defaultValue={provider?.label} maxLength={60} required /></label>
      <label>Provider ID<input value={id} onChange={(event) => { setId(event.target.value); setCopied(false); }}
        placeholder="work-account" pattern="[a-z0-9][a-z0-9\-]{1,47}" maxLength={48} required readOnly={Boolean(provider)} dir="ltr" /></label>
      <label>Redirect URI<input readOnly value={callback} placeholder="Enter a provider ID first" dir="ltr" /></label>
      {callback && <button type="button" className="button secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(callback); setCopied(true); }
        catch { setError('Select and copy the redirect URI from the field.'); }
      }}>{copied ? 'Redirect URI copied' : 'Copy redirect URI'}</button>}
      <label>Issuer URL<input type="url" name="issuer" defaultValue={provider?.issuer} readOnly={Boolean(provider)} maxLength={2048} dir="ltr" required /></label>
      <label>Client ID<input name="clientId" defaultValue={provider?.clientId} readOnly={Boolean(provider)} maxLength={512} dir="ltr" required /></label>
      <label>Client authentication<select value={method} disabled={Boolean(provider)} onChange={(event) => setMethod(event.target.value as Method)}>
        <option value="client_secret_basic">Client secret (HTTP Basic)</option>
        <option value="client_secret_post">Client secret (form body)</option>
        <option value="none">Public client (PKCE only)</option>
      </select></label>
      {method !== 'none' && <label>{provider ? 'New client secret (optional)' : 'Client secret'}
        <input name="clientSecret" type="password" autoComplete="new-password" maxLength={2048} required={!provider} dir="ltr" /></label>}
      <label>Button logo<input name="logo" type="file" accept="image/png" /><small>Optional PNG up to 256 × 256 pixels and 64 KiB.</small></label>
      {provider?.hasLogo && <label className="check-option"><input type="checkbox" checked={removeLogo} onChange={(event) => setRemoveLogo(event.target.checked)} /> Remove current logo</label>}
      <label className="check-option"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Show on sign-in page</label>
      {provider?.enabled && !enabled && <p>Users signed in through this provider will be signed out.</p>}
      {error && <p role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save provider'}</button>
    </form>
  </Modal>;
}
