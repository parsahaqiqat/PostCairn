import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Copy, RefreshCw } from './icons';
import { read, request, type Identity } from './live-api';

interface DomainEntry { id: string; name: string }
interface RecordEntry {
  purpose: string; name: string; type: string; value: string | null; priority?: number; note?: string; observed?: string[];
  status: 'planning' | 'configure' | 'matches' | 'missing' | 'different' | 'unavailable';
}
interface DnsPlan { domain: string; mailHost: string; webHost: string; records: RecordEntry[]; mode: 'local' | 'production'; owned: boolean; dnsPresent: boolean }
interface TransportCheck { label: string; status: RecordEntry['status']; detail: string; expiresAt?: string }

const statusLabels: Record<RecordEntry['status'], string> = {
  planning: 'Planned', configure: 'Needs a value', matches: 'Matches', missing: 'Missing', different: 'Different value',
  unavailable: 'Lookup unavailable',
};

export function DnsSetup({ id, user }: { id: string; user: Identity }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const base = '/admin/domains/' + encodeURIComponent(id);
  const domains = useQuery({ queryKey: ['admin', 'dns-domains', user.accountId], queryFn: () => read<DomainEntry[]>('/admin/domains') });
  const plan = useQuery({ queryKey: ['admin', 'dns', id], queryFn: () => read<DnsPlan>(base + '/dns') });
  const transport = useQuery({ queryKey: ['admin', 'transport', id], queryFn: () => read<TransportCheck[]>(base + '/transport'), staleTime: 30000 });
  async function action(operation: 'start' | 'check') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request(base + '/verification/' + operation, { method: 'POST', csrf: user.csrf });
      await plan.refetch();
      setNotice(operation === 'start' ? 'Ownership record added below.' : 'Domain ownership verified.');
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="dns-workspace">
    <header className="admin-heading"><div>
      <a className="page-context text-link" href="/admin/domains"><ArrowLeft /> Domains</a>
      <h1>DNS setup</h1>
    </div>
      {domains.data?.length ? <label className="dns-domain-select">Domain
        <select value={id} onChange={(event) => window.location.assign('/admin/domains/' + encodeURIComponent(event.target.value) + '/dns')}>
          {domains.data.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select>
      </label> : null}
    </header>
    {plan.isPending && <p role="status">Loading DNS records…</p>}
    {(error || plan.error) && <p className="compose-error" role="alert">{error || plan.error?.message}</p>}
    {notice && <p role="status" className="admin-note">{notice}</p>}
    {plan.data && <>
      <p className="dns-instructions">{plan.data.mode === 'local'
        ? 'This is a DNS plan for a public deployment. The loopback installation delivers locally and does not check public DNS.'
        : 'Add these records at your DNS provider. Set reverse DNS at your server provider, then check the results here.'}</p>
      <div className="admin-toolbar">
        <button className="button secondary" disabled={plan.isFetching || transport.isFetching || busy} onClick={() => { setError(''); void plan.refetch(); void transport.refetch(); }}>
          <RefreshCw /> {plan.data.mode === 'local' ? 'Refresh plan' : 'Check DNS and TLS'}
        </button>
        {plan.data.mode === 'production' && <>
          {!plan.data.owned && <button className="button secondary" disabled={busy} onClick={() => void action('start')}>Get ownership record</button>}
          {!plan.data.owned && <button className="button primary" disabled={busy} onClick={() => void action('check')}>Verify ownership</button>}
          {plan.data.owned && <span className="admin-note">Domain ownership verified</span>}
        </>}
      </div>
      <div className="table-scroll" role="region" aria-labelledby="dns-records" tabIndex={0}>
        <table className="dns-table">
          <caption className="sr-only" id="dns-records">DNS records for {plan.data.domain}</caption>
          <thead><tr><th scope="col">Purpose</th><th scope="col">Type</th><th scope="col">Name</th><th scope="col">Value or target</th><th scope="col">Status</th></tr></thead>
          <tbody>{plan.data.records.map((record) => (
            <tr key={[record.name, record.type, record.priority, record.purpose].join(':')}>
              <th scope="row">{record.purpose}</th>
              <td>{record.type}</td>
              <td><bdi>{record.name}</bdi></td>
              <td><div className="dns-value">
                <code dir="ltr">{record.value ?? 'Set value'}</code>
                {record.value && <button className="icon-button" type="button" aria-label={'Copy ' + record.purpose + ' value'} onClick={() => {
                  if (!record.value) return;
                  void navigator.clipboard.writeText(record.value).then(
                    () => { setError(''); setNotice(record.purpose + ' value copied.'); },
                    () => setError('Clipboard access is unavailable. Select the DNS value to copy it.'),
                  );
                }}><Copy /></button>}
              </div>
              {record.priority !== undefined && <span className="dns-hint">Priority {record.priority}</span>}
              {record.note && <span className="dns-hint">{record.note}</span>}
              </td>
              <td><span className="dns-status" data-status={record.status}>{statusLabels[record.status]}</span>
                {record.observed?.length && (record.status === 'different' || record.purpose === 'DMARC') ? <small className="dns-hint" dir="ltr">Found {record.observed.join(' · ')}</small> : null}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <section className="transport-panel" aria-labelledby="transport-heading">
        <h2 id="transport-heading">Mail transport</h2>
        {transport.isPending && <p role="status">Checking listeners…</p>}
        {transport.error && <p role="alert" className="compose-error">{transport.error.message}</p>}
        {transport.data && <ul className="grant-list">
          {transport.data.map(({ label, status, detail, expiresAt }) => <li key={label}>
            <div><strong>{label}</strong><p className="dns-hint">{detail}
              {expiresAt && <> Expires <time dateTime={expiresAt}>{new Date(expiresAt).toLocaleDateString()}</time>.</>}
            </p></div><span className="dns-status" data-status={status}>{status === 'matches' ? 'Available' : statusLabels[status]}</span>
          </li>)}
        </ul>}
        {plan.data.mode === 'production' && <p className="dns-hint">Test delivery from this domain to an external mailbox and check the received authentication results. DNS and TLS checks do not measure sender reputation or inbox placement.</p>}
      </section>
      <p className="dns-hint">Set the primary domain with <code>MAIL_DOMAIN</code> in <code>.env</code> on a fresh installation. Use <strong>Domains → Add domain</strong> to add a domain to this installation.</p>
    </>}
  </div>;
}
