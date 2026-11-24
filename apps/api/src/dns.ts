import { isIP } from 'node:net';
import { Resolver } from 'node:dns/promises';
import { ApiError, deployment, pool } from './system.js';
import { absoluteName, checkedRecord, dkimRecords, type DnsEntry, type RecordStatus } from './dns-records.js';

const makeResolver = () => new Resolver({ timeout: 2000, tries: 1 });
type DomainVerification = { challenge: string; verified_at: Date | null };
export const challengeHost = (domain: string) => '_postcairn.' + domain;

export async function domainVerification(id: string) {
  const result = await pool.query<DomainVerification>('SELECT challenge,verified_at FROM domain_verifications WHERE domain_id=$1', [id]);
  return result.rows[0];
}

export async function requireVerifiedSender(address: string) {
  if (deployment().mode !== 'production') return;
  const domain = address.toLowerCase().split('@').at(-1);
  if (!(await pool.query('SELECT 1 FROM domain_verifications WHERE domain_name=$1 AND verified_at IS NOT NULL', [domain])).rowCount) {
    throw new ApiError(422, 'DOMAIN_VERIFICATION_REQUIRED', 'Verify the sender domain before enabling external submission.');
  }
}

export async function canVerify(domain: string, challenge: string) {
  const found = await makeResolver().resolveTxt(challengeHost(domain)).catch(() => []);
  return found.some((parts) => parts.join('') === challenge);
}

type CheckedEntry = DnsEntry & { status: RecordStatus; observed?: string[] };

async function observed(record: DnsEntry, resolver: Resolver) {
  switch (record.type) {
    case 'A': return resolver.resolve4(record.name);
    case 'AAAA': return resolver.resolve6(record.name);
    case 'MX': return (await resolver.resolveMx(record.name)).map(({ exchange, priority }) => `${priority} ${absoluteName(exchange)}`);
    case 'TXT': return (await resolver.resolveTxt(record.name)).map((parts) => parts.join(''));
    case 'PTR': return (await resolver.reverse(record.name)).map(absoluteName);
  }
}

async function check(record: DnsEntry, mode: 'local' | 'production', resolver: Resolver): Promise<CheckedEntry> {
  if (!record.value || (record.type === 'PTR' && !isIP(record.name))) return { ...record, status: 'configure' };
  if (mode === 'local') return { ...record, status: 'planning' };
  try {
    return { ...record, ...checkedRecord(record, await observed(record, resolver)) };
  } catch (problem) {
    const { code } = problem as NodeJS.ErrnoException;
    return { ...record, status: code === 'ENODATA' || code === 'ENOTFOUND' ? 'missing' : 'unavailable' };
  }
}

export async function inspectDns(domain: string, zoneFile: string | null, verification?: DomainVerification) {
  const settings = deployment();
  const mode = settings.mode;
  const mailHost = mode === 'local' ? 'mail.' + domain : absoluteName(new URL(settings.mailOrigin).hostname);
  const webHost = mode === 'local' ? 'webmail.' + domain : absoluteName(new URL(settings.origin).hostname);
  const ipv4 = process.env.POSTCAIRN_PUBLIC_IPV4 || '';
  const ipv6 = process.env.POSTCAIRN_PUBLIC_IPV6 || '';
  const records: DnsEntry[] = [...new Set([mailHost, webHost])].flatMap((name) => [
    { purpose: 'Server address', name, type: 'A', value: isIP(ipv4) === 4 ? ipv4 : null,
      note: 'Enter the public IPv4 address of the PostCairn server.' },
    ...(ipv6 ? [{ purpose: 'IPv6 address', name, type: 'AAAA' as const, value: isIP(ipv6) === 6 ? ipv6 : null }] : []),
  ]);
  records.push(
    { purpose: 'Incoming mail', name: domain, type: 'MX', value: mailHost, priority: 10,
      note: 'Point to the mail hostname. Review existing MX records before moving inbound mail.' },
    { purpose: 'SPF', name: domain, type: 'TXT', value: 'v=spf1 mx -all',
      note: 'Use this value when the MX hosts are the only senders. Authorize any other legitimate senders in the same SPF record.' },
  );
  if (mailHost !== domain) records.push({ purpose: 'SMTP hostname SPF', name: mailHost, type: 'TXT', value: 'v=spf1 a -all',
    note: 'Publish once at the mail hostname. Its address records should match the outbound IPs used for this SMTP identity.' });
  records.push(
    { purpose: 'DMARC', name: '_dmarc.' + domain, type: 'TXT', value: 'v=DMARC1; p=none',
      note: 'Start with one p=none record. Add a rua=mailto: address you monitor for aggregate reports. Tighten the policy after legitimate sources align.' },
    { purpose: 'Reverse DNS', name: isIP(ipv4) === 4 ? ipv4 : 'Server public IPv4', type: 'PTR', value: mailHost,
      note: 'Set this at the provider that assigned the outbound IP. The mail hostname’s A record should point back to this IP.' },
  );
  if (isIP(ipv6) === 6) records.push({ purpose: 'IPv6 reverse DNS', name: ipv6, type: 'PTR', value: mailHost,
    note: 'Set this at the provider that assigned the outbound IPv6 address. The mail hostname’s AAAA record should point back to this IP.' });
  const dkim = dkimRecords(domain, zoneFile);
  records.push(...(dkim.length ? dkim.map(({ name, value }) => ({ purpose: 'DKIM', name, type: 'TXT' as const, value }))
    : [{ purpose: 'DKIM', name: '_domainkey.' + domain, type: 'TXT' as const, value: null, note: 'PostCairn is still preparing the public signing key.' }]));
  if (verification) records.push({
    purpose: 'Domain ownership', name: challengeHost(domain), type: 'TXT', value: verification.challenge,
  });
  const resolver = makeResolver();
  const checked = await Promise.all(records.map((record) => check(record, mode, resolver)));
  return { domain, mailHost, webHost, records: checked, mode,
    owned: Boolean(verification?.verified_at), dnsPresent: checked.every(({ status }) => status === 'matches') };
}
