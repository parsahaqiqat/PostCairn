import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from './icons';
import type { Contact } from './mail';

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { label: string };

export function IconButton({ label, className = '', children, ...props }: IconButtonProps) {
  return (
    <button type="button" className={`icon-button ${className}`} aria-label={label} title={label} {...props}>
      {children}
    </button>
  );
}

export function Avatar({ contact, className = '' }: { contact: Contact; className?: string }) {
  return <span className={`avatar tone-${contact.tone} ${className}`} aria-hidden="true">{contact.initials}</span>;
}

export function Modal({ title, children, className = '', docked = false, onDismiss }: {
  title: string;
  children: ReactNode;
  className?: string;
  docked?: boolean;
  onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lastFocus = useRef<HTMLElement>(undefined);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (docked) element?.show();
    else element?.showModal();
    if (lastFocus.current?.isConnected) lastFocus.current.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      lastFocus.current = active instanceof HTMLElement && element?.contains(active) ? active : undefined;
      element?.close();
    };
  }, [docked]);

  return (
    <dialog
      ref={dialog}
      className={`dialog ${className}`}
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (docked && event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          onDismiss();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
    >
      <header className="dialog-header">
        <h2 id={titleId}>{title}</h2>
        <IconButton label="Close" onClick={onDismiss}><X /></IconButton>
      </header>
      {children}
    </dialog>
  );
}
