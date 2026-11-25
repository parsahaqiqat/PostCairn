import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, Copy, RefreshCw } from './icons';
import { read, request, type Identity } from './live-api';

interface DomainEntry { id: string; name: string }
interface RecordEntry {
  purpose: string; name: string; type: string; value: string | null; priority?: number; note?: string; observed?: string[];
  status: 'planning' | 'configure' | 'matches' | 'missing' | 'different' | 'review' | 'unavailable';
}
interface DnsPlan { domain: string; mailHost: string; webHost: string; records: RecordEntry[]; mode: 'local' | 'production'; owned: boolean; dnsPresent: boolean }
interface TransportCheck { label: string; status: RecordEntry['status']; detail: string; expiresAt?: string }

const statusLabels: Record<RecordEntry['status'], string> = {
  planning: 'Planned', configure: 'Needs a value', matches: 'Matches', missing: 'Missing', different: 'Different value',
  review: 'Review', unavailable: 'Lookup unavailable',
};
const trail = [
  { name: 'Server address', match: /address/i },
  { name: 'Domain ownership', match: /ownership/i },
  { name: 'Incoming mail', match: /incoming/i },
  { name: 'SPF', match: /\bSPF\b/i },
  { name: 'DKIM', match: /\bDKIM\b/i },
  { name: 'DMARC', match: /\bDMARC\b/i },
  { name: 'Reverse DNS', match: /reverse DNS/i },
];

export function DnsSetup({ id, user }: { id: string; user: Identity }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const base = '/admin/domains/' + encodeURIComponent(id);
  const domains = useQuery({ queryKey: ['admin', 'dns-domains', user.accountId], queryFn: () => read<DomainEntry[]>('/admin/domains') });
  const plan = useQuery({ queryKey: ['admin', 'dns', id], queryFn: () => read<DnsPlan>(base + '/dns') });
  const transport = useQuery({ queryKey: ['admin', 'transport', id], queryFn: () => read<TransportCheck[]>(base + '/transport'), staleTime: 30000 });
  const milestones = trail.map(({ name, match }) => {
    const relevant = plan.data?.records.filter(({ purpose }) => match.test(purpose)) ?? [];
    const first = plan.data?.records.findIndex(({ purpose }) => match.test(purpose)) ?? -1;
    const done = name === 'Domain ownership' && plan.data?.owned || relevant.length > 0 && relevant.every(({ status }) => status === 'matches');
    return { name, first, done };
  });
  const next = plan.data?.mode === 'production' ? milestones.findIndex(({ done }) => !done) : -1;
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
        ? 'This local installation delivers to local domains. Use the illustrative DNS plan below to prepare a public installation with your own domain.'
        : 'Use this plan to publish and check the records for your sending domain.'}</p>
      <section className="dns-guide" aria-labelledby="dns-steps">
        <h2 id="dns-steps">Set up your DNS records</h2>
        <ol className="dns-trail" aria-label="DNS setup progress">
          {milestones.map(({ name, done, first }, index) => <li key={name}>
            <a href={first >= 0 ? '#dns-record-' + first : '#dns-ownership'} aria-current={index === next ? 'step' : undefined}
              data-progress={done ? 'complete' : index === next ? 'next' : 'pending'}>
              <span className="trail-stone" aria-hidden="true">{done ? <Check size={14} /> : index + 1}</span>
              <span>{name}</span><small>{done ? 'Matches' : index === next ? 'Next' : plan.data?.mode === 'local' ? 'Planned' : ''}</small>
            </a>
          </li>)}
        </ol>
        <details className="dns-instructions"><summary>How to publish and verify your records</summary><ol>
          <li>For a public installation, publish the address records for <bdi>{plan.data.mailHost}</bdi> and <bdi>{plan.data.webHost}</bdi>.</li>
          <li>Use <strong>Get ownership record</strong> in public mode, add the TXT record, and select <strong>Verify ownership</strong> once it appears in public DNS.</li>
          <li>Publish the MX and authentication records in the zones for the listed names. Some DNS providers append the zone to the Name field. For those providers, use <code>@</code> for the zone itself and only the part before the zone for other records.</li>
          <li>Set reverse DNS at the provider that assigned your outbound IP. The PTR should point to the mail hostname, whose A or AAAA record should point back to that IP.</li>
          <li>After the DNS changes propagate, select <strong>Check DNS and TLS</strong> in public mode.</li>
        </ol></details>
      </section>
      <div className="admin-toolbar" id="dns-ownership">
        <button className="button secondary" disabled={plan.isFetching || transport.isFetching || busy} onClick={() => { setError(''); void plan.refetch(); void transport.refetch(); }}>
          <RefreshCw /> {plan.data.mode === 'local' ? 'Refresh plan' : 'Check DNS and TLS'}
        </button>
        {plan.data.mode === 'production' && <>
          {!plan.data.owned && <button className="button secondary" disabled={busy} onClick={() => void action('start')}>Get ownership record</button>}
          {!plan.data.owned && <button className="button primary" disabled={busy} onClick={() => void action('check')}>Verify ownership</button>}
          {plan.data.owned && <span className="admin-note">Domain ownership verified</span>}
        </>}
      </div>
      {plan.data.mode === 'production' && <p className="dns-hint" role="status">{plan.data.dnsPresent
        ? 'All listed DNS records passed the published-record checks.'
        : 'Review any rows marked Missing, Different value, Needs a value, Review, or Lookup unavailable.'}</p>}
      <div className="table-scroll" role="region" aria-labelledby="dns-records" tabIndex={0}>
        <table className="dns-table">
          <caption className="sr-only" id="dns-records">DNS records for {plan.data.domain}</caption>
          <thead><tr><th scope="col">Purpose</th><th scope="col">Type</th><th scope="col">Name</th><th scope="col">Value or target</th><th scope="col">Status</th></tr></thead>
          <tbody>{plan.data.records.map((record, index) => (
            <tr id={'dns-record-' + index} key={[record.name, record.type, record.priority, record.purpose].join(':')}>
              <th scope="row">{record.purpose}</th>
              <td>{record.type}</td>
              <td><bdi>{record.name}</bdi></td>
              <td><div className="dns-value">
                {record.value ? <code dir="ltr">{record.value}</code> : <span className="dns-hint">Set value</span>}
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
                {record.observed?.length && (record.status === 'different' || record.status === 'review' || record.purpose === 'DMARC') ? <small className="dns-hint" dir="ltr">Found {record.observed.join(' · ')}</small> : null}
                {record.status === 'review' && record.purpose.includes('SPF') && <small className="dns-hint">Confirm that this policy authorizes the actual outbound IPs.</small>}
              </td>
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
      </section>
      <section className="dns-guide" aria-labelledby="dns-delivery">
        <h2 id="dns-delivery">Verify delivery before sending to users</h2>
        <ol>
          <li>From the public installation, send a small test from this domain to Gmail and Yahoo inboxes you control. Check the original headers for <code>spf=pass</code>, <code>dkim=pass</code>, and <code>dmarc=pass</code>. DMARC requires the visible From domain to align with the domain that passed SPF or DKIM.</li>
          <li>Check the received message for SMTP TLS and confirm that the receiving provider saw the expected outbound IP. The transport probes above check the local listeners.</li>
          <li>Check inbox and spam placement separately. Send to people who expect your mail and monitor bounces and complaints. Bulk marketing and subscribed mail have additional requirements for one-click unsubscribe and complaint rates.</li>
        </ol>
        <p className="dns-hint">Receiving providers decide inbox placement. <a className="text-link" href="https://support.google.com/a/answer/81126">Gmail sender guidelines</a> · <a className="text-link" href="https://senders.yahooinc.com/best-practices/">Yahoo sender requirements</a></p>
      </section>
      <p className="dns-hint">Set the primary domain with <code>MAIL_DOMAIN</code> in <code>.env</code> on a fresh installation. Use <strong>Domains → Add domain</strong> to add a domain to this installation.</p>
    </>}
  </div>;
}
