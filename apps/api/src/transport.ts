import { once } from 'node:events';
import { createConnection, type Socket } from 'node:net';
import { connect, type ConnectionOptions } from 'node:tls';
import { deployment, mailBase } from './system.js';

type CheckState = 'matches' | 'planning' | 'unavailable' | 'configure';
type Check = { label: string; status: CheckState; detail: string; expiresAt?: string };

function watch(socket: Socket) {
  socket.setTimeout(3500, () => socket.destroy(new Error('Probe timeout')));
  return socket;
}

function readReply(socket: Socket): Promise<{ code: number; lines: string[] }> {
  return new Promise((resolve, reject) => {
    let pending = '';
    const lines: string[] = [];
    const finish = () => { socket.off('data', handle); socket.off('error', fail); socket.off('close', closed); };
    const fail = (error: Error) => { finish(); reject(error); };
    const closed = () => fail(new Error('Connection closed'));
    const handle = (chunk: Buffer) => {
      pending += chunk.toString('ascii');
      if (pending.length > 8192 || lines.length > 60) { fail(new Error('SMTP response exceeds probe limits')); return; }
      let end;
      while ((end = pending.indexOf('\r\n')) >= 0) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        const match = /^(\d{3})([ -])(.*)$/.exec(line);
        if (!match) { fail(new Error('Invalid SMTP response')); return; }
        lines.push(match[3]);
        if (match[2] === ' ') { finish(); resolve({ code: Number(match[1]), lines }); return; }
      }
    };
    socket.on('data', handle).once('error', fail).once('close', closed);
  });
}

async function certificate(options: ConnectionOptions) {
  const socket = connect({ ...options, minVersion: 'TLSv1.2', rejectUnauthorized: true });
  watch(socket);
  try {
    await once(socket, 'secureConnect');
    const until = new Date(socket.getPeerCertificate().valid_to);
    return { expiresAt: until.toISOString(), protocol: socket.getProtocol() ?? 'TLS' };
  } finally { socket.destroy(); }
}

async function smtp(host: string, servername?: string) {
  const socket = watch(createConnection({ host, port: 25 }));
  try {
    if ((await readReply(socket)).code !== 220) throw new Error('SMTP greeting was unavailable');
    const response = readReply(socket);
    socket.write('EHLO postcairn.invalid\r\n');
    const { code, lines } = await response;
    if (code !== 250) throw new Error('SMTP server rejected EHLO');
    if (!servername) return undefined;
    if (!lines.some((line) => /^STARTTLS\b/i.test(line))) throw new Error('SMTP STARTTLS was not advertised');
    const upgrade = readReply(socket);
    socket.write('STARTTLS\r\n');
    if ((await upgrade).code !== 220) throw new Error('SMTP STARTTLS unavailable');
    socket.setTimeout(0);
    return await certificate({ socket, servername });
  } finally { socket.destroy(); }
}

export async function transportChecks(): Promise<Check[]> {
  const { mode, origin, mailOrigin } = deployment();
  const mail = new URL(mailBase()).hostname;
  const mailName = new URL(mailOrigin).hostname;
  async function probe(label: string, check: () => Promise<{ expiresAt: string; protocol: string } | undefined>, failure: string): Promise<Check> {
    try {
      const found = await check();
      if (!found) return { label, status: 'matches', detail: 'The local SMTP listener answered.' };
      const expiring = Date.parse(found.expiresAt) - Date.now() < 14 * 86400000;
      return { label, status: expiring ? 'configure' : 'matches', expiresAt: found.expiresAt,
        detail: expiring ? 'The trusted certificate expires within 14 days.' : `Trusted certificate and ${found.protocol} verified from the installation.` };
    } catch {
      return { label, status: 'unavailable', detail: failure };
    }
  }
  if (mode === 'local') {
    return [await probe('Internal SMTP listener', () => smtp(mail), 'The local SMTP listener did not answer.'),
      { label: 'Public TLS and delivery', status: 'planning', detail: 'Loopback mode delivers to local domains. Public DNS, TLS and inbox placement require an Internet-facing installation.' }];
  }
  const tls = (host: string, port: number, servername: string) => () => certificate({ host, port, servername });
  return Promise.all([
    probe('Webmail HTTPS', tls('edge', 443, new URL(origin).hostname), 'Check the web hostname, Caddy certificate and HTTPS listener.'),
    probe('Sign-in HTTPS', tls('edge', 443, mailName), 'Check the mail hostname and its Caddy certificate.'),
    probe('SMTP STARTTLS', () => smtp(mail, mailName), 'Check the mail certificate and STARTTLS listener on port 25.'),
    probe('Authenticated submission TLS', tls(mail, 465, mailName), 'Check the mail certificate and SMTPS listener on port 465.'),
    probe('IMAP TLS', tls(mail, 993, mailName), 'Check the mail certificate and IMAPS listener on port 993.'),
  ]);
}
