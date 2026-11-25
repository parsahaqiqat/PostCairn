import type { Theme } from './appearance';
import { KeyRound } from './icons';

export type BrandedProvider = { id: string; label: string; hasLogo: boolean };

export function SsoButtons({ providers, origin, theme }: { providers: BrandedProvider[]; origin: string; theme: Theme }) {
  if (!providers.length) return null;
  return <div className="sso-buttons" aria-label="Single sign-on options">
    {providers.map(({ id, label, hasLogo }) => {
      const url = new URL('/api/v1/auth/sso/start/' + encodeURIComponent(id), origin);
      url.searchParams.set('theme', theme);
      return <a className="button secondary" href={url.href} key={id}>
        {hasLogo ? <img src={'/api/v1/auth/sso/logo/' + encodeURIComponent(id)} alt="" /> : <KeyRound />}
        <span>Continue with <bdi>{label}</bdi></span>
      </a>;
    })}
  </div>;
}
