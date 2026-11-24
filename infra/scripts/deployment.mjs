const hostname = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/;
const reserved = (name) => /(^|\.)(localhost|test|invalid|example|local)$/.test(name)
  || /(^|\.)example\.(com|net|org)$/.test(name);

function originFor(environment, name, fallback) {
  let url;
  try { url = new URL(environment[name] || fallback); } catch { throw new Error(`${name} must be an absolute URL`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error(`${name} must be an HTTP or HTTPS origin`);
  }
  return url;
}

export function deploymentSettings(environment = process.env) {
  const mode = environment.POSTCAIRN_MODE || 'local';
  const domain = (environment.MAIL_DOMAIN || 'example.test').trim().toLowerCase();
  const host = (environment.MAIL_HOST || 'mail.localhost').trim().toLowerCase();
  const origin = originFor(environment, 'PUBLIC_SITE', 'http://127.0.0.1:8088');
  const mailOrigin = originFor(environment, 'MAIL_HTTP_SITE', 'http://mail.localhost:8088');
  if (!['local', 'production'].includes(mode)) throw new Error('POSTCAIRN_MODE must be local or production');
  if (!hostname.test(domain) || !hostname.test(host)) throw new Error('MAIL_DOMAIN and MAIL_HOST must be DNS names');
  if (mode === 'local' && (origin.protocol !== 'http:' || mailOrigin.protocol !== 'http:'
    || origin.hostname !== '127.0.0.1' || mailOrigin.hostname !== 'mail.localhost' || mailOrigin.port !== origin.port)) {
    throw new Error('Local setup needs http://127.0.0.1 and http://mail.localhost origins on the same port');
  }
  if (mode === 'production' && (origin.protocol !== 'https:' || mailOrigin.protocol !== 'https:'
    || !hostname.test(origin.hostname) || [domain, host, origin.hostname].some(reserved)
    || mailOrigin.hostname !== host || mailOrigin.origin === origin.origin)) {
    throw new Error('Production needs an owned domain and distinct HTTPS origins for webmail and the mail host');
  }
  return { mode, domain, host, origin, mailOrigin };
}

export function checkPublishedPorts(settings, environment = process.env) {
  if (settings.mode !== 'local') return;
  for (const name of ['EDGE_HTTP_PUBLISH', 'EDGE_PUBLIC_HTTP_PUBLISH', 'EDGE_HTTPS_PUBLISH', 'SMTP_25_PUBLISH', 'SMTPS_465_PUBLISH', 'IMAPS_993_PUBLISH']) {
    const value = environment[name];
    if (value && !/^127\.0\.0\.1:[1-9]\d{0,4}$/.test(value)) throw new Error(`${name} must bind to 127.0.0.1 in local mode`);
  }
  if (environment.POSTCAIRN_ISOLATE_MAIL_NETWORK && environment.POSTCAIRN_ISOLATE_MAIL_NETWORK !== 'true') {
    throw new Error('Local setup requires an isolated mail network');
  }
  if (environment.EDGE_HTTP_PUBLISH) {
    const port = settings.origin.port || '80';
    if (environment.EDGE_HTTP_PUBLISH !== `127.0.0.1:${port}` || environment.EDGE_LOCAL_PORT !== port) {
      throw new Error('PUBLIC_SITE, MAIL_HTTP_SITE, EDGE_HTTP_PUBLISH and EDGE_LOCAL_PORT must use the same local port');
    }
  }
}
