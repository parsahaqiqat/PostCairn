import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlignLeft, AlignRight, ArrowDownToLine, Check, FileText, ImagePlus, Ltr, Paperclip, Pencil, Rtl, Send, Trash2, UsersRound, X } from './icons';
import { Modal } from './ui';
import { defaultFont, fontStack } from '../../../packages/mail-format/fonts.mjs';
import { attachmentCount, imageTypes } from '../../../packages/mail-format/attachments.mjs';
import { MailFontSelect } from './MailFont';
import { read, RequestError } from './live-api';
import type { Template } from './Templates';
import { download, draftEmail, type Alignment, type Direction, type Draft, type UploadedAttachment } from './mail';

const Contacts = lazy(() => import('./Contacts').then(({ Contacts }) => ({ default: Contacts })));
const dockedViewport = '(min-width: 521px)';
type RecipientField = 'to' | 'cc' | 'bcc';
const addresses = (value: string) => value.split(/[,;\n]+/).map((address) => address.trim()).filter(Boolean);
const addressOk = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

function Recipients({ id, value, onChange, autoFocus }: { id: string; value: string; onChange: (value: string) => void; autoFocus: boolean }) {
  const fields = value.split(/[,;\n]/);
  const entry = fields.pop() ?? '';
  const chips = fields.map((address) => address.trim()).filter(Boolean);
  return <div className="recipient-field">
    {chips.map((address, index) => <span className="recipient-chip" data-invalid={!addressOk(address)} key={index + ':' + address}>
      <bdi>{address}</bdi><button type="button" aria-label={'Remove ' + address} onClick={() => onChange([...chips.filter((_, i) => i !== index), entry].join(', '))}><X size={14} /></button>
    </span>)}
    <input id={id} dir="ltr" autoFocus={autoFocus} autoComplete="off" value={entry.trimStart()}
      onChange={(event) => onChange([...chips, event.target.value].join(', '))}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || !['Enter', ',', ';'].includes(event.key)) return;
        event.preventDefault();
        if (entry.trim()) onChange([...chips, entry.trim(), ''].join(', '));
      }} />
  </div>;
}

const directions = [
  { value: 'auto', label: 'Auto direction' },
  { value: 'ltr', label: 'Left-to-right', icon: Ltr },
  { value: 'rtl', label: 'Right-to-left', icon: Rtl },
] satisfies { value: Direction; label: string; icon?: typeof Ltr }[];

const alignments = [
  { value: 'start', label: 'Align to start' },
  { value: 'left', label: 'Align left', icon: AlignLeft },
  { value: 'right', label: 'Align right', icon: AlignRight },
] satisfies { value: Alignment; label: string; icon?: typeof AlignLeft }[];

export function Compose({ draft, isSaved, onSave, onClose, onDiscard, onSend, onUpload }: {
  draft: Draft;
  isSaved: boolean;
  onSave: (draft: Draft) => void | Promise<void>;
  onSend?: (draft: Draft, key: string) => Promise<void>;
  onUpload?: (file: File, inline?: boolean) => Promise<UploadedAttachment>;
  onClose: (draft: Draft) => void;
  onDiscard: (id: string) => void | Promise<void>;
}) {
  const [pickFor, setPickFor] = useState<RecipientField | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [value, setValue] = useState(draft);
  const [showCc, setShowCc] = useState(Boolean(draft.cc));
  const [showBcc, setShowBcc] = useState(Boolean(draft.bcc));
  const [docked, setDocked] = useState(() => window.matchMedia(dockedViewport).matches);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const sendAttempt = useRef<{ body: string; key: string } | null>(null);
  useEffect(() => {
    const viewport = window.matchMedia(dockedViewport);
    const updateDock = () => setDocked(viewport.matches);
    updateDock();
    viewport.addEventListener('change', updateDock);
    return () => viewport.removeEventListener('change', updateDock);
  }, []);
  const update = <K extends keyof Draft>(field: K, next: Draft[K]) => {
    setValue((current) => ({ ...current, [field]: next }));
  };
  const recipients = [value.to, value.cc, value.bcc].flatMap(addresses);
  const hasRecipients = recipients.length > 0;
  const invalidRecipients = recipients.some((address) => !addressOk(address));
  const hasContent = hasRecipients || Boolean(value.subject.trim() || value.body.trim());
  const canKeep = hasContent || isSaved || Boolean(value.attachments?.length);
  async function perform(action: () => void | Promise<void>) {
    setPending(true);
    setError('');
    try {
      await action();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'This request could not be completed.');
    } finally {
      setPending(false);
    }
  }
  async function send() {
    const body = JSON.stringify(value);
    if (sendAttempt.current && sendAttempt.current.body !== body) {
      throw new Error('The previous send is unconfirmed. Check Sent before sending a changed copy.');
    }
    sendAttempt.current ??= { body, key: crypto.randomUUID() };
    try {
      await onSend?.(value, sendAttempt.current.key);
    } catch (error) {
      if (error instanceof RequestError && error.status < 500 && error.code !== 'IDEMPOTENCY_CONFLICT') sendAttempt.current = null;
      throw error;
    }
  }

  function addFile(file: File | undefined, inline: boolean) {
    if (!onUpload || !file || pending) return;
    if ((value.attachments?.length ?? 0) >= attachmentCount) {
      setError(`A message can contain up to ${attachmentCount} images and attachments.`);
      return;
    }
    void perform(async () => {
      const saved = await onUpload(file, inline);
      setValue((current) => {
        const existing = current.attachments ?? [];
        return existing.some((part) => part.blobId === saved.blobId && part.inline === saved.inline)
          ? current : { ...current, attachments: [...existing, saved] };
      });
    });
  }

  const pickButton = (field: RecipientField, label: string) => onSend && <button type="button"
    aria-label={`Choose ${label} from contacts`} title={`Choose ${label} from contacts`}
    className="icon-button contact-pick-button" aria-expanded={pickFor === field}
    onClick={() => setPickFor((current) => current === field ? null : field)}><UsersRound /></button>;

  return (
    <Modal title={/^(?:re|fwd):/i.test(draft.subject) ? draft.subject : 'New message'} className="compose-dialog"
      docked={docked} onDismiss={() => {
      if (pending) return;
      if (onSend && JSON.stringify(value) !== JSON.stringify(draft) && canKeep) setConfirmClose(true);
      else onClose(value);
    }}>
      <form className="compose-form" onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.type === 'text'
          && !event.nativeEvent.isComposing) event.preventDefault();
      }} onSubmit={(event) => {
        event.preventDefault();
        void perform(() => onSave(value));
      }}>
        <div className="compose-fields">
          <div className="compose-field">
            <label htmlFor="compose-to">To</label>
            <Recipients id="compose-to" autoFocus value={value.to} onChange={(next) => update('to', next)} />
            <div className="recipient-actions">
              {pickButton('to', 'To')}
              {!showCc && <button type="button" onClick={() => setShowCc(true)}>Cc</button>}
              {!showBcc && <button type="button" onClick={() => setShowBcc(true)}>Bcc</button>}
            </div>
          </div>
          {showCc && (
            <div className="compose-field">
              <label htmlFor="compose-cc">Cc</label>
              <Recipients id="compose-cc" autoFocus={!draft.cc} value={value.cc} onChange={(next) => update('cc', next)} />
              {pickButton('cc', 'Cc')}
            </div>
          )}
          {showBcc && (
            <div className="compose-field">
              <label htmlFor="compose-bcc">Bcc</label>
              <Recipients id="compose-bcc" autoFocus={!draft.bcc} value={value.bcc} onChange={(next) => update('bcc', next)} />
              {pickButton('bcc', 'Bcc')}
            </div>
          )}
          {pickFor && <Suspense fallback={<p role="status">Opening contacts…</p>}>
            <Contacts onDismiss={() => setPickFor(null)} onPick={(email) => {
              const previous = value[pickFor].split(/[,;\n]+/).map((item) => item.trim()).filter(Boolean);
              if (!previous.some((item) => item.toLowerCase() === email.toLowerCase())) update(pickFor, [...previous, email].join(', '));
              setPickFor(null);
            }} />
          </Suspense>}
          <div className="compose-field">
            <label htmlFor="compose-subject">Subject</label>
            <input id="compose-subject" dir="auto" value={value.subject}
              onChange={(event) => update('subject', event.target.value)} />
          </div>
          {showTemplates && <TemplatePicker onPick={(item) => {
            setValue((current) => ({ ...current, subject: current.subject || item.subject,
              body: item.body + (current.body.trim() ? `\n\n${current.body.replace(/^\n+/, '')}` : ''),
              ...(current.body.trim() ? {} : { direction: item.direction, alignment: item.alignment, font: item.font }),
            }));
            setShowTemplates(false);
          }} />}
        </div>
        <label className="sr-only" htmlFor="compose-body">Message body</label>
        <textarea id="compose-body" className="compose-body" placeholder="Write your message…"
          dir={value.direction} style={{ textAlign: value.alignment,
            fontFamily: value.font && value.font !== defaultFont ? fontStack(value.font) : undefined }} value={value.body}
          onChange={(event) => update('body', event.target.value)} />
        <div className="compose-format">
          <div className="format-group" role="group" aria-label="Text direction">
            <span>Direction</span>
            {directions.map(({ value: direction, label, icon: Icon }) => (
              <button key={direction} type="button" title={label} aria-label={label}
                aria-pressed={value.direction === direction} onClick={() => update('direction', direction)}>
                {Icon && <Icon />}{direction === 'auto' ? 'Auto' : direction.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="format-group" role="group" aria-label="Text alignment">
            <span>Align</span>
            {alignments.map(({ value: alignment, label, icon: Icon }) => (
              <button key={alignment} type="button" title={label} aria-label={label}
                aria-pressed={value.alignment === alignment} onClick={() => update('alignment', alignment)}>
                {Icon ? <Icon /> : 'Start'}
              </button>
            ))}
          </div>
          <MailFontSelect label="Font" value={value.font} onChange={(font) => update('font', font)} />
        </div>
        {Boolean(value.attachments?.length) && (
          <div className="compose-uploads">
            {value.attachments?.map((file) => <span className="folder-tag" key={file.blobId + (file.inline ? ":inline" : ":attachment")}>
              <bdi>{file.name}</bdi>{file.inline && <small>In message</small>} <button type="button" aria-label={`Remove ${file.name}`}
                onClick={() => update('attachments', value.attachments?.filter(({ blobId, inline }) => blobId !== file.blobId || inline !== file.inline))}><X size={12} /></button>
            </span>)}
          </div>
        )}
        {value.skippedForwardAttachments && <p className="compose-note compose-uploads">Some original attachments were skipped because of file limits.</p>}
        {error && <p role="alert" className="compose-error">{error}</p>}
        {confirmClose ? (
          <div className="compose-footer" role="group" aria-label="Unsaved draft changes">
            <span className="compose-note">Save your changes before closing?</span>
            <button type="button" className="button secondary" onClick={() => setConfirmClose(false)}>Keep editing</button>
            <button type="button" className="button danger" disabled={pending} onClick={() => onClose(value)}>Discard changes</button>
            <button className="button primary" type="submit" disabled={pending}>Save draft</button>
          </div>
        ) : confirmDiscard ? (
          <div className="compose-footer" role="group" aria-label="Confirm discard">
            <span className="compose-note">Discard this draft?</span>
            <button type="button" className="button secondary" onClick={() => setConfirmDiscard(false)}>Keep editing</button>
            <button type="button" className="button danger" disabled={pending} onClick={() => void perform(() => onDiscard(draft.id))}>Discard draft</button>
          </div>
        ) : (
          <footer className="compose-footer">
            {onSend && <button className="button primary" type="button" disabled={pending || !hasRecipients || invalidRecipients}
              onClick={() => void perform(send)}><Send /> {sendAttempt.current && pending ? 'Sending…' : 'Send'}</button>}
            {onSend && invalidRecipients && <span className="compose-note" role="status">Check the recipient addresses.</span>}
            <button className={`button ${onSend ? 'secondary' : 'primary'}`} type="submit" disabled={!canKeep || pending}><Check /> Save draft</button>
            {!onSend && <button className="button secondary" type="button" disabled={!hasContent} onClick={() => {
              download('PostCairn draft.eml', draftEmail(value), 'message/rfc822');
            }}><ArrowDownToLine /> <span>Download .eml</span></button>}
            {onUpload && <>
              <label className="button secondary upload-button"><Paperclip /> Attach
                <input type="file" aria-label="Attach file" className="sr-only" disabled={pending} onChange={(event) => {
                  addFile(event.currentTarget.files?.[0], false);
                  event.currentTarget.value = '';
                }} />
              </label>
              <label className="button secondary upload-button"><ImagePlus /> Insert image
                <input type="file" accept={imageTypes.join(',')} aria-label="Insert image"
                  className="sr-only" disabled={pending} onChange={(event) => {
                    addFile(event.currentTarget.files?.[0], true);
                    event.currentTarget.value = '';
                  }} />
              </label>
            </>}
            {onSend && <button className="button secondary" type="button" aria-expanded={showTemplates} disabled={pending}
              onClick={() => setShowTemplates(!showTemplates)}><FileText /> Templates</button>}
            {!onSend && <span className="compose-note"><Pencil /> Saved in this tab until refresh</span>}
            <button className="icon-button discard-button" type="button" title="Discard draft"
              aria-label="Discard draft" onClick={() => setConfirmDiscard(true)} disabled={!canKeep}><Trash2 /></button>
          </footer>
        )}
      </form>
    </Modal>
  );
}

function TemplatePicker({ onPick }: { onPick: (template: Template) => void }) {
  const templates = useQuery({ queryKey: ['message-templates'], queryFn: () => read<Template[]>('/mail/templates') });
  return <section className="contacts-content" aria-label="Message templates">
    {templates.error ? <p role="alert">{templates.error.message}</p> : templates.isPending ? <p role="status">Loading templates…</p>
      : !templates.data.length ? <p>No approved templates are available.</p> : <ul className="grant-list">
        {templates.data.map((item) => <li key={item.id}>
          <strong dir="auto">{item.title}</strong><button className="button secondary" type="button" onClick={() => onPick(item)}>
            Insert<span className="sr-only"> {item.title}</span></button>
        </li>)}
      </ul>}
  </section>;
}
