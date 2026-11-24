import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { defaultFont, type MailFont } from '../../../packages/mail-format/fonts.mjs';
import { type Alignment, type Direction } from './mail';
import { MailFontSelect } from './MailFont';
import { read, request, type Identity } from './live-api';
import { Modal } from './ui';

export type Template = { id: string; revision: number; title: string; subject: string; body: string; direction: Direction; alignment: Alignment; font: MailFont };
const blank = { title: '', subject: '', body: '', direction: 'auto', alignment: 'start', font: defaultFont } as const;
type Editing = Omit<Template, 'id' | 'revision'> & Partial<Pick<Template, 'id' | 'revision'>>;

export function Templates({ user }: { user: Identity }) {
  const global = user.roles.some(({ role, domain }) => !domain && ['owner', 'security_admin'].includes(role));
  const [scope, setScope] = useState(global ? 'installation' : user.roles.find(({ role }) => role === 'domain_admin')?.domain ?? '');
  const [editor, setEditor] = useState<Editing>();
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const domains = useQuery({ queryKey: ['admin', 'domains', ''], queryFn: () => read<{ id: string; name: string }[]>('/admin/domains') });
  const url = '/admin/templates/' + encodeURIComponent(scope);
  const templates = useQuery({ queryKey: ['admin', 'templates', scope], queryFn: () => read<Template[]>(url), enabled: Boolean(scope) });
  async function save() {
    if (!editor || busy) return;
    setBusy(true); setError('');
    try {
      const { id, revision, ...template } = editor;
      await request(id ? url + '/' + encodeURIComponent(id) : url, {
        method: remove ? 'DELETE' : id ? 'PUT' : 'POST', csrf: user.csrf,
        body: remove ? undefined : JSON.stringify(template), headers: revision ? { 'If-Match': `"${revision}"` } : {},
      });
      await templates.refetch();
      setEditor(undefined);
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="policy-panel">
    <div className="admin-toolbar">
      <label className="appearance-select">Template scope<select value={scope} onChange={(event) => setScope(event.target.value)}>
        {global && <option value="installation">Installation</option>}
        {domains.data?.map(({ id, name }) => <option key={id} value={name}>{name}</option>)}
      </select></label>
      <button className="button primary" disabled={!scope} onClick={() => { setEditor({ ...blank }); setRemove(false); setError(''); }}>Create template</button>
    </div>
    {templates.error && <p role="alert" className="compose-error">{templates.error.message}</p>}
    {templates.isPending ? <p role="status">Loading templates…</p> : !templates.data?.length ? <p className="admin-empty">No templates in this scope.</p> :
      <ul className="grant-list">{templates.data.map((template) => <li key={template.id}>
        <div className="template-title"><strong dir="auto">{template.title}</strong><span dir="auto">{template.subject}</span></div>
        <button className="button secondary" onClick={() => { const { id, revision, title, subject, body, direction, alignment, font } = template;
          setEditor({ id, revision, title, subject, body, direction, alignment, font }); setRemove(false); setError(''); }}>Edit</button>
      </li>)}</ul>}
    {editor && <Modal title={remove ? 'Remove template?' : editor.id ? 'Edit template' : 'Create template'} onDismiss={() => { if (!busy) setEditor(undefined); }}>
      <form className="inline-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        {remove ? <p>The template will be removed from the composer for this scope.</p> : <>
          <label>Template name<input required maxLength={100} dir="auto" value={editor.title} onChange={(event) => setEditor({ ...editor, title: event.target.value })} /></label>
          <label>Subject<input maxLength={500} dir="auto" value={editor.subject} onChange={(event) => setEditor({ ...editor, subject: event.target.value })} /></label>
          <label>Message<textarea required rows={6} maxLength={16000} dir={editor.direction} value={editor.body} onChange={(event) => setEditor({ ...editor, body: event.target.value })} /></label>
          <label>Direction<select value={editor.direction} onChange={(event) => setEditor({ ...editor, direction: event.target.value as Direction })}>
            <option value="auto">Automatic</option><option value="ltr">Left to right</option><option value="rtl">Right to left</option>
          </select></label>
          <label>Alignment<select value={editor.alignment} onChange={(event) => setEditor({ ...editor, alignment: event.target.value as Alignment })}>
            <option value="start">Start</option><option value="left">Left</option><option value="right">Right</option>
          </select></label>
          <MailFontSelect label="Font" value={editor.font} onChange={(font) => setEditor({ ...editor, font })} />
        </>}
        {error && <p role="alert" className="compose-error">{error}</p>}
        <div className="admin-toolbar">
          <button className={`button ${remove ? 'danger' : 'primary'}`} disabled={busy}>{remove ? 'Remove' : 'Save template'}</button>
          {editor.id && !remove && <button type="button" className="button secondary" disabled={busy} onClick={() => setRemove(true)}>Remove template</button>}
          {remove && <button type="button" className="button secondary" disabled={busy} onClick={() => setRemove(false)}>Cancel</button>}
        </div>
      </form>
    </Modal>}
  </div>;
}
