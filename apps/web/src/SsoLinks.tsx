import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { read, request } from './live-api';

type Link = { id: string; label: string; enabled: boolean };

export function SsoLinks({ accountId, csrf }: { accountId: string; csrf: string }) {
  const path = '/auth/sso/links';
  const links = useQuery({ queryKey: ['sso-links', accountId], queryFn: () => read<Link[]>(path) });
  const [confirm, setConfirm] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  return <div className="inline-form">
    <p>Disconnect a provider to remove its access to this mailbox. You can link it again from the sign-in page.</p>
    {links.isPending && <p role="status">Loading connected sign-ins…</p>}
    {(links.error || error) && <p role="alert">{links.error?.message ?? error}</p>}
    {links.data?.length === 0 && <p>No identities are connected.</p>}
    {!!links.data?.length && <ul className="grant-list">
      {links.data.map(({ id, label, enabled }) => <li key={id}>
        <span><bdi>{label}</bdi>{!enabled && ' · Disabled'}</span>
        {confirm === id ? <button className="button danger" disabled={busy} onClick={async () => {
          setBusy(true); setError('');
          try {
            await request(path + '/' + id, { method: 'DELETE', csrf });
            setConfirm(undefined);
            await links.refetch();
          } catch (problem) { setError((problem as Error).message); }
          finally { setBusy(false); }
        }}>Confirm disconnect</button>
          : <button className="button secondary" onClick={() => setConfirm(id)}>Disconnect</button>}
      </li>)}
    </ul>}
  </div>;
}
