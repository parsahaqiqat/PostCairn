export const core = 'urn:ietf:params:jmap:core';
export const mail = 'urn:ietf:params:jmap:mail';
export const submission = 'urn:ietf:params:jmap:submission';
export const management = 'urn:stalwart:jmap';

export class MailError extends Error {
  constructor(type, status = 502) {
    super(type);
    this.type = type;
    this.status = status;
  }
}

export const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

export function mailClient(base, authorization) {
  const origin = new URL(base).origin;

  async function fetchMail(path, init = {}) {
    if (!path.startsWith('/') || path.startsWith('//')) throw new MailError('invalid_upstream_path');
    let response;
    try {
      response = await fetch(origin + path, {
        ...init,
        headers: { ...init.headers, authorization },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new MailError('upstream_unreachable', 503);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new MailError(`upstream_${response.status}`, response.status === 401 ? 401 : 502);
    }
    return response;
  }

  async function call(method, arguments_, capabilities = [mail]) {
    const response = await fetchMail('/jmap/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ using: [core, ...capabilities], methodCalls: [[method, arguments_, 'pc']] }),
    });
    const payload = await response.json();
    const result = payload.methodResponses?.find((entry) => entry[2] === 'pc');
    if (!result || result[0] === 'error') throw new MailError(result?.[1]?.type ?? 'invalid_jmap_response');
    return result[1];
  }

  async function account() {
    const response = await fetchMail('/jmap/session');
    const session = await response.json();
    const id = session.primaryAccounts?.[mail];
    if (typeof id !== 'string' || !id) throw new MailError('no_mail_account', 403);
    return { id, name: String(session.accounts?.[id]?.name || session.username), username: String(session.username) };
  }

  return { call, account, fetch: fetchMail };
}

export function changed(result, operation, key) {
  const error = result[`not${operation[0].toUpperCase()}${operation.slice(1)}`]?.[key];
  if (error) throw new MailError(error.type ?? 'upstream_rejected', error.type === 'notFound' ? 404 : 422);
  if (operation === 'destroyed' ? !result.destroyed?.includes(key) : !Object.hasOwn(result[operation] ?? {}, key)) {
    throw new MailError('unconfirmed_jmap_change');
  }
  return result[operation][key];
}
