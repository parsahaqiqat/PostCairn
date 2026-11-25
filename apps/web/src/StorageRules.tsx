import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { read, request, type Identity } from './live-api';
import { Modal } from './ui';

const path = '/admin/storage-rules';
const mib = 1024 ** 2;
type Change = { accountId: string; action: 'quota'; quotaBytes: number | null } | { accountId: string; action: 'suspend' };
type Preview = { address: string; usedBytes: number | null; quotaBytes: number | null };
type Task = { id: string; address: string; action: Change['action']; quotaBytes: number | null; runAt: string;
  status: 'scheduled' | 'completed' | 'cancelled' | 'failed'; reason: string; attempts: number; failure: string | null };
type Retention = { days: number | null };
type RetentionSnapshot = { data: Retention; etag: string | null };
const storage = (bytes: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(bytes / mib) + ' MiB';
const limit = (bytes: number | null) => bytes === null ? 'Server default' : storage(bytes);
const taskName = (action: Change['action'], bytes: number | null) => action === 'suspend' ? 'Deactivate mailbox' : 'Set storage limit to ' + limit(bytes);
const statuses = { scheduled: 'Scheduled', completed: 'Completed', cancelled: 'Cancelled', failed: 'Failed' };
const failures: Record<string, string> = {
  QUOTA_CHANGED: 'The storage limit was changed after scheduling.',
  MAILBOX_CHANGED: 'The mailbox address changed after scheduling.',
  FORBIDDEN: 'The scheduling administrator or mailbox is no longer eligible.',
  CUSTOM_ACCOUNT_POLICY: 'The mailbox now has a custom access policy.',
  MAIL_CHANGE_REJECTED: 'The mail server rejected the change.',
  MAIL_CHANGE_UNCONFIRMED: 'The mail server did not confirm the change. Check the mailbox before scheduling again.',
};

export function StorageRules({ user }: { user: Identity }) {
  const client = useQueryClient();
  const canManageRetention = user.roles.some(({ role, domain }) => role === 'owner' && !domain);
  const users = useQuery({ queryKey: ['storage-mailboxes', user.accountId],
    queryFn: () => read<{ id: string; name: string; domain: string; systemAccount: boolean }[]>('/admin/users') });
  const tasks = useQuery({ queryKey: ['storage-tasks', user.accountId], queryFn: () => read<Task[]>(path + '/tasks'), refetchInterval: 5000 });
  const retentionKey = ['storage-retention', user.accountId];
  const retention = useQuery({ queryKey: retentionKey,
    queryFn: () => request<Retention>(path + '/retention'), enabled: canManageRetention });
  const [action, setAction] = useState<Change['action']>('quota');
  const [review, setReview] = useState<{ change: Change; preview: Preview; runAt: string; reason: string }>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const mailboxes = users.data?.filter(({ systemAccount }) => !systemAccount) ?? [];

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await operation(); }
    catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const accountId = String(values.get('mailbox'));
    const date = new Date(String(values.get('runAt')));
    if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
      setError('Choose a time in the future.');
      return;
    }
    const quota = values.get('quota');
    const change: Change = action === 'quota' ? { accountId, action, quotaBytes: quota ? Number(quota) * mib : null } : { accountId, action };
    void run(async () => {
      const { data } = await request<Preview>(path + '/tasks/preview', {
        method: 'POST', csrf: user.csrf, body: JSON.stringify(change),
      });
      setReview({ change, preview: data, runAt: date.toISOString(), reason: String(values.get('reason')) });
    });
  }

  return <div className="policy-panel">
    {notice && <p role="status" className="admin-note">{notice}</p>}
    {error && !review && <p className="compose-error" role="alert">{error}</p>}
    <section className="policy-editor">
      <h2>Schedule a mailbox change</h2>
      <p>Set a storage limit or deactivate a mailbox at a future time. Deactivation blocks sign-in and preserves the mailbox and its mail.</p>
      {users.error ? <p role="alert">{users.error.message}</p> : users.isPending ? <p role="status">Loading mailboxes…</p>
        : !mailboxes.length ? <p>No mailboxes are available for scheduled changes.</p> : <form className="inline-form" onSubmit={preview}>
          <label>Mailbox<select name="mailbox" dir="ltr" defaultValue="" required>
            <option value="" disabled>Choose a mailbox</option>
            {mailboxes.map(({ id, name, domain }) => <option key={id} value={id}>{name}@{domain}</option>)}
          </select></label>
          <label>Action<select name="action" value={action} onChange={(event) => setAction(event.target.value === 'suspend' ? 'suspend' : 'quota')}>
            <option value="quota">Set storage limit</option>
            <option value="suspend">Deactivate mailbox</option>
          </select></label>
          {action === 'quota' && <label>Storage limit (MiB)
            <input name="quota" min="1" max={10 * 1024 ** 2} type="number" />
            <small>Leave blank to use the server default.</small>
          </label>}
          <label>Run at (your local time)<input name="runAt" type="datetime-local" aria-describedby="storage-timezone" required /></label>
          <small id="storage-timezone">Time zone {Intl.DateTimeFormat().resolvedOptions().timeZone}</small>
          <label>Reason<input name="reason" minLength={3} maxLength={500} required /></label>
          <button className="button secondary" disabled={busy}>Preview task</button>
        </form>}
    </section>
    <section className="policy-editor">
      <h2>Scheduled tasks and history</h2>
      {tasks.error ? <p role="alert">{tasks.error.message}</p> : tasks.isPending ? <p role="status">Loading storage tasks…</p>
        : !tasks.data?.length ? <p>No storage tasks yet.</p> : <ul className="grant-list">
          {tasks.data.map((task) => <li key={task.id}>
            <div className="storage-task-summary">
              <strong><bdi>{task.address}</bdi></strong>
              <span>{taskName(task.action, task.quotaBytes)}</span>
              <span><time dateTime={task.runAt}>{new Date(task.runAt).toLocaleString()}</time> · {task.status === 'scheduled' && task.attempts > 0 ? 'Retry pending' : statuses[task.status]}</span>
              <span>{task.reason}</span>
              {task.failure && <span>{failures[task.failure] ?? 'Review this action in the audit log.'}</span>}
            </div>
            {task.status === 'scheduled' && task.attempts === 0 && <button className="button secondary" disabled={busy} onClick={() => void run(async () => {
              await request(path + '/tasks/' + task.id, { method: 'DELETE', csrf: user.csrf });
              await tasks.refetch();
              setNotice('Storage task cancelled.');
            })}>Cancel task</button>}
          </li>)}
        </ul>}
    </section>
    {canManageRetention && <section className="policy-editor">
      <h2>Trash and Junk retention</h2>
      <p>This setting applies to the entire installation. The mail server permanently removes eligible messages
        from Trash and Junk, including their attachments, during scheduled cleanup.</p>
      {retention.error ? <p role="alert">{retention.error.message}</p> : retention.data
        ? <RetentionForm key={retention.data.etag} current={retention.data.data.days} etag={retention.data.etag ?? ''} csrf={user.csrf}
            reload={() => void retention.refetch()} onSaved={async (saved) => {
              await client.cancelQueries({ queryKey: retentionKey });
              client.setQueryData(retentionKey, saved);
              setNotice('Retention saved.');
            }} />
        : <p role="status">Loading retention…</p>}
    </section>}
    <section className="policy-editor">
      <h2>Images in saved mail</h2>
      <p>Images are part of the original email. They follow the same retention as the message.
        Removing them individually would require replacing the stored email.</p>
    </section>
    {review && <Modal title="Confirm storage task" onDismiss={() => { if (!busy) { setReview(undefined); setError(''); } }}>
      <div className="inline-form">
        <p><bdi>{review.preview.address}</bdi> · {taskName(review.change.action, review.change.action === 'quota' ? review.change.quotaBytes : null)}</p>
        <p>{new Date(review.runAt).toLocaleString()}</p>
        {review.change.action === 'quota' && <p>Current limit {limit(review.preview.quotaBytes)}.
          {review.preview.usedBytes !== null && <> Used {storage(review.preview.usedBytes)}.</>}
          {review.preview.usedBytes !== null && review.change.quotaBytes !== null && review.change.quotaBytes < review.preview.usedBytes
            && <> This limit is below current usage. The mailbox may reject new mail until space is freed.</>}</p>}
        {review.change.action === 'suspend' && <p>The user will be signed out of PostCairn and blocked from signing in again until an administrator restores access.</p>}
        {error && <p role="alert">{error}</p>}
        <button className={review.change.action === 'suspend' ? 'button danger' : 'button primary'} disabled={busy} onClick={() => void run(async () => {
          await request(path + '/tasks', { method: 'POST', csrf: user.csrf, body: JSON.stringify({
            change: review.change, runAt: review.runAt, reason: review.reason, expectedQuotaBytes: review.preview.quotaBytes,
          }) });
          setReview(undefined);
          await tasks.refetch();
          setNotice('Storage task scheduled.');
        })}>Schedule task</button>
      </div>
    </Modal>}
  </div>;
}

function RetentionForm({ current, etag, csrf, reload, onSaved }: {
  current: number | null; etag: string; csrf: string; reload: () => void; onSaved: (saved: RetentionSnapshot) => Promise<void>;
}) {
  const [days, setDays] = useState(current === null ? '' : String(current));
  const [enabled, setEnabled] = useState(current !== null);
  const [review, setReview] = useState<{ days: number | null; reason: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  return <>
    <p>{current === null ? 'The saved setting disables automatic Trash and Junk cleanup.' : 'Saved retention: ' + current + ' days.'}</p>
    <form className="inline-form" onSubmit={(event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      setError('');
      setReview({ days: enabled ? Number(days) : null, reason: String(values.get('reason')) });
    }}>
      <label className="check-option"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Enable automatic cleanup</label>
      {enabled && <label>Keep messages for (days)<input type="number" min="1" max="3650" value={days}
        onChange={(event) => setDays(event.target.value)} required /></label>}
      <label>Reason for retention change<input name="reason" minLength={3} maxLength={500} required /></label>
      <button className="button secondary">Review retention change</button>
    </form>
    {review && <Modal title="Confirm Trash and Junk retention" onDismiss={() => { if (!busy) setReview(undefined); }}>
      <div className="inline-form">
        <p>{review.days === null ? 'Turn off automatic removal of messages from Trash and Junk across the installation.'
          : 'Scheduled cleanup can permanently remove messages after ' + review.days + ' days in Trash or Junk across the installation.'}</p>
        {error && <p role="alert">{error}</p>}
        {error && <button className="button secondary" disabled={busy} onClick={() => { setReview(undefined); reload(); }}>Reload setting</button>}
        <button className="button danger" disabled={busy} onClick={async () => {
          setBusy(true); setError('');
          try {
            const saved = await request<Retention>(path + '/retention', {
              method: 'PUT', csrf, headers: { 'If-Match': etag }, body: JSON.stringify(review),
            });
            setReview(undefined);
            await onSaved(saved);
          } catch (problem) { setError((problem as Error).message); }
          finally { setBusy(false); }
        }}>Apply retention</button>
      </div>
    </Modal>}
  </>;
}
