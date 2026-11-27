import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { read, request } from './live-api';

const path = '/auth/authenticator';
type Status = { enabled: boolean; available: boolean };
type Setup = { key: string; uri: string; ticket: string };

export function AuthenticatorSettings({ accountId, csrf }: { accountId: string; csrf: string }) {
  const queryKey = ['authenticator-status', accountId];
  const client = useQueryClient();
  const status = useQuery({ queryKey, queryFn: () => read<Status>(path) });
  const [setup, setSetup] = useState<Setup>();
  const [disabling, setDisabling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  return <section className="inline-form settings-card" aria-label="Authenticator app">
    <p>Use an authenticator app to add a six-digit code to mailbox password sign-in. You can turn it on or off at any time.</p>
    {status.isPending && <p role="status">Loading authenticator settings…</p>}
    {status.error && <p role="alert">{status.error.message}</p>}
    {status.data && !status.data.available && <p>This account has no mailbox password to protect.</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {status.data?.available && <>
      <p>Authenticator is <strong>{status.data.enabled ? 'on' : 'off'}</strong>.</p>
      {!setup && !disabling && (status.data.enabled
        ? <button className="button secondary" type="button" onClick={() => {
          setDisabling(true); setError(''); setNotice('');
        }}>Turn off authenticator</button>
        : <button className="button primary" type="button" disabled={busy} onClick={async () => {
          setBusy(true); setError(''); setNotice('');
          try { setSetup((await request<Setup>(path + '/setup', { method: 'POST', csrf })).data); }
          catch (problem) { setError((problem as Error).message); }
          finally { setBusy(false); }
        }}>Set up authenticator</button>)}
      {(setup || disabling) && <form className="inline-form authenticator-form" onSubmit={async (event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        setBusy(true); setError('');
        try {
          const { data } = await request<Status>(setup ? path : path + '/disable', {
            method: setup ? 'PUT' : 'POST', csrf,
            body: JSON.stringify({ password: values.get('password'), code: values.get('code'), ticket: setup?.ticket }),
          });
          client.setQueryData(queryKey, data);
          setSetup(undefined); setDisabling(false);
          setNotice(data.enabled ? 'Authenticator turned on.' : 'Authenticator turned off.');
        } catch (problem) { setError((problem as Error).message); }
        finally { setBusy(false); }
      }}>
        {setup && <>
          <p>Open your authenticator app or add the setup key as a time-based account. This key expires in 10 minutes.</p>
          <a className="button secondary" href={setup.uri}>Open authenticator app</a>
          <label>Setup key<input value={setup.key} dir="ltr" readOnly onFocus={(event) => event.currentTarget.select()} /></label>
        </>}
        <label>Current mailbox password<input type="password" name="password" autoComplete="current-password" required /></label>
        <label>Authenticator code<input name="code" autoComplete="one-time-code" inputMode="numeric" dir="ltr"
          pattern="[0-9]{6}" maxLength={6} required /></label>
        <button className="button primary" disabled={busy}>{setup ? 'Verify and turn on' : 'Confirm turn off'}</button>
        <button className="button secondary" type="button" disabled={busy} onClick={() => {
          setSetup(undefined); setDisabling(false); setError('');
        }}>Cancel</button>
      </form>}
    </>}
  </section>;
}
