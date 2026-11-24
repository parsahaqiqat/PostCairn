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

export function Modal({ title, children, className = '', onDismiss }: {
  title: string;
  children: ReactNode;
  className?: string;
  onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={`dialog ${className}`}
      aria-labelledby={titleId}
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
