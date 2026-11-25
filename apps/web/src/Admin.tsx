import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Api, ArrowLeft, Audit, Dashboard, Globe, KeyRound, Mail, Mailboxes, Menu, Policy, Queue, Shield, SingleSignOn, Storage, TemplateIcon, UsersRound } from './icons';
import { AuthLayout, BrandMark, Wordmark } from './Brand';
import { AppearanceSelect, type useAppearance } from './appearance';
import { read, request, type Identity } from './live-api';
import { Modal } from './ui';
import { DnsSetup } from './DnsSetup';
import { Policies } from './Policies';
import { Templates } from './Templates';
import { StorageRules } from './StorageRules';
import { SsoSettings } from './SsoSettings';

type Row = Record<string, unknown>;
type RevealedKey = { secret: string; sender: string; minute_quota: number; day_quota: number; expires_at: string };
const roleLabels = { security_admin: 'Security administrator', domain_admin: 'Domain administrator',
  mail_operator: 'Mail operator', compliance_reviewer: 'Compliance reviewer' };
type Grant = { role: keyof typeof roleLabels; domain: string };
type Area = 'overview' | 'domains' | 'users' | 'storage-rules' | 'sso' | 'api-keys' | 'mail-queue' | 'send-jobs' | 'policies' | 'templates' | 'audit';
const areas: { id: Area; label: string; profile: string[] }[] = [
  { id: 'overview', label: 'Overview', profile: ['owner'] },
  { id: 'domains', label: 'Domains', profile: ['owner', 'security_admin', 'domain_admin'] },
  { id: 'users', label: 'Mailboxes', profile: ['owner', 'security_admin', 'domain_admin'] },
  { id: 'storage-rules', label: 'Storage rules', profile: ['owner', 'security_admin', 'domain_admin'] },
  { id: 'sso', label: 'Single sign-on', profile: ['owner'] },
  { id: 'api-keys', label: 'API keys', profile: ['owner'] },
  { id: 'mail-queue', label: 'SMTP delivery queue', profile: ['owner', 'security_admin', 'mail_operator'] },
  { id: 'send-jobs', label: 'API submissions', profile: ['owner'] },
  { id: 'policies', label: 'Sending policies', profile: ['owner', 'security_admin', 'domain_admin'] },
  { id: 'templates', label: 'Message templates', profile: ['owner', 'security_admin', 'domain_admin'] },
  { id: 'audit', label: 'Audit log', profile: ['owner', 'security_admin', 'compliance_reviewer'] },
];
const areaIcons = { overview: Dashboard, domains: Globe, users: Mailboxes, 'api-keys': KeyRound,
  'storage-rules': Storage, sso: SingleSignOn, 'mail-queue': Queue, 'send-jobs': Api, policies: Policy, templates: TemplateIcon, audit: Audit };
const adminPath = (area: Area) => area === 'overview' ? '/admin' : area === 'mail-queue' ? '/admin/operations/mail-queue' : '/admin/' + area;
const value = (row: Row, key: string) => typeof row[key] === 'string' ? row[key] as string : '';
const show = (value: unknown) => value === null || value === undefined || value === '' ? '—'
  : typeof value === 'object' ? JSON.stringify(value) : String(value);
const jobLabels: Record<string, string> = { accepted: 'Accepted', processing: 'Processing', submitted: 'Submitted',
  cancelled: 'Cancelled', failed: 'Failed', submission_unknown: 'Confirmation pending' };
function tableValue(key: string, value: unknown) {
  if (['createdAt', 'nextRetry', 'last_used_at', 'expires_at', 'revoked_at', 'updated_at', 'time'].includes(key) && typeof value === 'string') {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return <time dateTime={value}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)}</time>;
  }
  return show(value);
}
const deliveryState: Record<string, string> = { Scheduled: 'Scheduled', Completed: 'Accepted by server', TemporaryFailure: 'Deferred', PermanentFailure: 'Delivery ended' };

function formatStorage(bytes: unknown) {
  if (typeof bytes !== 'number') return '—';
  if (bytes >= 1024 ** 3) return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bytes / 1024 ** 3)} GiB`;
  if (bytes >= 1024 ** 2) return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bytes / 1024 ** 2)} MiB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KiB`;
  return `${bytes} B`;
}
const mailboxLimit = (row: Row) => (row.quotas as { maxDiskQuota?: number } | undefined)?.maxDiskQuota ?? 0;

function Table({ columns, rows, actions, cell }: { columns: [key: string, label: string][]; rows: Row[]; actions?: (row: Row) => ReactNode;
  cell?: (row: Row, key: string) => ReactNode }) {
  if (!rows.length) return <p className="admin-empty">No records to display.</p>;
  return <div className="table-scroll" role="region" aria-labelledby="admin-heading" tabIndex={0}><table>
    <thead><tr>{columns.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}{actions && <th scope="col">Actions</th>}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={value(row, 'id') || index}>
      {columns.map(([key]) => <td key={key}>{cell?.(row, key) ?? <bdi>{tableValue(key, row[key])}</bdi>}</td>)}
      {actions && <td>{actions(row)}</td>}
    </tr>)}</tbody>
  </table></div>;
}

export function Admin({ user, appearance }: { user: Identity; appearance: ReturnType<typeof useAppearance> }) {
  const allowed = areas.filter(({ profile }) => user.roles.some(({ role }) => profile.includes(role)));
  const [area, setArea] = useState<Area>(() => {
    const path = window.location.pathname;
    const requested = path.startsWith('/admin/domains/') ? 'domains' : areas.find(({ id }) => adminPath(id) === path)?.id;
    return allowed.find(({ id }) => id === requested)?.id ?? allowed[0]?.id ?? 'overview';
  });
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState(0);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [modal, setModal] = useState<'domain' | 'user' | 'key' | 'quota' | 'password' | 'aliases' | 'roles' | null>(null);
  const [mailbox, setMailbox] = useState<Row | null>(null);
  const [role, setRole] = useState<Grant['role']>('domain_admin');
  const [saving, setSaving] = useState(false);
  const [queueItem, setQueueItem] = useState<{ row: Row; etag: string } | null>(null);
  const dnsId = /^\/admin\/domains\/([\w-]+)\/dns$/.exec(window.location.pathname)?.[1];
  const [revealed, setRevealed] = useState<RevealedKey>();
  const [reason, setReason] = useState('');
  const [retryDate, setRetryDate] = useState('');
  const [change, setChange] = useState<{ path: string; title: string; etag?: string; at?: string; rotate?: boolean;
    mailboxAccess?: { address: string; suspend: boolean } } | null>(null);
  const client = useQueryClient();
  const scopedDomain = user.roles.find(({ role }) => role === 'mail_operator')?.domain;
  const owner = user.roles.some(({ role }) => role === 'owner');
  const security = owner || user.roles.some(({ role }) => role === 'security_admin');
  const queueSearch = new URLSearchParams({ position: String(position) });
  if (query) queueSearch.set('q', query);
  if (!security && scopedDomain) queueSearch.set('domain', scopedDomain);
  const queryPath = area === 'mail-queue' ? '?' + queueSearch : area === 'send-jobs' ? '?position=' + position : '';

  const sectionLoadsData = area === 'policies' || area === 'templates' || area === 'storage-rules' || area === 'sso';
  const result = useQuery({ queryKey: ['admin', area, queryPath], queryFn: () => read<Row | Row[]>('/admin/' + area + queryPath),
    enabled: !dnsId && !sectionLoadsData && allowed.some(({ id }) => id === area) });
  const domains = useQuery({ queryKey: ['admin', 'domains', ''], queryFn: () => read<Row[]>('/admin/domains'), enabled: modal === 'user' || modal === 'roles' });
  const accountPath = '/admin/users/' + (mailbox ? value(mailbox, 'id') : '');
  const grants = useQuery({ queryKey: ['admin', accountPath, 'roles'], queryFn: () => read<Grant[]>(accountPath + '/roles'), enabled: modal === 'roles' && Boolean(mailbox) });
  const aliases = useQuery({ queryKey: ['admin', accountPath, 'aliases'], queryFn: () => read<{ name: string; enable: boolean }[]>(accountPath + '/aliases'), enabled: modal === 'aliases' && Boolean(mailbox) });
  const data = result.data;
  const rows = Array.isArray(data) ? data : [];
  const queued = (data && !Array.isArray(data) && Array.isArray(data.messages) ? data.messages : []) as Row[];

  function reset(id: Area) {
    setArea(id); setQuery(''); setPosition(0); setError(''); setNote(''); setSectionsOpen(false);
    window.history.replaceState(null, '', adminPath(id));
    if (sectionsOpen) requestAnimationFrame(() => headingRef.current?.focus());
  }
  function run(action: () => Promise<void>) {
    setError('');
    void action().catch((problem: Error) => setError(problem.message));
  }
  async function changeRecord<T>(path: string, input: unknown, method = 'POST', etag?: string) {
    const response = await request<T>(path, { method, csrf: user.csrf, body: JSON.stringify(input), headers: etag ? { 'If-Match': etag } : {} });
    void client.invalidateQueries({ queryKey: ['admin'] });
    return response.data;
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const quotaBytes = fields.quota ? Number(fields.quota) * 1024 ** 2 : null;
    setSaving(true);
    run(async () => {
      try {
        if (modal === 'key') {
          const list = (input: FormDataEntryValue | undefined) => String(input ?? '').split(/[,\s]+/).filter(Boolean);
          const key = await changeRecord<RevealedKey>('/admin/api-keys', {
            label: fields.label, minutes: Number(fields.minutes), daily: Number(fields.daily), days: Number(fields.days),
            allowedNetworks: list(fields.networks), recipientDomains: list(fields.recipients),
          });
          setRevealed(key);
        } else if (modal === 'domain') {
          const domain = await changeRecord<{ id: string }>('/admin/domains', fields);
          window.location.assign('/admin/domains/' + encodeURIComponent(domain.id) + '/dns');
          return;
        } else if (modal === 'user') {
          const { quota: _quota, temporary: _temporary, ...input } = fields;
          await changeRecord('/admin/users', { ...input, quotaBytes, temporary: fields.temporary === 'on' });
        } else if (mailbox && modal === 'quota') {
          await changeRecord('/admin/users/' + value(mailbox, 'id') + '/quota', { quotaBytes }, 'PATCH');
        } else if (mailbox && modal === 'password') {
          await changeRecord('/admin/users/' + value(mailbox, 'id') + '/password',
            { password: fields.password, temporary: fields.temporary === 'on' });
        } else if (mailbox && modal === 'aliases') {
          const names = String(fields.aliases ?? '').split(/[,\s]+/).filter(Boolean);
          await changeRecord(accountPath + '/aliases', { names }, 'PUT');
        } else if (mailbox && modal === 'roles') {
          await changeRecord(accountPath + '/roles', { role, domain: fields.scope ?? '' });
          return;
        }
        setModal(null);
        setMailbox(null);
        setNote(modal === 'password' ? 'Password reset. Previous sessions have been signed out.' : 'Saved');
      } finally {
        setSaving(false);
      }
    });
  }
  function requestQueueChange(path: string, title: string, etag?: string, at?: string) {
    setChange({ path, title, etag, at }); setReason('');
  }

  if (!allowed.length) return <AuthLayout home="/" title="Administration" appearance={appearance} subtitle="Your account has no administrative permissions.">
    <a className="button secondary" href="/"><ArrowLeft /> Return to mail</a>
  </AuthLayout>;
  const heading = areas.find(({ id }) => id === area)?.label;

  return <main className="admin-workspace">
    <aside className="utility-rail admin-rail" aria-label="Workspace tools">
      <a className="brand-mark" href="/" aria-label="PostCairn"><BrandMark /></a>
      <a className="icon-button" href="/" aria-label="Mail"><Mail /></a>
      <a className="icon-button rail-active" href="/admin" aria-label="Administration" aria-current="page"><Shield /></a>
    </aside>
    <aside className="admin-nav">
      <div className="admin-nav-header">
        <Wordmark href="/" />
        <button className="button secondary admin-sections-toggle" type="button" aria-expanded={sectionsOpen}
          aria-controls="admin-sections" onClick={() => setSectionsOpen(!sectionsOpen)}><Menu /> Sections</button>
      </div>
      <div className="admin-sections" id="admin-sections" data-expanded={sectionsOpen}>
        <a className="folder-link" href="/"><ArrowLeft /><span>Back to mail</span></a>
        <nav className="folder-nav" aria-label="Administration">
          {allowed.map(({ id, label }) => {
            const Icon = areaIcons[id];
            return <button key={id} className="folder-link" aria-current={id === area ? 'page' : undefined}
              onClick={() => { if (dnsId) window.location.assign(adminPath(id)); else reset(id); }}><Icon /><span>{label}</span></button>;
          })}
        </nav>
        <AppearanceSelect {...appearance} />
      </div>
    </aside>
    {dnsId ? <section className="admin-content"><DnsSetup id={dnsId} user={user} /></section> : <section className="admin-content">
      <header className="admin-heading"><div><p className="page-context">Administration</p><h1 id="admin-heading" ref={headingRef} tabIndex={-1}>{heading}</h1></div><span className="account-label" dir="ltr"><UsersRound />{user.username}</span></header>
      {note && <p role="status" className="admin-note">{note}</p>}
      {(error || result.error) && <p role="alert" className="compose-error">{error || result.error?.message}</p>}
      {!sectionLoadsData && result.isPending && <p role="status">Loading…</p>}
      {area === 'policies' && <Policies user={user} />}
      {area === 'templates' && <Templates user={user} />}
      {area === 'storage-rules' && <StorageRules user={user} />}
      {area === 'sso' && <SsoSettings user={user} />}
      {area === 'overview' && data && !Array.isArray(data) && <div className="overview-cards">
        <article><Shield /><h2>Infrastructure readiness</h2><p className="status-pill"
          data-tone={data.readiness === 'locally_operational' ? 'success' : 'warning'}>{data.readiness === 'locally_operational' ? 'Locally operational' : data.readiness === 'transport_action_required' ? 'Transport action required' : 'DNS action required'}</p></article>
        <article><Mail /><h2>SMTP delivery queue</h2><p>{typeof data.delivery === 'number' ? `${data.delivery} queued` : 'Queue unavailable'}</p>
          <button className="button secondary" onClick={() => reset('mail-queue')}>View queue</button></article>
        <article><KeyRound /><h2>API submissions</h2><p>{Array.isArray(data.submissions) && data.submissions.length
          ? data.submissions.map((item: Row) => `${show(item.status)} ${show(item.total)}`).join(' · ') : '0'}</p></article>
      </div>}
      {area === 'domains' && <>
        {owner && <button className="button primary" onClick={() => setModal('domain')}>Add domain</button>}
        <Table rows={rows} columns={[[ 'name', 'Domain' ], [ 'description', 'Description' ]]} actions={(row) =>
          <a className="button secondary" href={'/admin/domains/' + encodeURIComponent(value(row, 'id')) + '/dns'}>DNS setup</a>} />
      </>}
      {area === 'users' && <>
        <div className="admin-toolbar">
          <button className="button primary" onClick={() => { setError(''); setModal('user'); }}>Create mailbox</button>
          <button className="button secondary" onClick={() => reset('storage-rules')}>Schedule mailbox changes</button>
        </div>
        <Table rows={rows} columns={[[ 'name', 'Mailbox' ], [ 'domain', 'Domain' ], [ 'storage', 'Storage used' ], [ 'quota', 'Storage limit' ], ['access', 'Status']]}
          cell={(row, key) => {
            const quota = mailboxLimit(row);
            if (key === 'quota') return quota ? formatStorage(quota) : 'Server default';
            if (key === 'storage') return <div className="mailbox-storage"><span>{formatStorage(row.usedDiskQuota)}</span>
              {quota > 0 && typeof row.usedDiskQuota === 'number' && <meter aria-label="Quota used" min={0} max={quota}
                high={quota * .9} optimum={0} value={Math.min(row.usedDiskQuota, quota)} />}</div>;
            if (key === 'access') {
              const disabled = (row.permissions as { disabledPermissions?: Record<string, boolean> } | undefined)?.disabledPermissions?.authenticate;
              const status = disabled ? 'Suspended' : row.passwordChange === 'required' ? 'Password change required'
                : row.passwordChange === 'pending' ? 'Password reset pending' : 'Active';
              return <span className="status-pill" data-tone={status === 'Active' ? 'success' : 'warning'}>{status}</span>;
            }
          }} actions={(row) => {
          const managed = Boolean(row.systemAccount);
          const service = managed && ['notifications', 'postcairn-manager'].includes(value(row, 'name'));
          const disabled = (row.permissions as { disabledPermissions?: Record<string, boolean> } | undefined)?.disabledPermissions?.authenticate;
          if (service || managed && !owner) return <span className="dns-hint">Managed mailbox</span>;
          return <details className="mailbox-actions"><summary>Mailbox actions</summary><div className="admin-toolbar">
            {!service && (!managed || owner) && <button className="button secondary" onClick={() => {
              setError(''); setMailbox(row); setModal('quota');
            }}>Edit quota</button>}
            {!managed && <>
              <button className="button secondary" onClick={() => { setError(''); setMailbox(row); setModal('password'); }}>Reset password</button>
              <button className="button secondary" onClick={() => { setError(''); setMailbox(row); setModal('aliases'); }}>Edit aliases</button>
              {owner && <button className="button secondary" onClick={() => { setError(''); setMailbox(row); setRole('domain_admin'); setModal('roles'); }}>Manage roles</button>}
              <button className="button secondary" onClick={() => {
                setError(''); setReason('');
                setChange({ path: '/admin/users/' + value(row, 'id'), title: disabled ? 'Restore mailbox access' : 'Suspend mailbox access',
                  mailboxAccess: { address: `${value(row, 'name')}@${value(row, 'domain')}`, suspend: !disabled } });
              }}>{disabled ? 'Restore access' : 'Suspend access'}</button>
            </>}
            {managed && <span className="dns-hint">Managed mailbox</span>}
          </div></details>;
        }} />
      </>}
      {area === 'api-keys' && <>
        <div className="admin-toolbar">
          <button className="button primary" onClick={() => setModal('key')}>Issue API key</button>
          <a className="button secondary" href="/api/v1/openapi.json" target="_blank" rel="noopener">OpenAPI specification</a>
        </div>
        <Table rows={rows} columns={[[ 'label', 'Label' ], [ 'sender', 'Authorized sender' ], ['allowed_networks', 'Networks'],
          ['recipient_domains', 'Recipient domains'], ['last_used_at', 'Last used'], [ 'expires_at', 'Expires' ], [ 'revoked_at', 'Revoked' ]]} actions={(row) =>
          !row.revoked_at && <div className="admin-toolbar">
            <button className="button secondary" onClick={() => { setReason(''); setChange({ path: '/admin/api-keys/' + value(row, 'id') + '/rotate', title: 'Rotate API key', rotate: true }); }}>Rotate</button>
            <button className="button danger" onClick={() => requestQueueChange('/admin/api-keys/' + value(row, 'id') + '/revoke', 'Revoke API key')}>Revoke</button>
          </div>} />
      </>}
      {area === 'mail-queue' && <>
        <div className="admin-toolbar">
          <input type="search" aria-label="Search queue by sender or recipient" placeholder="Sender or recipient"
            value={query} onChange={(event) => { setQuery(event.target.value); setPosition(0); }} />
          {security && <>
            <button className="button secondary" onClick={() => requestQueueChange('/admin/mail-queue/pause', 'Pause SMTP delivery')}>Pause delivery</button>
            <button className="button secondary" onClick={() => requestQueueChange('/admin/mail-queue/resume', 'Resume SMTP delivery')}>Resume delivery</button>
          </>}
        </div>
        <Table rows={queued} columns={[[ 'id', 'Queue ID' ], [ 'returnPath', 'Envelope sender' ], [ 'createdAt', 'Queued at' ], [ 'nextRetry', 'Next retry' ]]} actions={(row) =>
          <button className="button secondary" onClick={() => run(async () => {
            const item = await request<Row>('/admin/mail-queue/' + value(row, 'id'));
            if (item.etag) setQueueItem({ row: item.data, etag: item.etag });
          })}>Inspect</button>} />
      </>}
      {area === 'send-jobs' && <Table rows={rows.map((row) => ({ ...row, status: jobLabels[value(row, 'status')] ?? row.status }))}
        columns={[[ 'id', 'Job ID' ], [ 'status', 'Status' ], [ 'recipient_count', 'Recipients' ], [ 'updated_at', 'Updated' ], [ 'failure_code', 'Failure' ]]} />}
      {area === 'audit' && <Table rows={rows.map((row) => ({ ...row, reason: (row.metadata as Row | undefined)?.reason }))}
        columns={[[ 'time', 'Time' ], [ 'actor', 'Actor' ], [ 'action', 'Action' ], [ 'target', 'Target' ], [ 'outcome', 'Outcome' ], [ 'reason', 'Reason' ]]} />}
      {(area === 'mail-queue' || area === 'send-jobs') && <div className="admin-toolbar">
        <button className="button secondary" disabled={!position} onClick={() => setPosition(position - 50)}>Previous page</button>
        <button className="button secondary" disabled={(area === 'mail-queue' ? queued : rows).length < 50} onClick={() => setPosition(position + 50)}>Next page</button>
      </div>}
    </section>}
    {modal && <Modal title={modal === 'key' ? 'Issue API key' : modal === 'domain' ? 'Add domain' : modal === 'quota' ? 'Edit storage quota'
      : modal === 'password' ? 'Reset password' : modal === 'roles' ? 'Manage roles' : modal === 'aliases' ? 'Edit aliases' : 'Create mailbox'} onDismiss={() => { if (!saving) setModal(null); }}>
      <form className="inline-form" onSubmit={submit}>
        {modal === 'domain' && <label>Domain<input name="name" autoComplete="off" placeholder="example.test" required /></label>}
        {modal === 'key' && <>
          <label>Label<input name="label" autoComplete="off" required /></label>
          <label>Messages per minute<input name="minutes" type="number" min="1" max="60" defaultValue="12" required /></label>
          <label>Messages per day<input name="daily" type="number" min="1" max="1000" defaultValue="100" required /></label>
          <label>Expires in days<input name="days" type="number" min="1" max="365" defaultValue="90" required /></label>
          <label>Approved networks<input name="networks" placeholder="203.0.113.0/24" dir="ltr" autoComplete="off" maxLength={800} /></label>
          <label>Allowed recipient domains<input name="recipients" placeholder="example.com, example.org" dir="ltr" autoComplete="off" maxLength={8200} /></label>
          <small>Separate entries with commas. Empty fields allow any network or recipient domain permitted by the installation.</small>
        </>}
        {modal === 'user' && <>
          <label>Domain<select name="domainId" required>{domains.data?.map((row) =>
            <option key={value(row, 'id')} value={value(row, 'id')}>{value(row, 'name')}</option>)}</select></label>
          <label>Mailbox name<input name="name" autoComplete="off" required /></label>
          <label>Display name<input name="displayName" required /></label>

        </>}
        {mailbox && ['quota', 'password', 'aliases', 'roles'].includes(modal) && <p><bdi>{value(mailbox, 'name')}@{value(mailbox, 'domain')}</bdi></p>}
        {modal === 'aliases' && (aliases.data ? <label>Alias names
          <input name="aliases" key={accountPath} defaultValue={aliases.data.map(({ name }) => name).join(', ')} autoComplete="off" dir="ltr" maxLength={2100} />
          <small>Enter mailbox names without the domain, separated by commas.</small>
        </label> : <p role={aliases.error ? 'alert' : 'status'}>{aliases.error?.message ?? 'Loading aliases…'}</p>)}
        {modal === 'roles' && <>
          {grants.data?.length ? <ul className="grant-list">
            {grants.data.map((item) => <li key={item.role + item.domain}>
              <span>{roleLabels[item.role]} · {item.domain || 'Installation'}</span>
              <button type="button" className="button secondary" disabled={saving}
                onClick={() => { setSaving(true); run(async () => {
                  try { await changeRecord(accountPath + '/roles', item, 'DELETE'); }
                  finally { setSaving(false); }
                }); }}>Remove</button>
            </li>)}
          </ul> : <p role={grants.error ? 'alert' : 'status'}>{grants.error?.message ?? (grants.isPending ? 'Loading roles…' : 'No delegated roles')}</p>}
          <label>Role<select value={role} onChange={(event) => setRole(event.target.value as Grant['role'])}>
            {Object.entries(roleLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          {(role === 'domain_admin' || role === 'mail_operator') && <label>Scope
            <select name="scope" required defaultValue=""><option value="" disabled>Select a domain</option>
              {domains.data?.map((domain) => <option key={value(domain, 'id')} value={value(domain, 'name')}>{value(domain, 'name')}</option>)}
            </select>
          </label>}
        </>}
        {(modal === 'user' || modal === 'quota') && <label>Storage limit (MiB)
          <input name="quota" type="number" min="1" max={10 * 1024 ** 2} step="1"
            defaultValue={modal === 'quota' && mailbox && mailboxLimit(mailbox) ? Math.ceil(mailboxLimit(mailbox) / 1024 ** 2) : undefined}
            aria-describedby="quota-note" />
          <small id="quota-note">Leave blank to use the PostCairn default limit.</small>
        </label>}
        {(modal === 'user' || modal === 'password') && <>
          <label>Password<input name="password" type="password" autoComplete="new-password" minLength={16} maxLength={128}
            required aria-describedby="password-note" /></label>
          <label className="check-option"><input name="temporary" type="checkbox" defaultChecked /> Require password change at next sign-in</label>
          <small id="password-note">Use at least 16 characters. Temporary passwords expire after 24 hours.</small>
        </>}
        {error && <p role="alert">{error}</p>}
        <button className="button primary" disabled={saving || modal === 'aliases' && !aliases.data || modal === 'roles' && !grants.data}>{saving ? 'Saving…' : modal === 'roles' ? 'Grant role' : 'Save'}</button>
      </form>
    </Modal>}
    {revealed && <KeyReveal keyInfo={revealed} onDismiss={() => setRevealed(undefined)} />}
    {queueItem && !change && <Modal title={'Queue entry ' + value(queueItem.row, 'id')} onDismiss={() => setQueueItem(null)}>
      <div className="inline-form">
        <dl className="queue-detail"><dt>Sender</dt><dd>{show(queueItem.row.returnPath)}</dd><dt>Next retry</dt><dd>{show(queueItem.row.nextRetry)}</dd></dl>
        {Object.entries((queueItem.row.recipients as Record<string, Row> | undefined) ?? {}).map(([address, recipient]) => {
          const status = (recipient.status ?? {}) as Row;
          const state = value(status, '@type');
          const pending = state === 'Scheduled' || state === 'TemporaryFailure';
          return <section className="queue-recipient" key={address}>
            <strong dir="ltr">{address}</strong>
            <dl className="queue-detail"><dt>Status</dt><dd>{deliveryState[state] ?? 'Unknown'}</dd>
              <dt>Attempts</dt><dd>{show(recipient.retryCount)}</dd>
              {pending && <><dt>Next retry</dt><dd>{show(recipient.retryDue)}</dd></>}
            </dl>
            {state !== 'Scheduled' && <details><summary>Server details</summary><pre className="admin-code">{JSON.stringify(status, null, 2)}</pre></details>}
            {pending && <div className="admin-toolbar">
              <button className="button secondary" onClick={() => requestQueueChange('/admin/mail-queue/' + value(queueItem.row, 'id') + '/recipients/' + encodeURIComponent(address) + '/retry', 'Retry recipient', queueItem.etag)}>Retry recipient</button>
              {security && <button className="button danger" onClick={() => requestQueueChange('/admin/mail-queue/' + value(queueItem.row, 'id') + '/recipients/' + encodeURIComponent(address) + '/cancel', 'Cancel recipient', queueItem.etag)}>Cancel recipient</button>}
            </div>}
          </section>;
        })}
        <div className="admin-toolbar">
          <button className="button secondary" onClick={() => requestQueueChange('/admin/mail-queue/' + value(queueItem.row, 'id') + '/retry', 'Retry queued delivery', queueItem.etag)}>Retry now</button>
          {security && <button className="button danger" onClick={() => requestQueueChange('/admin/mail-queue/' + value(queueItem.row, 'id') + '/cancel', 'Cancel queued delivery', queueItem.etag)}>Cancel message</button>}
        </div>
        <label>New retry time<input type="datetime-local" value={retryDate} onChange={(event) => setRetryDate(event.target.value)} /></label>
        <button className="button secondary" disabled={!retryDate} onClick={() => requestQueueChange('/admin/mail-queue/' + value(queueItem.row, 'id') + '/reschedule', 'Reschedule queued delivery', queueItem.etag, new Date(retryDate).toISOString())}>Reschedule</button>
      </div>
    </Modal>}
    {change && <Modal title={change.title} onDismiss={() => { if (!saving) setChange(null); }}>
      <form className="inline-form" onSubmit={(event) => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        run(async () => {
          try {
            if (change.mailboxAccess) {
              const { suspend } = change.mailboxAccess;
              await changeRecord(change.path, { suspend, reason }, 'PATCH');
              setNote(suspend ? 'Mailbox suspended' : 'Mailbox access restored');
            } else {
              const outcome = await changeRecord<RevealedKey>(change.path, { reason, at: change.at }, 'POST', change.etag);
              if (outcome?.secret) setRevealed(outcome);
              setNote('Action confirmed');
            }
            setChange(null); setQueueItem(null);
          } finally {
            setSaving(false);
          }
        });
      }}>
        {change.rotate && <p>The old secret stops working as soon as you confirm.</p>}
        {change.mailboxAccess && <>
          <p><bdi>{change.mailboxAccess.address}</bdi></p>
          <p>{change.mailboxAccess.suspend ? 'Sign-in will be blocked and active PostCairn sessions will be signed out.'
            : 'The mailbox user will be able to sign in again.'}</p>
        </>}
        <label>Reason<input value={reason} onChange={(event) => setReason(event.target.value)} minLength={3} maxLength={500} required /></label>
        {error && <p role="alert">{error}</p>}
        <div className="admin-toolbar">
          <button className="button secondary" type="button" disabled={saving} onClick={() => { setChange(null); setError(''); }}>Cancel</button>
          <button className={`button ${change.mailboxAccess?.suspend ? 'danger' : 'primary'}`} disabled={saving}>
            {saving ? 'Saving…' : 'Confirm'}
          </button>
        </div>
      </form>
    </Modal>}
  </main>;
}

function KeyReveal({ keyInfo, onDismiss }: { keyInfo: RevealedKey; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [stored, setStored] = useState(false);

  return <Modal title="New API key" onDismiss={onDismiss}>
    <div className="inline-form">
      <p>Store this key now. It is shown once.</p>
      <dl className="queue-detail">
        <dt>Sender</dt><dd><bdi>{keyInfo.sender}</bdi></dd>
        <dt>Limits</dt><dd>{keyInfo.minute_quota}/minute · {keyInfo.day_quota}/day</dd>
        <dt>Expires</dt><dd>{tableValue('expires_at', keyInfo.expires_at)}</dd>
      </dl>
      <input className="key-value" aria-label="API key" readOnly value={keyInfo.secret} dir="ltr" />
      <div className="admin-toolbar">
        <button className="button secondary" type="button" onClick={async () => {
          try {
            await navigator.clipboard.writeText(keyInfo.secret);
            setCopyError(false);
            setCopied(true);
          } catch {
            setCopied(false);
            setCopyError(true);
          }
        }}>Copy key</button>
        {copied && <span role="status">Key copied.</span>}
      </div>
      {copyError && <p role="alert">Clipboard access is unavailable. Select the key to copy it.</p>}
      <label className="check-option"><input type="checkbox" checked={stored} onChange={(event) => setStored(event.target.checked)} /> I stored this key</label>
      <button className="button primary" type="button" disabled={!stored} onClick={onDismiss}>Done</button>
    </div>
  </Modal>;
}
