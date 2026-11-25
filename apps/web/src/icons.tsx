import type { SVGProps } from 'react';

function icon(name: string, directional = false) {
  return function PostCairnIcon({ className = '', size = 24, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
    return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" className={directional ? `directional-icon ${className}` : className} {...props}>
      <use href={`/brand/icons.svg#cb-${name}`} />
    </svg>;
  };
}

export const ArrowLeft = icon('arrow-left', true);
export const ArrowRight = icon('arrow-right', true);
export const ArrowDownToLine = icon('download');
export const Api = icon('api');
export const Audit = icon('audit');
export const Check = icon('check');
export const ChevronDown = icon('chevron-down');
export const ChevronLeft = icon('chevron-left', true);
export const ChevronRight = icon('chevron-right', true);
export const CircleHelp = icon('help');
export const Clipboard = icon('approvals');
export const Copy = icon('copy');
export const Dashboard = icon('dashboard');
export const Eye = icon('eye');
export const EyeOff = icon('eye-off');
export const FileText = icon('file');
export const Globe = icon('globe');
export const ImagePlus = icon('image');
export const KeyRound = icon('key');
export const Lock = icon('lock');
export const LogOut = icon('logout');
export const Mail = icon('mail');
export const Mailboxes = icon('mailboxes');
export const Menu = icon('menu');
export const Paperclip = icon('attach');
export const Pencil = icon('edit');
export const Plus = icon('add');
export const Policy = icon('policy');
export const Queue = icon('queue');
export const RefreshCw = icon('refresh');
export const Search = icon('search');
export const Server = icon('server');
export const Settings = icon('settings');
export const Shield = icon('shield');
export const ShieldAlert = icon('warning');
export const SingleSignOn = icon('sso');
export const Star = icon('star');
export const Storage = icon('storage');
export const TemplateIcon = icon('template');
export const Trash2 = icon('delete');
export const UsersRound = icon('customers');
export const X = icon('close');

export const Inbox = icon('inbox');
export const MailOpen = icon('mail-open');
export const Archive = icon('archive');
export const ArchiveRestore = icon('unarchive');
export const Reply = icon('reply', true);
export const ReplyAll = icon('reply-all', true);
export const Forward = icon('forward', true);
export const Send = icon('send');
export const Sort = icon('sort');
export const AlignLeft = icon('align-left');
export const AlignRight = icon('align-right');
export const Ltr = icon('ltr');
export const Rtl = icon('rtl');
export const Moon = icon('moon');
export const Sun = icon('sun');
