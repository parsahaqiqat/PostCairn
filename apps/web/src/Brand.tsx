import type { ReactNode } from 'react';
import { AppearanceSelect, type useAppearance } from './appearance';

export function BrandMark({ className = '' }: { className?: string }) {
  return <img className={`brand-symbol ${className}`} src="/brand/symbol.svg" alt="" width="40" height="40" />;
}

export function Wordmark({ href, className = '' }: { href?: string; className?: string }) {
  const content = <><BrandMark /><span className="wordmark-letters" aria-hidden="true" /><span className="sr-only">PostCairn</span></>;
  return href ? <a className={`wordmark ${className}`} href={href}>{content}</a>
    : <div className={`wordmark ${className}`}>{content}</div>;
}

export function AuthLayout({ title, subtitle, home, appearance, children }: {
  title: string; subtitle?: ReactNode; home?: string; appearance?: ReturnType<typeof useAppearance>; children: ReactNode;
}) {
  return <main className="auth-layout">
    <div className="auth-identity" aria-hidden="true" />
    <div className="auth-body">
      <section className="auth-panel" aria-labelledby="auth-heading">
        <div className="auth-brand"><Wordmark href={home} /><small>A Chartaab product</small></div>
        <header className="auth-heading">
          <h1 id="auth-heading">{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </header>
        {children}
        {appearance && <AppearanceSelect {...appearance} />}
      </section>
    </div>
  </main>;
}
