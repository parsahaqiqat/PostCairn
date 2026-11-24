export interface Identity {
  accountId: string;
  username: string;
  csrf: string;
  roles: { role: string; domain: string }[];
  setupAvailable: boolean;
  passwordChange: 'pending' | 'required' | null;
}

export class RequestError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export async function request<T>(path: string, options: RequestInit & { csrf?: string } = {}) {
  const { csrf, ...init } = options;
  const headers = new Headers(init.headers);
  if (csrf) headers.set('X-PostCairn-CSRF', csrf);
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  const response = await fetch('/api/v1' + path, { ...init, headers, credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    if (path !== '/session' && (response.status === 401 || problem.error?.code === 'PASSWORD_CHANGE_REQUIRED')) {
      window.dispatchEvent(new Event('postcairn-session-ended'));
    }
    throw new RequestError(response.status, problem.error?.message ?? 'This request could not be completed.', problem.error?.code);
  }
  const data = response.status === 204 ? undefined : (await response.json()).data;
  return { data: data as T, etag: response.headers.get('etag') };
}

export const read = <T,>(path: string) => request<T>(path).then(({ data }) => data);
