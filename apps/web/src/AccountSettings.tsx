import { Suspense, lazy, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from './icons';
import { Wordmark } from './Brand';
import { themeOptions, type useAppearance } from './appearance';
import { MailFontSelect } from './MailFont';
import { read, request, type Identity } from './live-api';
import { defaultFont, type MailFont } from '../../../packages/mail-format/fonts.mjs';

const MailRules = lazy(() => import('./MailRules').then(({ MailRules }) => ({ default: MailRules })));
const AutoReply = lazy(() => import('./AutoReply').then(({ AutoReply }) => ({ default: AutoReply })));
const SsoLinks = lazy(() => import('./SsoLinks').then(({ SsoLinks }) => ({ default: SsoLinks })));
const AuthenticatorSettings = lazy(() => import('./AuthenticatorSettings').then(({ AuthenticatorSettings }) => ({ default: AuthenticatorSettings })));
const McpConnections = lazy(() => import('./McpConnections').then(({ McpConnections }) => ({ default: McpConnections })));
const sections = ['Appearance', 'Writing', 'Automatic reply', 'Mail filters', 'Security', 'Connected sign-ins', 'AI connections'] as const;
type Section = typeof sections[number];
type Preferences = { signature: string; font: MailFont };

export function AccountSettings({ user, appearance }: { user: Identity; appearance: ReturnType<typeof useAppearance> }) {
  const mcpFlow = new URLSearchParams(window.location.search).get('mcp') ?? undefined;
  const [section, setSection] = useState<Section>(mcpFlow ? 'AI connections' : 'Appearance');
  const [notice, setNotice] = useState('');
  const preferences = useQuery({ queryKey: ['mail-preferences', user.accountId], queryFn: () => read<Preferences>('/mail/preferences') });
  const folders = useQuery({ queryKey: ['settings-folders', user.accountId],
    enabled: section === 'Mail filters', queryFn: () => read<{ id: string; name: string; role: string | null }[]>('/mail/folders') });

  return <main className="account-settings">
    <aside className="settings-nav">
      <Wordmark href="/" />
      <a className="folder-link" href="/"><ArrowLeft /> Back to mail</a>
      <nav className="folder-nav" aria-label="Account settings">
        {sections.map((item) => <button key={item} type="button" className="folder-link"
          aria-current={section === item ? 'page' : undefined} onClick={() => { setSection(item); setNotice(''); }}>{item}</button>)}
      </nav>
    </aside>
    <section className="settings-content" aria-labelledby="settings-title">
      <header className="admin-heading"><div><p className="page-context">Settings</p><h1 id="settings-title">{section}</h1></div></header>
      {notice && <p role="status" className="admin-note">{notice}</p>}
      {section === 'Appearance' && <fieldset className="theme-options settings-card">
        <legend>Color mode</legend>
        {themeOptions.map(({ value, label }) => <label key={value}><input type="radio" name="theme" checked={appearance.theme === value}
          onChange={() => appearance.setTheme(value)} /> {label}</label>)}
      </fieldset>}
      {section === 'Writing' && (preferences.data ? <WritingForm csrf={user.csrf} saved={preferences.data} onSaved={() => {
        void preferences.refetch();
        setNotice('Writing preferences saved.');
      }} /> : <p role={preferences.error ? 'alert' : 'status'}>{preferences.error?.message ?? 'Loading writing preferences…'}</p>)}
      <Suspense fallback={<p role="status">Loading settings…</p>}>
        {section === 'Automatic reply' && <AutoReply csrf={user.csrf} accountId={user.accountId} onSaved={() => setNotice('Automatic reply saved.')} />}
        {section === 'Mail filters' && (folders.data
          ? <MailRules csrf={user.csrf} accountId={user.accountId} folders={folders.data.filter((folder) => !folder.role || folder.role === 'archive')}
            onSaved={() => setNotice('Mail filters saved.')} />
          : <p role={folders.error ? 'alert' : 'status'}>{folders.error?.message ?? 'Loading folders…'}</p>)}
        {section === 'Connected sign-ins' && <SsoLinks csrf={user.csrf} accountId={user.accountId} />}
        {section === 'AI connections' && <McpConnections user={user} flow={mcpFlow} />}
        {section === 'Security' && <AuthenticatorSettings csrf={user.csrf} accountId={user.accountId} />}
      </Suspense>
    </section>
  </main>;
}

function WritingForm({ csrf, saved, onSaved }: { csrf: string; saved: Preferences; onSaved: (preferences: Preferences) => void }) {
  const [signature, setSignature] = useState(saved.signature);
  const [font, setFont] = useState(saved.font ?? defaultFont);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  return <form className="inline-form settings-card" onSubmit={async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { data } = await request<Preferences>('/mail/preferences', { method: 'PUT', csrf, body: JSON.stringify({ signature, font }) });
      onSaved(data);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setSaving(false);
    }
  }}>
    <label>Signature<textarea rows={5} maxLength={2000} dir="auto" value={signature} onChange={(event) => setSignature(event.target.value)} /></label>
    <MailFontSelect label="Default message font" value={font} onChange={setFont} />
    {error && <p role="alert">{error}</p>}
    <button className="button primary" disabled={saving}>{saving ? 'Saving…' : 'Save preferences'}</button>
  </form>;
}
