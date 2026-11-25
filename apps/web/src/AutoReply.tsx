import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { read, request } from './live-api';

interface Reply { isEnabled: boolean; subject: string | null; textBody: string | null; fromDate: string | null; toDate: string | null }
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const toDate = (value: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function AutoReply({ csrf, accountId, onSaved }: { csrf: string; accountId: string; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const settings = useQuery({ queryKey: ['auto-reply', accountId], queryFn: () => read<Reply>('/mail/auto-reply') });
  const current = settings.data;
  if (!current) return <p className="inline-form" role={settings.error ? 'alert' : 'status'}>{settings.error?.message ?? 'Loading automatic reply…'}</p>;
  return <form className="inline-form" onSubmit={async (event) => {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const date = (key: string) => fields.get(key) ? new Date(String(fields.get(key))).toISOString() : null;
    setBusy(true); setError('');
    try {
      await request('/mail/auto-reply', { method: 'PUT', csrf, body: JSON.stringify({
        isEnabled: fields.get('enabled') === 'on', subject: fields.get('subject') || null,
        textBody: fields.get('body') || null, fromDate: date('start'), toDate: date('end'),
      }) });
      await settings.refetch();
      onSaved();
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }}>
    <label className="check-option"><input name="enabled" type="checkbox" defaultChecked={current.isEnabled} /> Send automatic replies</label>
    <label>Start time<input name="start" type="datetime-local" defaultValue={toDate(current.fromDate)} aria-describedby="auto-reply-timezone" /></label>
    <label>End time<input name="end" type="datetime-local" defaultValue={toDate(current.toDate)} aria-describedby="auto-reply-timezone" /></label>
    <small id="auto-reply-timezone">Times are shown in {timeZone}.</small>
    <label>Reply subject<input name="subject" dir="auto" maxLength={500} defaultValue={current.subject ?? ''} /></label>
    <label>Reply message<textarea name="body" dir="auto" maxLength={2000} rows={5} defaultValue={current.textBody ?? ''} /></label>
    {error && <p role="alert" className="compose-error">{error}</p>}
    <button className="button primary" disabled={busy}>Save automatic reply</button>
  </form>;
}
