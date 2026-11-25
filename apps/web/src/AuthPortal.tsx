import { useEffect, useState, type FormEvent } from 'react';
import { useAppearance, type Theme } from './appearance';
import { AuthLayout } from './Brand';
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, Mail } from './icons';
import { IconButton } from './ui';
import { SsoButtons, type BrandedProvider } from './SsoButtons';

type AuthConfig = { origin: string; mailOrigin: string; clientId: string; sso: BrandedProvider[] };
type Client = { name?: string; verified?: boolean; error?: string };
type LoginResult =
  | { type: 'authenticated' | 'redirect'; location: string }
  | { type: 'consentRequired'; token: string }
  | { type: 'passkeyOptions'; challenge: string; rpId: string; timeout: number }
  | { type: 'mfaRequired' | 'verified' | 'denied' | 'invalid' | 'expired' | 'failure' | 'passkeyUnknown' };

const query = window.location.search.slice(1);
const parameters = new URLSearchParams(query);
const device = window.location.pathname.replace(/\/$/, '') === '/device';
const deviceCode = parameters.get('code')?.trim().toUpperCase() ?? '';
const [themeFromLink, signInMode] = window.location.hash.slice(1).split('/');

async function json<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { redirect: 'error', cache: 'no-store', ...options });
  if (!response.ok) throw new Error(response.status === 429 ? 'Too many attempts. Wait a moment and try again.' : 'Sign-in is temporarily unavailable. Try again.');
  return response.json() as Promise<T>;
}

function authorize(body: Record<string, unknown>) {
  return json<LoginResult>('/api/auth', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
}

function returnToClient(location: string, config: AuthConfig, theme?: Theme) {
  const destination = new URL(location);
  const registered = new URL(parameters.get('redirect_uri') ?? '');
  if (!['https:', 'http:'].includes(destination.protocol) || destination.username || destination.password
    || destination.origin !== registered.origin || destination.pathname !== registered.pathname
    || destination.hash !== registered.hash || destination.searchParams.get('state') !== parameters.get('state')
    || (parameters.get('client_id') === config.clientId && registered.href !== new URL('/api/v1/auth/callback', config.origin).href)) {
    throw new Error('This sign-in has expired. Start a new sign-in from PostCairn.');
  }
  if (destination.searchParams.has('error') && parameters.get('client_id') === config.clientId) {
    window.location.replace(new URL('/', config.origin));
  } else {
    if (theme && parameters.get('client_id') === config.clientId) destination.searchParams.set('theme', theme);
    window.location.replace(destination);
  }
}

function base64url(bytes: ArrayBuffer) {
  return btoa(Array.from(new Uint8Array(bytes), (byte) => String.fromCharCode(byte)).join(''))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function passkey() {
  const options = await authorize({ type: 'passkeyOptions' });
  if (options.type !== 'passkeyOptions') throw new Error('Passkeys are unavailable for this sign-in.');
  const challenge = Uint8Array.from(atob(options.challenge.replaceAll('-', '+').replaceAll('_', '/')), (value) => value.charCodeAt(0));
  const credential = await navigator.credentials.get({ publicKey: {
    challenge, rpId: options.rpId, timeout: options.timeout, userVerification: 'preferred',
  } });
  if (!(credential instanceof PublicKeyCredential) || !(credential.response instanceof AuthenticatorAssertionResponse)) {
    throw new Error('No passkey was selected.');
  }
  const { authenticatorData, clientDataJSON, signature, userHandle } = credential.response;
  return {
    rawId: base64url(credential.rawId), response: {
      authenticatorData: base64url(authenticatorData), clientDataJSON: base64url(clientDataJSON), signature: base64url(signature),
      ...(userHandle ? { userHandle: base64url(userHandle) } : {}),
    },
  };
}

export default function AuthPortal() {
  const appearance = useAppearance(themeFromLink);
  const [startingTheme] = useState(appearance.theme);
  const [config, setConfig] = useState<AuthConfig>();
  const [client, setClient] = useState<Client>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mfa, setMfa] = useState(false);
  const [visible, setVisible] = useState(false);
  const [consent, setConsent] = useState('');
  const [deviceStatus, setDeviceStatus] = useState<'verified' | 'denied'>();
  const firstParty = !device && config?.clientId === parameters.get('client_id');
  const isRequest = device ? Boolean(deviceCode) : Boolean(query);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const { data } = await json<{ data: AuthConfig }>('/api/v1/auth/ui', { signal: controller.signal });
        if (data.mailOrigin !== window.location.origin) throw new Error('Open PostCairn to start a new sign-in.');
        setConfig(data);
        if (!isRequest) return;
        const input = device ? new URLSearchParams({ user_code: deviceCode }).toString() : query;
        const info = await json<Client>('/api/auth/client?' + input, { signal: controller.signal });
        if (info.error) throw new Error(device ? 'The device code is invalid or has expired.' : 'This sign-in has expired. Start again from PostCairn.');
        setClient(info);
      } catch (problem) {
        if (!controller.signal.aborted) setError((problem as Error).message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [isRequest]);

  async function attempt(input: () => Promise<LoginResult>) {
    if (busy || !config) return;
    setBusy(true);
    setError('');
    try {
      const result = await input();
      switch (result.type) {
        case 'authenticated':
        case 'redirect': returnToClient(result.location, config, appearance.theme === startingTheme ? undefined : appearance.theme); break;
        case 'mfaRequired': setMfa(true); break;
        case 'consentRequired': setConsent(result.token); break;
        case 'verified':
        case 'denied': setDeviceStatus(result.type); break;
        case 'expired':
        case 'invalid':
          setClient(undefined);
          setConsent('');
          setError(device ? 'This device request expired. Enter a new device code.' : 'This sign-in could not be completed. Start a new sign-in.');
          break;
        case 'passkeyUnknown': setError('This passkey is unavailable. Sign in with your password.'); break;
        default: setError(mfa ? 'Check your verification code and try again.' : 'Check your mailbox address and password and try again.');
      }
    } catch (problem) {
      setError(problem instanceof DOMException ? 'Sign-in was interrupted. Try again.' : (problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void attempt(() => authorize({
      ...(device ? { type: 'authDevice', code: deviceCode, consent: true } : { type: 'authCode', query }),
      accountName: String(data.get('username')).trim(), accountSecret: data.get('password'),
      ...(mfa ? { mfaToken: String(data.get('mfa')).trim() } : {}),
    }));
  }

  const home = config ? new URL('/', config.origin).href : undefined;
  const newFlow = config ? new URL('/api/v1/auth/login', config.origin) : undefined;
  if (newFlow) {
    newFlow.searchParams.set('theme', appearance.theme);
    if (firstParty && signInMode === 'link') newFlow.searchParams.set('sso', 'link');
  }
  const clientName = firstParty ? 'PostCairn' : client?.name || 'The requesting application';
  const title = deviceStatus === 'verified' ? 'Device connected' : deviceStatus === 'denied' ? 'Request declined'
    : consent ? 'Allow mailbox access?' : device ? 'Connect a device' : 'Sign in to your mail';
  return <AuthLayout home={home} title={title} appearance={appearance} subtitle={consent ? `${clientName} is requesting access to your mailbox.`
    : deviceStatus ? 'Return to your device to continue.' : device && client ? `Sign in to connect ${clientName}.`
      : !device && client ? signInMode === 'link' ? 'Sign in to your mailbox to finish linking your identity.' : 'Use your mailbox address and password.' : undefined}>
    {loading && <p className="auth-note" role="status">Opening sign-in…</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    {!loading && !isRequest && device && config && <form className="auth-form" action="/device/" method="get">
      <label>Device code<input name="code" autoCapitalize="characters" autoComplete="off" maxLength={16} required /></label>
      <button className="button primary">Continue<ArrowRight /></button>
    </form>}
    {!loading && !device && !client && newFlow && <a className="button primary" href={newFlow.href}>Start a new sign-in<ArrowRight /></a>}
    {!loading && error && !config && <button className="button primary" onClick={() => window.location.reload()}>Try again<ArrowRight /></button>}
    {device && isRequest && !client && !loading && <a className="button secondary" href="/device/">Enter another code</a>}
    {client && !deviceStatus && (consent ? <div className="auth-actions">
      <button className="button primary" disabled={busy} onClick={() => void attempt(() => authorize({ type: 'authConsent', token: consent, query, consent: true }))}>Allow<ArrowRight /></button>
      <button className="button secondary" disabled={busy} onClick={() => void attempt(() => authorize({ type: 'authConsent', token: consent, query, consent: false }))}>Decline</button>
    </div> : <>
      <form className="auth-form" onSubmit={signIn}>
        <div className="auth-label"><label htmlFor="signin-username">Mailbox address</label><div className="auth-field">
          <Mail /><input id="signin-username" name="username" dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="you@example.com" maxLength={254} required />
        </div></div>
        <div className="auth-label"><label htmlFor="signin-password">Password</label><div className="auth-field"><Lock />
          <input id="signin-password" name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required maxLength={512} />
          <IconButton label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff /> : <Eye />}</IconButton>
        </div></div>
        {mfa && <label>Verification code<input name="mfa" autoComplete="one-time-code" inputMode="numeric" maxLength={16} autoFocus required /></label>}
        <button className="button primary" disabled={busy}>{busy ? 'Signing in…' : device ? 'Allow' : 'Sign in'}<ArrowRight /></button>
      </form>
      {!mfa && typeof PublicKeyCredential !== 'undefined' && <button className="button secondary" disabled={busy} onClick={() => void attempt(async () => authorize({
        ...(device ? { type: 'authDevicePasskey', code: deviceCode, consent: true } : { type: 'authCodePasskey', query }),
        credential: await passkey(),
      }))}><KeyRound /> Continue with a passkey</button>}
      {firstParty && config && !mfa && !busy && signInMode !== 'link'
        && <SsoButtons providers={config.sso} origin={config.origin} theme={appearance.theme} />}
      {device && <button className="button secondary" disabled={busy}
        onClick={() => void attempt(() => authorize({ type: 'authDevice', code: deviceCode, consent: false }))}>Decline</button>}
    </>)}
  </AuthLayout>;
}
